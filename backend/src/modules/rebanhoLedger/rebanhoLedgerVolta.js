/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — a VOLTA do modelo novo para o modelo por origem.
 *
 * Desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seção 3 (item 7). Rota `POST /rebanho/modelo-novo/volta`
 * (`{operation_id, empresa_id, motivo}` → 200 `{…, replay}`). A volta NUNCA passa pela trava
 * REBANHO_MODELO_NOVO_ATIVACAO. Admin do tenant (relido na transação), idempotente por `operation_id`.
 *
 * O que a volta faz, na ordem (tudo numa transação; qualquer diferença na conferência desfaz tudo):
 *  1. travas `Empresa FOR UPDATE` → áreas → posições (ordem de id), as mesmas da migração; exige o modelo
 *     `pasto_categoria` e a migração não desfeita mais recente (senão 409 REBANHO_MODELO_NOVO_INATIVO);
 *  2. instantâneo ANTES (partidas, pesos, eventos) — a base da conferência;
 *  3. partidas: as originais voltam (`partida_reapontada` → `posicao_antiga_id`, `delta_original`, `origem_id = NULL`;
 *     a que não existe mais é pulada), as partes (`partida_dividida`) são apagadas; as partidas posteriores à ativação
 *     (grupo P, origem o) vão para onde as cabeças de o estão DE FATO (`levarPosteriores`: razão por grupo × origem ×
 *     posição antiga a partir das partes da migração, em ordem causal; a saída que não cabe numa posição se divide;
 *     sem saldo → 409 REBANHO_VOLTA_DIVERGENTE); a chegada de um movimento vai para a posição antiga que já tem o e,
 *     sem ela, para `RebanhoPosicaoMigrada(posicao_nova = P, origem_antiga = marcador(o))` ou para a posição antiga
 *     (área de P, marcador(o), classificação de P) achada ou criada por `posicaoDaIdentidade`. Cada partida levada
 *     ganha um item `partida_posterior_movida` (grupo, posição antiga, origem) — é por ele que a NOVA simulação pareia
 *     os fatos do modelo novo. LIMITE documentado: o identificador posto no modelo novo vira o da entrada;
 *  4. pesos: os criados pela migração são apagados; os desativados voltam a valer só se estavam ativos antes e o
 *     evento que os ancora continua ativo; os gravados no modelo novo vão para as posições antigas do grupo com cabeças
 *     no fim daquele dia (a com mais cabeças fica com a linha, as outras recebem cópias com o mesmo evento);
 *  5. ajuste de peso: o modelo novo guarda UM peso por grupo; depois de uma saída desigual entre origens a média das
 *     posições antigas pode não bater com ele. Em cada dia em que a média antiga diverge do peso do grupo, as posições
 *     antigas com cabeças recebem uma observação com o peso do grupo, ancorada no último fato daquele dia que move
 *     cabeças no grupo (nunca num par evento × posição que já tem peso). Sem divergência, nada é gravado;
 *  6. tarefas: `tarefa_reapontada` volta; tarefa nova num grupo vai para a posição antiga dele com mais cabeças
 *     (empate: a mais antiga);
 *  7. `reprojetar` de todas as posições da fazenda; `modelo = 'por_origem'`; cabeçalho com `desfeita_em/_por`,
 *     `volta_operation_id` e o relatório da volta;
 *  8. conferência (lida do BANCO depois de gravar) contra o instantâneo ANTES: Σ cabeças no fim de cada dia por
 *     empresa, pasto, categoria e pasto × categoria; Σ delta por evento × dia × pasto × situação; eventos sem
 *     mudança; nenhuma partida em grupo nem partida ativa com origem; peso por grupo por dia (tolerância 0,0001 kg).
 *     Nenhuma posição antiga com saldo negativo no fim de dia nenhum. Qualquer diferença → 409
 *     REBANHO_VOLTA_DIVERGENTE (a transação inteira volta); erro inesperado do banco também (nunca 500).
 *
 * Nada aqui escreve em `Lote` (gate P107-LEDGER-SEM-LOTE): as origens NASCIMENTO criadas pela migração ou pelo modelo
 * novo continuam escondidas da lista de entradas; `RebanhoPosicaoMigrada` e `RebanhoMigracaoItem` ficam (histórico).
 * Eventos e documentos JSON não mudam: os eventos do modelo novo (`dados.modelo`) ficam fora das reconferências causais
 * do modelo antigo (filtro de `rebanhoLedgerNucleo.js`) — LIMITE documentado.
 */

import { randomUUID } from 'node:crypto';

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { exigirAdminTenant } from '../../shared/auth/exigirAdminTenant.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { registrarEvento } from '../auditoria/auditService.js';
import {
  ativacaoDaEmpresa,
  combinarPesos,
  diaDoBanco,
  invalido,
  normal,
  pesoNum,
  posicaoDaIdentidade,
  recusa,
  reprojetar,
  texto,
  travarAreas,
  travarPosicoes,
} from './rebanhoLedgerNucleo.js';
import { ehPastoCategoria, ehPosicaoDoGrupo, MODELO_POR_ORIGEM, modeloDaAtivacao } from './rebanhoLedgerGrupo.js';
import { OPCOES_TRANSACAO_MODELO_NOVO } from './rebanhoLedgerModeloNovo.js';
import { agoraDoServidor } from './rebanhoLedgerTempo.js';

export const TIPO_OPERACAO_VOLTA_MODELO_NOVO = 'rebanho_modelo_novo_volta';
/** Limite do motivo (o mesmo do cancelamento: `EventoRebanho.motivo_cancelamento` VarChar(500)). */
export const MOTIVO_VOLTA_MAX = 500;
/** Limite de diferenças no relatório (o mesmo da migração). */
const LIMITE_DIFERENCAS = 200;
/** Tolerância do peso por grupo por dia (kg). */
const TOLERANCIA_PESO = 0.0001;

// ─── Marcador antigo de uma origem ─────────────────────────────────────────

/** Origens de Lote que não são entrada (a mesma lista de `rebanhoLedgerService.js`, sem acento/caixa). */
const ORIGENS_DERIVADAS = Object.freeze(['MOVIMENTACAO', 'REVERSAO MOVIMENTACAO', 'MUDANCA DE CATEGORIA', 'EDICAO MOVIMENTACAO']);

/**
 * Marcador de origem do modelo antigo para uma origem do modelo novo (linha de `Lote`):
 *  - origem NASCIMENTO do modelo novo (`nascimento_evento_id`) → `nascimento`;
 *  - nascimento legado (`origem = NASCIMENTO`) → `nascimento-legado:<id>`;
 *  - lote derivado legado (movimentação, reversão, mudança de categoria) → `legado:<id>`;
 *  - entrada → o próprio id.
 * As mesmas regras de `linhagemLegada` (rebanhoLedgerService.js) e da `origemDaPosicao` gravada pela ativação.
 * @param {{id: string, origem?: string|null, nascimento_evento_id?: string|null}} lote
 */
export const marcadorDaOrigem = (lote) => {
  if (lote.nascimento_evento_id) return 'nascimento';
  const origem = normal(lote.origem);
  if (origem === 'NASCIMENTO') return `nascimento-legado:${lote.id}`;
  if (ORIGENS_DERIVADAS.includes(origem)) return `legado:${lote.id}`;
  return lote.id;
};

/**
 * Molde de uma posição antiga (ver `posicaoDaIdentidade`) para as cabeças da origem `lote` no grupo `grupo`.
 * LIMITE: o identificador posto no modelo novo vira o da entrada (o nascimento não tem identificador).
 */
const moldeAntigo = (grupo, lote, marcador) => {
  const nascimento = marcador === 'nascimento';
  const semProva = marcador.startsWith('legado:');
  const nascimentoLegado = marcador.startsWith('nascimento-legado:');
  return {
    origem: marcador,
    lote_entrada_id: nascimento || semProva ? null : lote.id,
    linhagem: nascimento
      ? [{ classe: 'nascimento', area_id: grupo.area_id }]
      : [{ lote_id: lote.id, nome: lote.nome, numero_lote: lote.numero_lote ?? null, classe: semProva ? 'derivado_sem_prova' : nascimentoLegado ? 'nascimento_legado' : 'entrada' }],
    nome: nascimento ? `NASCIDOS ${grupo.categoria ?? ''}`.trim().toUpperCase() : lote.nome,
    numero_lote: nascimento ? null : lote.numero_lote ?? null,
    categoria: grupo.categoria ?? null,
    sexo: grupo.sexo ?? null,
    categoria_manejo_id: grupo.categoria_manejo_id ?? null,
    categoria_manejo_nome: grupo.categoria_manejo_nome ?? null,
    identificador_nome: nascimento ? null : lote.identificador_nome ?? null,
    identificador_sigla: nascimento ? null : lote.identificador_sigla ?? null,
    identificador_cor: nascimento ? null : lote.identificador_cor ?? null,
  };
};

// ─── Leitura do estado (instantâneo) ───────────────────────────────────────

/**
 * @typedef {{ id: string, evento_id: string, posicao_id: string, dia: string, delta: number, ativa: boolean, origem_id: string|null, area_id: string, categoria: string|null }} PartidaLida
 * @typedef {{ id: string, evento_id: string, posicao_id: string, dia: string, peso: number|null, medido: boolean, ativa: boolean, criado: number, registrado: number, situacao: string }} PesoLido
 */

/** Partidas da fazenda (ativas e inativas), com a área e a categoria da posição. */
const lerPartidas = async (tx, clienteId, empresaId) => {
  const linhas = /** @type {Array<any>} */ (await tx.$queryRaw`
    SELECT x.id, x.evento_id, x.posicao_id, x.data_operacional, x.delta, x.ativa, x.origem_id, p.area_id, p.categoria
      FROM "PartidaRebanho" x
      JOIN "PosicaoRebanho" p ON p.cliente_id = x.cliente_id AND p.id = x.posicao_id
     WHERE x.cliente_id = ${clienteId} AND x.empresa_id = ${empresaId}
     ORDER BY x.id`);
  return /** @type {PartidaLida[]} */ (linhas.map((l) => ({
    id: l.id, evento_id: l.evento_id, posicao_id: l.posicao_id, dia: diaDoBanco(l.data_operacional), delta: Number(l.delta), ativa: l.ativa === true,
    origem_id: l.origem_id ?? null, area_id: l.area_id, categoria: l.categoria ?? null,
  })));
};

/** Pesos da fazenda (ativos e inativos), com a ordem do evento (a mesma de `pesoNaData`). */
const lerPesos = async (tx, clienteId, empresaId) => {
  const linhas = /** @type {Array<any>} */ (await tx.$queryRaw`
    SELECT w.id, w.evento_id, w.posicao_id, w.data_operacional, w.peso_medio_kg, w.medido, w.ativa, w."createdAt" AS criado, ev.registrado_em, ev.situacao
      FROM "PesoRebanho" w
      JOIN "EventoRebanho" ev ON ev.cliente_id = w.cliente_id AND ev.id = w.evento_id
     WHERE w.cliente_id = ${clienteId} AND w.empresa_id = ${empresaId}
     ORDER BY w.id`);
  return /** @type {PesoLido[]} */ (linhas.map((l) => ({
    id: l.id, evento_id: l.evento_id, posicao_id: l.posicao_id, dia: diaDoBanco(l.data_operacional), peso: pesoNum(l.peso_medio_kg), medido: l.medido === true,
    ativa: l.ativa === true, criado: new Date(l.criado).getTime(), registrado: new Date(l.registrado_em).getTime(), situacao: l.situacao,
  })));
};

/** Eventos da fazenda: o que a volta não pode mudar (tipo, situação, data). */
const lerEventos = async (tx, clienteId, empresaId) =>
  (await tx.eventoRebanho.findMany({
    where: { cliente_id: clienteId, empresa_id: empresaId },
    select: { id: true, tipo: true, situacao: true, data_operacional: true, registrado_em: true },
    orderBy: { id: 'asc' },
  })).map((e) => ({ id: e.id, tipo: e.tipo, situacao: e.situacao, dia: diaDoBanco(e.data_operacional), registrado: e.registrado_em.getTime() }));

// ─── Séries por posição (saldo e peso no fim do dia) ───────────────────────

/** Ordem das observações de peso: data → registrado_em do evento → evento → createdAt → id (a de `pesoNaData`). */
const compararPesos = (a, b) =>
  a.dia.localeCompare(b.dia) || a.registrado - b.registrado || a.evento_id.localeCompare(b.evento_id) || a.criado - b.criado || a.id.localeCompare(b.id);

/**
 * Série de saldo e peso por posição, só com partidas e pesos ATIVOS.
 * @param {PartidaLida[]} partidas
 * @param {Array<Pick<PesoLido, 'id'|'evento_id'|'posicao_id'|'dia'|'peso'|'ativa'|'criado'|'registrado'>>} pesos
 */
const montarSerie = (partidas, pesos) => {
  /** @type {Map<string, Map<string, number>>} */
  const deltas = new Map();
  for (const x of partidas) {
    if (!x.ativa) continue;
    if (!deltas.has(x.posicao_id)) deltas.set(x.posicao_id, new Map());
    const m = /** @type {Map<string, number>} */ (deltas.get(x.posicao_id));
    m.set(x.dia, (m.get(x.dia) ?? 0) + x.delta);
  }
  /** @type {Map<string, Array<any>>} */
  const observacoes = new Map();
  for (const w of pesos) {
    if (!w.ativa) continue;
    if (!observacoes.has(w.posicao_id)) observacoes.set(w.posicao_id, []);
    observacoes.get(w.posicao_id)?.push(w);
  }
  for (const lista of observacoes.values()) lista.sort(compararPesos);
  return {
    /** Saldo da posição no fim do dia. */
    saldo: (posicaoId, dia) => {
      let s = 0;
      for (const [d, v] of deltas.get(posicaoId) ?? []) if (d <= dia) s += v;
      return s;
    },
    /** Peso da posição no fim do dia (`undefined` = nenhuma observação). */
    peso: (posicaoId, dia) => {
      let ultimo;
      for (const w of observacoes.get(posicaoId) ?? []) {
        if (w.dia > dia) break;
        ultimo = w;
      }
      return ultimo ? ultimo.peso : undefined;
    },
    /** Acrescenta uma observação (o ajuste) mantendo a ordem. */
    acrescentar: (w) => {
      if (!observacoes.has(w.posicao_id)) observacoes.set(w.posicao_id, []);
      const lista = /** @type {Array<any>} */ (observacoes.get(w.posicao_id));
      lista.push(w);
      lista.sort(compararPesos);
    },
    /** Dias com partida ou peso ativo da posição. */
    dias: (posicaoId) => [...(deltas.get(posicaoId)?.keys() ?? []), ...(observacoes.get(posicaoId) ?? []).map((w) => w.dia)],
  };
};

/** Peso combinado de um conjunto de posições no fim do dia (desconhecido contamina; sem cabeças = null). */
const pesoDoConjunto = (serie, posicaoIds, dia) => combinarPesos(posicaoIds.map((id) => [serie.saldo(id, dia), serie.peso(id, dia) ?? null]));

const pesosIguais = (a, b) => (a === null || a === undefined || b === null || b === undefined ? (a ?? null) === (b ?? null) : Math.abs(a - b) <= TOLERANCIA_PESO);

// ─── Componentes (grupo ↔ posições antigas) ────────────────────────────────

/** União simples: cada componente junta grupos (modelo novo) e as posições antigas ligadas a eles. */
const criarUniao = () => {
  /** @type {Map<string, string>} */
  const pai = new Map();
  const achar = (x) => {
    if (!pai.has(x)) pai.set(x, x);
    let r = x;
    while (pai.get(r) !== r) r = /** @type {string} */ (pai.get(r));
    pai.set(x, r);
    return r;
  };
  return {
    unir: (a, b) => {
      const ra = achar(a);
      const rb = achar(b);
      if (ra !== rb) pai.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
    },
    componentes: () => {
      /** @type {Map<string, string[]>} */
      const m = new Map();
      for (const x of pai.keys()) {
        const r = achar(x);
        if (!m.has(r)) m.set(r, []);
        m.get(r)?.push(x);
      }
      return [...m.values()].map((l) => l.sort());
    },
  };
};

// ─── Conferência ───────────────────────────────────────────────────────────

/** Σ cabeças no fim de cada dia por empresa, pasto, categoria e pasto × categoria (partidas ativas). */
const totaisPorDia = (partidas) => {
  /** @type {Map<string, Map<string, number>>} */
  const porDia = new Map();
  for (const x of partidas) {
    if (!x.ativa) continue;
    if (!porDia.has(x.dia)) porDia.set(x.dia, new Map());
    const m = /** @type {Map<string, number>} */ (porDia.get(x.dia));
    const cat = normal(x.categoria) || '-';
    for (const k of ['empresa', `pasto:${x.area_id}`, `categoria:${cat}`, `pasto_categoria:${x.area_id}|${cat}`]) m.set(k, (m.get(k) ?? 0) + x.delta);
  }
  return porDia;
};

/**
 * Compara o estado ANTES (modelo novo) com o DEPOIS (modelo antigo, relido do banco).
 * @returns {{diferencas: Array<Record<string, unknown>>, resumo: Record<string, unknown>}}
 */
const conferirVolta = ({ antes, depois, componentes, posicoesGrupo }) => {
  /** @type {Array<Record<string, unknown>>} */
  const diferencas = [];
  const anotar = (d) => {
    if (diferencas.length < LIMITE_DIFERENCAS) diferencas.push(d);
  };

  // 1. Σ cabeças no fim de cada dia (empresa, pasto, categoria, pasto × categoria).
  const tA = totaisPorDia(antes.partidas);
  const tD = totaisPorDia(depois.partidas);
  const dias = [...new Set([...tA.keys(), ...tD.keys()])].sort();
  const acA = new Map();
  const acD = new Map();
  for (const dia of dias) {
    for (const [k, v] of tA.get(dia) ?? []) acA.set(k, (acA.get(k) ?? 0) + v);
    for (const [k, v] of tD.get(dia) ?? []) acD.set(k, (acD.get(k) ?? 0) + v);
    for (const k of new Set([...acA.keys(), ...acD.keys()])) {
      if ((acA.get(k) ?? 0) !== (acD.get(k) ?? 0)) anotar({ tipo: 'total_do_dia', dia, chave: k, antes: acA.get(k) ?? 0, depois: acD.get(k) ?? 0 });
    }
  }

  // 2. Σ delta por evento × dia × pasto × situação (a partida continua do mesmo fato, na mesma data e área).
  const porEvento = (lista) => {
    const m = new Map();
    for (const x of lista) {
      const k = `${x.evento_id}|${x.dia}|${x.area_id}|${x.ativa ? 'ativa' : 'inativa'}`;
      m.set(k, (m.get(k) ?? 0) + x.delta);
    }
    return m;
  };
  const eA = porEvento(antes.partidas);
  const eD = porEvento(depois.partidas);
  for (const k of [...new Set([...eA.keys(), ...eD.keys()])].sort()) {
    if ((eA.get(k) ?? 0) !== (eD.get(k) ?? 0)) {
      const [evento_id, dia, area_id, situacao] = k.split('|');
      anotar({ tipo: 'partidas_do_evento', evento_id, dia, area_id, situacao, antes: eA.get(k) ?? 0, depois: eD.get(k) ?? 0 });
    }
  }

  // 3. Eventos sem mudança (tipo, situação, data).
  const ev = (lista) => new Map(lista.map((e) => [e.id, `${e.tipo}|${e.situacao}|${e.dia}`]));
  const vA = ev(antes.eventos);
  const vD = ev(depois.eventos);
  for (const id of [...new Set([...vA.keys(), ...vD.keys()])].sort()) {
    if (vA.get(id) !== vD.get(id)) anotar({ tipo: 'evento', evento_id: id, antes: vA.get(id) ?? null, depois: vD.get(id) ?? null });
  }

  // 4. Nenhuma partida em grupo; nenhuma partida ativa com origem.
  for (const x of depois.partidas) {
    if (posicoesGrupo.has(x.posicao_id)) anotar({ tipo: 'partida_em_grupo', partida_id: x.id, posicao_id: x.posicao_id });
    else if (x.ativa && x.origem_id) anotar({ tipo: 'partida_com_origem', partida_id: x.id, posicao_id: x.posicao_id, origem_id: x.origem_id });
  }

  // 5. Peso por grupo por dia: o peso do(s) grupo(s) antes × a média das posições antigas depois.
  const sA = montarSerie(antes.partidas, antes.pesos);
  const sD = montarSerie(depois.partidas, depois.pesos);

  // 6. Nenhuma posição com saldo negativo no fim de dia nenhum.
  for (const id of new Set(depois.partidas.filter((x) => x.ativa).map((x) => x.posicao_id))) {
    const diaNegativo = [...new Set(sD.dias(id))].sort().find((d) => sD.saldo(id, d) < 0);
    if (diaNegativo) anotar({ tipo: 'saldo_negativo', posicao_id: id, dia: diaNegativo, saldo: sD.saldo(id, diaNegativo) });
  }
  let diasDePeso = 0;
  for (const c of componentes) {
    const diasC = [...new Set([...c.grupos.flatMap((id) => sA.dias(id)), ...c.antigas.flatMap((id) => sD.dias(id))])].sort();
    for (const dia of diasC) {
      diasDePeso += 1;
      const a = pesoDoConjunto(sA, c.grupos, dia);
      const d = pesoDoConjunto(sD, c.antigas, dia);
      if (!pesosIguais(a, d)) anotar({ tipo: 'peso_do_grupo', dia, grupos: c.grupos, antes: a, depois: d });
    }
  }

  return {
    diferencas,
    resumo: {
      dias_conferidos: dias.length,
      eventos_conferidos: vA.size,
      dias_de_peso_conferidos: diasDePeso,
      cabecas_no_fim_antes: acA.get('empresa') ?? 0,
      cabecas_no_fim_depois: acD.get('empresa') ?? 0,
    },
  };
};

// ─── Escrita em massa ──────────────────────────────────────────────────────

const atualizarPartidas = async (tx, clienteId, linhas) => {
  if (!linhas.length) return;
  await tx.$executeRaw`
    UPDATE "PartidaRebanho" x
       SET posicao_id = u.posicao_id, delta = u.delta, origem_id = NULL, "updatedAt" = now()
      FROM (SELECT unnest(${linhas.map((l) => l.id)}::text[]) AS id,
                   unnest(${linhas.map((l) => l.posicao_id)}::text[]) AS posicao_id,
                   unnest(${linhas.map((l) => l.delta)}::int[]) AS delta) u
     WHERE x.cliente_id = ${clienteId} AND x.id = u.id`;
};

const moverPesos = async (tx, clienteId, linhas) => {
  if (!linhas.length) return;
  await tx.$executeRaw`
    UPDATE "PesoRebanho" w
       SET posicao_id = u.posicao_id, "updatedAt" = now()
      FROM (SELECT unnest(${linhas.map((l) => l.id)}::text[]) AS id, unnest(${linhas.map((l) => l.posicao_id)}::text[]) AS posicao_id) u
     WHERE w.cliente_id = ${clienteId} AND w.id = u.id`;
};

const apontarTarefas = async (tx, clienteId, linhas) => {
  if (!linhas.length) return;
  await tx.$executeRaw`
    UPDATE "LancamentoTarefa" t
       SET posicao_id = u.posicao_id, "updatedAt" = now()
      FROM (SELECT unnest(${linhas.map((l) => l.id)}::text[]) AS id, unnest(${linhas.map((l) => l.posicao_id)}::text[]) AS posicao_id) u
     WHERE t.cliente_id = ${clienteId} AND t.id = u.id`;
};

// ─── Partidas do período novo: para onde cada uma vai ──────────────────────

/** Rastreio gravado pela volta para cada partida do período novo (a nova simulação pareia por ele). */
export const TIPO_ITEM_POSTERIOR = 'partida_posterior_movida';
/** Fatos que movem cabeças de uma posição para outra (a chegada vai para onde a origem já está). */
const TIPOS_MOVIMENTO = new Set(['TRANSFERENCIA', 'MUDANCA_CATEGORIA', 'JUNCAO']);
/** Id novo no formato das chaves primárias (texto), para a parte que nasce quando uma saída se divide. */
const novoIdParte = () => `v${randomUUID().replace(/-/g, '')}`;

/**
 * Leva as partidas do período novo (grupo P, origem o) para posições antigas, PELO SALDO REAL da origem.
 *
 * Por que não pelo marcador: depois de uma junção antiga (ou da transferência antiga de uma posição juntada), as
 * cabeças da origem juntada ficam na posição antiga do PRINCIPAL; a posição antiga com o marcador dela está zerada.
 * Mandar a saída de o para `RebanhoPosicaoMigrada(P, marcador(o))` deixava essa posição negativa (CHECK do banco).
 *
 * Razão por (grupo, origem) → {posição antiga: saldo}: começa nas partes gravadas pela migração (cada parte
 * reapontada/dividida tem a origem e a posição antiga de onde veio) e anda em ordem causal (data → registrado_em →
 * evento → partida), dia a dia:
 *  - saída ATIVA de (P, o): tira das posições antigas de P que têm saldo de o — a de MAIOR saldo primeiro (empate: a
 *    posição mais antiga, depois o id); se uma não basta, a partida se DIVIDE (a primeira parte fica na linha original,
 *    as outras são linhas novas com o mesmo evento, data e situação). Sem saldo no fim do dia → 409
 *    REBANHO_VOLTA_DIVERGENTE (`saldo_da_origem_insuficiente`), nunca saldo negativo;
 *  - chegada de (Q, o) num movimento (transferência, mudança, junção): vai para a posição antiga de Q que já tem
 *    saldo de o (a de maior saldo); sem ela, e em entrada/nascimento, pelo marcador (`destinoDe`: posição migrada,
 *    calculada ou criada no molde antigo);
 *  - partida INATIVA (fato cancelado) não mexe na razão: vai inteira para a posição de maior saldo da origem (ou pelo
 *    marcador).
 * Cada partida levada (e cada parte nova) gera um item `partida_posterior_movida` (grupo, posição antiga, origem).
 */
const levarPosteriores = async ({ posicoes, posicoesGrupo, partidaPorId, rastreio, posteriores, origens, eventos, destinoDe, semSaldo }) => {
  const eventoPorId = new Map(eventos.map((e) => [e.id, e]));
  /** @type {Map<string, Map<string, number>>} `${grupo}\0${origem}` → posição antiga → saldo */
  const razao = new Map();
  const saldosDe = (grupoId, origemId) => {
    const k = `${grupoId}\u0000${origemId}`;
    if (!razao.has(k)) razao.set(k, new Map());
    return /** @type {Map<string, number>} */ (razao.get(k));
  };
  const somar = (grupoId, origemId, antigaId, q) => {
    const m = saldosDe(grupoId, origemId);
    m.set(antigaId, (m.get(antigaId) ?? 0) + q);
  };
  const criadoEm = (id) => {
    const c = posicoes.get(id)?.createdAt;
    return c ? new Date(c).getTime() : 0;
  };
  const comSaldo = (grupoId, origemId) => [...saldosDe(grupoId, origemId)]
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1] || criadoEm(a[0]) - criadoEm(b[0]) || a[0].localeCompare(b[0]));

  // Lançamentos por dia: as partes da migração (posição antiga conhecida) e as partidas do período novo.
  /** @type {Map<string, Array<{x: any, antiga?: string, ordem: [number, string, number, string]}>>} */
  const porDia = new Map();
  const lancar = (x, antiga) => {
    const ev = eventoPorId.get(x.evento_id);
    if (!porDia.has(x.dia)) porDia.set(x.dia, []);
    // Dentro do evento: as partes da migração, depois as saídas, depois as chegadas.
    const fase = antiga ? 0 : x.delta < 0 ? 1 : 2;
    porDia.get(x.dia)?.push({ x, antiga, ordem: [ev?.registrado ?? 0, x.evento_id, fase, x.id] });
  };
  for (const i of rastreio) {
    const x = partidaPorId.get(i.registro_id);
    if (!x || !i.posicao_antiga_id || !x.ativa || !x.origem_id || !posicoesGrupo.has(x.posicao_id)) continue;
    lancar(x, i.posicao_antiga_id);
  }
  for (const x of posteriores) lancar(x, undefined);
  const comparar = (a, b) => a.ordem[0] - b.ordem[0] || a.ordem[1].localeCompare(b.ordem[1]) || a.ordem[2] - b.ordem[2] || a.ordem[3].localeCompare(b.ordem[3]);

  /** @type {Array<{id: string, grupo_id: string, posicao_id: string, delta: number}>} */
  const movidas = [];
  /** @type {Array<{id: string, grupo_id: string, evento_id: string, posicao_id: string, dia: string, delta: number, ativa: boolean}>} */
  const partesNovas = [];
  /** @type {Array<{registro_id: string, registro_original_id: string, posicao_antiga_id: string, origem_id: string, delta_original: number, ativa_original: boolean}>} */
  const itensPosteriores = [];
  const registrar = (x, partes) => {
    partes.forEach(([antiga, q], n) => {
      const delta = x.delta < 0 ? -q : q;
      const id = n === 0 ? x.id : novoIdParte();
      if (n === 0) movidas.push({ id, grupo_id: x.posicao_id, posicao_id: antiga, delta });
      else partesNovas.push({ id, grupo_id: x.posicao_id, evento_id: x.evento_id, posicao_id: antiga, dia: x.dia, delta, ativa: x.ativa });
      itensPosteriores.push({ registro_id: id, registro_original_id: x.posicao_id, posicao_antiga_id: antiga, origem_id: x.origem_id, delta_original: x.delta, ativa_original: x.ativa });
    });
  };
  const peloMarcador = (x) => destinoDe(posicoes.get(x.posicao_id), origens.get(x.origem_id));

  /** Leva uma saída ativa; `false` quando falta saldo (fica para o fim do dia). */
  const levarSaida = (x) => {
    const q = -x.delta;
    const lista = comSaldo(x.posicao_id, x.origem_id);
    if (lista.reduce((t, [, s]) => t + s, 0) < q) return false;
    const partes = [];
    let falta = q;
    for (const [antiga, s] of lista) {
      if (falta <= 0) break;
      const t = Math.min(falta, s);
      partes.push([antiga, t]);
      somar(x.posicao_id, x.origem_id, antiga, -t);
      falta -= t;
    }
    registrar(x, partes);
    return true;
  };

  const faltas = [];
  for (const dia of [...porDia.keys()].sort()) {
    /** @type {any[]} */
    const adiadas = [];
    for (const { x, antiga } of /** @type {any[]} */ (porDia.get(dia)).sort(comparar)) {
      if (antiga) {
        somar(x.posicao_id, x.origem_id, antiga, x.delta);
        continue;
      }
      if (x.delta < 0) {
        if (!x.ativa) {
          const [maior] = comSaldo(x.posicao_id, x.origem_id);
          registrar(x, [[maior ? maior[0] : await peloMarcador(x), -x.delta]]);
        } else if (!levarSaida(x)) adiadas.push(x);
        continue;
      }
      const ev = eventoPorId.get(x.evento_id);
      const [maior] = TIPOS_MOVIMENTO.has(ev?.tipo) ? comSaldo(x.posicao_id, x.origem_id) : [];
      const alvo = maior ? maior[0] : await peloMarcador(x);
      if (x.ativa) somar(x.posicao_id, x.origem_id, alvo, x.delta);
      registrar(x, [[alvo, x.delta]]);
    }
    // Saídas que esperaram as chegadas do mesmo dia (a regra do modelo novo é o saldo no fim do dia).
    for (const x of adiadas) {
      if (levarSaida(x)) continue;
      faltas.push({
        tipo: 'saldo_da_origem_insuficiente', partida_id: x.id, evento_id: x.evento_id, posicao_id: x.posicao_id, origem_id: x.origem_id, dia,
        pedido: -x.delta, disponivel: comSaldo(x.posicao_id, x.origem_id).reduce((t, [, s]) => t + s, 0),
      });
    }
  }
  if (faltas.length) throw semSaldo(faltas);
  return { movidas, partesNovas, itensPosteriores };
};

const divergente = (empresaId, migracaoId, diferencas, extra = {}) =>
  recusa('REBANHO_VOLTA_DIVERGENTE', 'a conferência da volta achou diferença entre o modelo novo e o antigo; nada foi gravado', {
    empresa_id: empresaId, migracao_id: migracaoId, diferencas: diferencas.slice(0, LIMITE_DIFERENCAS), ...extra,
  });

// ─── Núcleo ────────────────────────────────────────────────────────────────

/**
 * NÚCLEO da volta de UMA fazenda, na transação do chamador (pacote WP-E):
 *  - trava `Empresa FOR UPDATE` → áreas → posições; exige `modelo = 'pasto_categoria'` (409 REBANHO_MODELO_NOVO_INATIVO)
 *    e a migração não desfeita mais recente;
 *  - partidas originais voltam (`posicao_antiga_id`, `delta_original`, `origem_id = NULL`), partes divididas apagadas;
 *    partidas posteriores à ativação vão para a posição antiga onde está o saldo da origem (`levarPosteriores`) ou,
 *    sem ele, por `RebanhoPosicaoMigrada(posicao_nova, marcador)` ou para uma posição antiga nova (limite:
 *    identificador posto no modelo novo vira o da entrada);
 *  - pesos criados apagados, desativados reativados se o evento ainda está ativo, pesos do período novo movidos;
 *    tarefas de volta; `reprojetar`; `modelo = 'por_origem'`; `desfeita_em/_por_usuario_id`, `volta_operation_id`;
 *  - conferência por dia → 409 REBANHO_VOLTA_DIVERGENTE; erro inesperado do banco também vira esse 409.
 * @param {import('@prisma/client').Prisma.TransactionClient | any} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresaId: string, operationKey: string, motivo: string }} p
 * @returns {Promise<{ empresa_id: string, modelo: 'por_origem', migracao_id: string, resumo: Record<string, unknown>, conferencia: Record<string, unknown> }>}
 */
export const voltarNaTransacao = async (tx, contexto, p) => {
  try {
    return await voltarNucleo(tx, contexto, p);
  } catch (e) {
    throw comoDivergenciaDeBanco(e, p.empresaId);
  }
};

/** SQLSTATE transitórios (deadlock, serialização, trava): seguem como estão, para o tratamento de concorrência. */
const SQLSTATE_TRANSITORIOS = new Set(['40P01', '40001', '55P03']);

/**
 * Erro inesperado do banco dentro da volta (CHECK, FK, UNIQUE…) → 409 REBANHO_VOLTA_DIVERGENTE com o detalhe, nunca
 * 500: a transação inteira volta do mesmo jeito. Erro de aplicação e conflito transitório seguem como estão.
 */
const comoDivergenciaDeBanco = (e, empresaId) => {
  if (e instanceof AppError) return e;
  const codigo = typeof e?.code === 'string' ? e.code : '';
  const sqlstate = String(e?.meta?.code ?? '');
  const doBanco = /^P\d{4}$/.test(codigo) || String(e?.name ?? '').startsWith('PrismaClient');
  if (!doBanco || SQLSTATE_TRANSITORIOS.has(sqlstate) || /40P01|40001|55P03/.test(String(e?.message ?? ''))) return e;
  const mensagem = String(e?.meta?.message ?? e?.message ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(-1)[0] ?? '';
  return recusa('REBANHO_VOLTA_DIVERGENTE', 'a volta esbarrou numa regra do banco; nada foi gravado', {
    empresa_id: empresaId,
    diferencas: [{ tipo: 'regra_do_banco', codigo: codigo || null, sqlstate: sqlstate || null, detalhe: mensagem.slice(0, 500) }],
  });
};

/**
 * O núcleo da volta (ver `voltarNaTransacao`).
 * @param {import('@prisma/client').Prisma.TransactionClient | any} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresaId: string, operationKey: string, motivo: string }} p
 * @returns {Promise<{ empresa_id: string, modelo: 'por_origem', migracao_id: string, resumo: Record<string, unknown>, conferencia: Record<string, unknown> }>}
 */
const voltarNucleo = async (tx, contexto, { empresaId, operationKey, motivo }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;

  // 1. Travas (a mesma ordem da migração) e pré-condições.
  const [empresa] = /** @type {Array<{id: string}>} */ (await tx.$queryRaw`SELECT id FROM "Empresa" WHERE cliente_id = ${clienteId} AND id = ${empresaId} FOR UPDATE`);
  if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada');
  const ativacao = await ativacaoDaEmpresa(tx, clienteId, empresaId);
  if (!ehPastoCategoria(ativacao)) {
    throw recusa('REBANHO_MODELO_NOVO_INATIVO', 'a fazenda não usa o modelo pasto × categoria; não há o que desfazer (nada foi gravado)', {
      empresa_id: empresaId, ledger_ativo: !!ativacao, modelo: ativacao ? modeloDaAtivacao(ativacao) : null,
    });
  }
  const migracao = await tx.rebanhoMigracaoModelo.findFirst({
    where: { cliente_id: clienteId, empresa_id: empresaId, desfeita_em: null },
    orderBy: [{ ativada_em: 'desc' }, { id: 'desc' }],
  });
  if (!migracao) {
    throw recusa('REBANHO_MODELO_NOVO_INATIVO', 'a fazenda não tem migração do modelo pasto × categoria a desfazer (nada foi gravado)', { empresa_id: empresaId, modelo: modeloDaAtivacao(ativacao) });
  }
  const areas = await tx.areaPastagem.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId }, select: { id: true } });
  await travarAreas(tx, clienteId, empresaId, areas.map((a) => a.id));
  const idsPosicoes = (await tx.posicaoRebanho.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId }, select: { id: true } })).map((p) => p.id);
  const posicoes = await travarPosicoes(tx, clienteId, idsPosicoes);
  const posicoesGrupo = new Set([...posicoes.values()].filter((p) => ehPosicaoDoGrupo(p)).map((p) => p.id));

  // 2. Instantâneo ANTES.
  const antes = { partidas: await lerPartidas(tx, clienteId, empresaId), pesos: await lerPesos(tx, clienteId, empresaId), eventos: await lerEventos(tx, clienteId, empresaId) };
  const itens = await tx.rebanhoMigracaoItem.findMany({ where: { cliente_id: clienteId, migracao_id: migracao.id }, orderBy: { id: 'asc' } });
  const migradas = await tx.rebanhoPosicaoMigrada.findMany({ where: { cliente_id: clienteId, migracao_id: migracao.id }, orderBy: { id: 'asc' } });
  const porTipo = (tipo) => itens.filter((i) => i.tipo === tipo);

  const uniao = criarUniao();
  /** Posições antigas ligadas a cada grupo (destino dos pesos e das tarefas do modelo novo). */
  /** @type {Map<string, Set<string>>} */
  const vinculos = new Map();
  const vincular = (grupoId, antigaId) => {
    uniao.unir(grupoId, antigaId);
    if (!vinculos.has(grupoId)) vinculos.set(grupoId, new Set());
    vinculos.get(grupoId)?.add(antigaId);
  };
  for (const m of migradas) vincular(m.posicao_nova_id, m.posicao_antiga_id);
  for (const id of posicoesGrupo) uniao.unir(id, id);
  /** (grupo, marcador antigo) → posição antiga. */
  const porMarcador = new Map(migradas.map((m) => [`${m.posicao_nova_id}\u0000${m.origem_antiga}`, m.posicao_antiga_id]));

  // 3. Partidas.
  const partidaPorId = new Map(antes.partidas.map((x) => [x.id, x]));
  const reapontadas = porTipo('partida_reapontada');
  const divididas = porTipo('partida_dividida');
  const idsDoRastreio = new Set([...reapontadas, ...divididas].map((i) => i.registro_id));
  /** @type {Array<{id: string, posicao_id: string, delta: number}>} */
  const restauradas = [];
  let reapontadasAusentes = 0;
  for (const i of reapontadas) {
    const x = partidaPorId.get(i.registro_id);
    if (!x || !i.posicao_antiga_id) {
      reapontadasAusentes += x ? 0 : 1;
      continue;
    }
    if (posicoesGrupo.has(x.posicao_id)) vincular(x.posicao_id, i.posicao_antiga_id);
    restauradas.push({ id: x.id, posicao_id: i.posicao_antiga_id, delta: i.delta_original ?? x.delta });
  }
  const partesApagar = divididas.map((i) => i.registro_id).filter((id) => partidaPorId.has(id));

  // Partidas do período novo: em grupo, fora do rastreio da migração.
  const posteriores = antes.partidas.filter((x) => posicoesGrupo.has(x.posicao_id) && !idsDoRastreio.has(x.id));
  const semOrigem = posteriores.filter((x) => !x.origem_id);
  if (semOrigem.length) {
    throw divergente(empresaId, migracao.id, semOrigem.map((x) => ({ tipo: 'partida_sem_origem', partida_id: x.id, posicao_id: x.posicao_id, evento_id: x.evento_id })));
  }
  const idsOrigens = [...new Set(posteriores.map((x) => /** @type {string} */ (x.origem_id)))];
  const origens = new Map(
    (await tx.lote.findMany({
      where: { cliente_id: clienteId, id: { in: idsOrigens } },
      select: { id: true, nome: true, numero_lote: true, origem: true, nascimento_evento_id: true, identificador_nome: true, identificador_sigla: true, identificador_cor: true },
    })).map((l) => [l.id, l]),
  );
  const semCadastro = idsOrigens.filter((id) => !origens.has(id));
  if (semCadastro.length) throw divergente(empresaId, migracao.id, semCadastro.map((id) => ({ tipo: 'origem_sem_cadastro', origem_id: id })));
  /** @type {Map<string, string>} (grupo, marcador) → posição antiga (achada ou criada) */
  const destinoCalculado = new Map();
  let posicoesAntigasCriadas = 0;
  /** @type {Array<Record<string, unknown>>} */
  const avisos = [];
  const destinoDe = async (grupo, lote) => {
    const marcador = marcadorDaOrigem(lote);
    const k = `${grupo.id}\u0000${marcador}`;
    const mapeada = porMarcador.get(k) ?? destinoCalculado.get(k);
    if (mapeada) return mapeada;
    const { posicao, criada } = await posicaoDaIdentidade(tx, clienteId, empresaId, grupo.area_id, moldeAntigo(grupo, lote, marcador));
    if (criada) {
      posicoesAntigasCriadas += 1;
      avisos.push({ tipo: 'posicao_antiga_criada', posicao_id: posicao.id, grupo_id: grupo.id, origem_id: lote.id, marcador });
    }
    posicoes.set(posicao.id, posicao);
    destinoCalculado.set(k, posicao.id);
    return posicao.id;
  };
  const { movidas, partesNovas, itensPosteriores } = await levarPosteriores({
    posicoes, posicoesGrupo, partidaPorId, rastreio: [...reapontadas, ...divididas], posteriores, origens, eventos: antes.eventos, destinoDe,
    semSaldo: (diferencas) => divergente(empresaId, migracao.id, diferencas),
  });
  for (const m of [...movidas, ...partesNovas]) vincular(m.grupo_id, m.posicao_id);
  if (partesApagar.length) await tx.partidaRebanho.deleteMany({ where: { cliente_id: clienteId, id: { in: partesApagar } } });
  await atualizarPartidas(tx, clienteId, [...restauradas, ...movidas]);
  if (partesNovas.length) {
    await tx.partidaRebanho.createMany({
      data: partesNovas.map((p) => ({
        id: p.id, cliente_id: clienteId, empresa_id: empresaId, evento_id: p.evento_id, posicao_id: p.posicao_id, origem_id: null,
        data_operacional: new Date(`${p.dia}T00:00:00.000Z`), delta: p.delta, ativa: p.ativa,
      })),
    });
  }
  if (itensPosteriores.length) {
    await tx.rebanhoMigracaoItem.createMany({
      data: itensPosteriores.map((i) => ({ cliente_id: clienteId, empresa_id: empresaId, migracao_id: migracao.id, tipo: TIPO_ITEM_POSTERIOR, ...i })),
    });
  }

  // 4. Pesos.
  const pesoPorId = new Map(antes.pesos.map((w) => [w.id, w]));
  const criados = porTipo('peso_criado').map((i) => i.registro_id).filter((id) => pesoPorId.has(id));
  const idsCriados = new Set(criados);
  const reativar = porTipo('peso_desativado')
    .filter((i) => i.ativa_original === true && pesoPorId.has(i.registro_id))
    .map((i) => /** @type {PesoLido} */ (pesoPorId.get(i.registro_id)))
    .filter((w) => !w.ativa && w.situacao === 'ativo' && !posicoesGrupo.has(w.posicao_id))
    .map((w) => w.id);
  if (criados.length) await tx.pesoRebanho.deleteMany({ where: { cliente_id: clienteId, id: { in: criados } } });
  if (reativar.length) await tx.pesoRebanho.updateMany({ where: { cliente_id: clienteId, id: { in: reativar } }, data: { ativa: true } });

  // Pesos do período novo: vão para as posições antigas do grupo com cabeças no fim do dia.
  // As cabeças de cada posição antiga são contadas POR GRUPO de onde vieram (a mesma posição antiga pode receber
  // cabeças de dois grupos — ex.: junção entre identificadores no modelo novo, que volta ao identificador da entrada):
  // o peso de um grupo num dia vai só para as posições antigas com cabeças DESSE grupo naquele dia.
  const partidasDepois = await lerPartidas(tx, clienteId, empresaId);
  const serieSaldo = montarSerie(partidasDepois, []);
  /** @type {PartidaLida[]} posição "grupo × posição antiga" de cada partida (a chave é `${grupo}\0${antiga}`) */
  const porGrupoEAntiga = [];
  const lancarGrupo = (grupoId, antigaId, base, delta) => porGrupoEAntiga.push({ ...base, posicao_id: `${grupoId}\u0000${antigaId}`, delta });
  for (const i of [...reapontadas, ...divididas]) {
    const x = partidaPorId.get(i.registro_id);
    if (x && i.posicao_antiga_id && posicoesGrupo.has(x.posicao_id)) lancarGrupo(x.posicao_id, i.posicao_antiga_id, x, x.delta);
  }
  for (const m of movidas) lancarGrupo(m.grupo_id, m.posicao_id, /** @type {PartidaLida} */ (partidaPorId.get(m.id)), m.delta);
  for (const m of partesNovas) lancarGrupo(m.grupo_id, m.posicao_id, /** @type {PartidaLida} */ (/** @type {unknown} */ ({ id: m.id, evento_id: m.evento_id, dia: m.dia, ativa: m.ativa })), m.delta);
  const serieDoGrupo = montarSerie(porGrupoEAntiga, []);
  const candidatosDe = (grupoId, dia) =>
    [...(vinculos.get(grupoId) ?? [])]
      .map((id) => ({ id, saldo: serieDoGrupo.saldo(`${grupoId}\u0000${id}`, dia) }))
      .sort((a, b) => b.saldo - a.saldo || a.id.localeCompare(b.id));
  /** @type {Array<{id: string, posicao_id: string}>} */
  const pesosMovidos = [];
  const copias = [];
  const pesosSemDestino = [];
  for (const w of antes.pesos.filter((x) => posicoesGrupo.has(x.posicao_id) && !idsCriados.has(x.id))) {
    const candidatos = candidatosDe(w.posicao_id, w.dia);
    if (!candidatos.length) {
      pesosSemDestino.push({ tipo: 'peso_sem_posicao_antiga', peso_id: w.id, posicao_id: w.posicao_id, dia: w.dia });
      continue;
    }
    const comCabecas = candidatos.filter((c) => c.saldo > 0);
    const alvos = w.ativa && comCabecas.length ? comCabecas : [candidatos[0]];
    pesosMovidos.push({ id: w.id, posicao_id: alvos[0].id });
    for (const a of alvos.slice(1)) {
      copias.push({ cliente_id: clienteId, empresa_id: empresaId, evento_id: w.evento_id, posicao_id: a.id, data_operacional: new Date(`${w.dia}T00:00:00.000Z`), peso_medio_kg: w.peso, medido: w.medido, ativa: w.ativa });
    }
  }
  if (pesosSemDestino.length) throw divergente(empresaId, migracao.id, pesosSemDestino);
  await moverPesos(tx, clienteId, pesosMovidos);
  if (copias.length) await tx.pesoRebanho.createMany({ data: copias });

  // 5. Ajuste de peso: em cada dia em que a média das posições antigas diverge do peso do(s) grupo(s).
  const componentes = uniao.componentes()
    .map((ids) => ({ grupos: ids.filter((id) => posicoesGrupo.has(id)), antigas: ids.filter((id) => !posicoesGrupo.has(id)) }))
    .filter((c) => c.grupos.length && c.antigas.length);
  const pesosDepois = await lerPesos(tx, clienteId, empresaId);
  const serieAntes = montarSerie(antes.partidas, antes.pesos);
  const serieDepois = montarSerie(partidasDepois, pesosDepois);
  const eventoPorId = new Map(antes.eventos.map((e) => [e.id, e]));
  const pesoExiste = new Set(pesosDepois.map((w) => `${w.evento_id}\u0000${w.posicao_id}`));
  const ajustes = [];
  for (const c of componentes) {
    const antigas = new Set(c.antigas);
    const diasC = [...new Set([...c.grupos.flatMap((id) => serieAntes.dias(id)), ...c.antigas.flatMap((id) => serieDepois.dias(id))])].sort();
    for (const dia of diasC) {
      const alvo = pesoDoConjunto(serieAntes, c.grupos, dia);
      if (pesosIguais(alvo, pesoDoConjunto(serieDepois, c.antigas, dia))) continue;
      // Âncora: o último fato do dia que move cabeças no componente (sem ele, o último que pesa).
      const ultimo = (ids) => ids.map((id) => eventoPorId.get(id)).filter(Boolean).sort((a, b) => b.registrado - a.registrado || b.id.localeCompare(a.id))[0];
      const ancora = ultimo([...new Set(partidasDepois.filter((x) => x.ativa && x.dia === dia && antigas.has(x.posicao_id)).map((x) => x.evento_id))])
        ?? ultimo([...new Set(pesosDepois.filter((w) => w.ativa && w.dia === dia && antigas.has(w.posicao_id)).map((w) => w.evento_id))]);
      if (!ancora) continue;
      for (const id of c.antigas) {
        if (serieDepois.saldo(id, dia) <= 0 || pesosIguais(serieDepois.peso(id, dia), alvo)) continue;
        if (pesoExiste.has(`${ancora.id}\u0000${id}`)) continue;
        pesoExiste.add(`${ancora.id}\u0000${id}`);
        const novo = { id: `~ajuste-${ajustes.length}`, evento_id: ancora.id, posicao_id: id, dia, peso: alvo, ativa: true, criado: Number.MAX_SAFE_INTEGER, registrado: ancora.registrado };
        serieDepois.acrescentar(novo);
        ajustes.push({ cliente_id: clienteId, empresa_id: empresaId, evento_id: ancora.id, posicao_id: id, data_operacional: new Date(`${dia}T00:00:00.000Z`), peso_medio_kg: alvo, medido: false, ativa: true });
      }
    }
  }
  if (ajustes.length) await tx.pesoRebanho.createMany({ data: ajustes });

  // 6. Tarefas.
  const tarefas = await tx.lancamentoTarefa.findMany({
    where: { cliente_id: clienteId, empresa_id: empresaId, posicao_id: { in: [...posicoesGrupo] } },
    select: { id: true, posicao_id: true },
    orderBy: { id: 'asc' },
  });
  const tarefaDeVolta = new Map(porTipo('tarefa_reapontada').filter((i) => i.posicao_antiga_id).map((i) => [i.registro_id, i.posicao_antiga_id]));
  const cabecasDe = (id) => serieSaldo.saldo(id, '9999-12-31');
  const tarefasApontadas = [];
  let tarefasRestauradas = 0;
  for (const t of tarefas) {
    const original = tarefaDeVolta.get(t.id);
    if (original) {
      tarefasApontadas.push({ id: t.id, posicao_id: original });
      tarefasRestauradas += 1;
      continue;
    }
    const [melhor] = [...(vinculos.get(/** @type {string} */ (t.posicao_id)) ?? [])]
      .map((id) => posicoes.get(id))
      .filter(Boolean)
      .sort((a, b) => cabecasDe(b.id) - cabecasDe(a.id) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id.localeCompare(b.id));
    if (melhor) tarefasApontadas.push({ id: t.id, posicao_id: melhor.id });
    else avisos.push({ tipo: 'tarefa_sem_posicao_antiga', tarefa_id: t.id, posicao_id: t.posicao_id });
  }
  await apontarTarefas(tx, clienteId, tarefasApontadas);

  // 7. Projeção, modelo e cabeçalho.
  await reprojetar(tx, clienteId, [...posicoes.keys()]);

  // 8. Conferência contra o instantâneo ANTES, lida do banco.
  const depois = { partidas: await lerPartidas(tx, clienteId, empresaId), pesos: await lerPesos(tx, clienteId, empresaId), eventos: await lerEventos(tx, clienteId, empresaId) };
  const conferencia = conferirVolta({ antes, depois, componentes, posicoesGrupo });
  if (conferencia.diferencas.length) throw divergente(empresaId, migracao.id, conferencia.diferencas, { resumo: conferencia.resumo });

  const resumo = {
    partidas_restauradas: restauradas.length,
    partidas_restauradas_ausentes: reapontadasAusentes,
    partes_apagadas: partesApagar.length,
    partidas_posteriores_movidas: movidas.length,
    partidas_posteriores_divididas: partesNovas.length,
    posicoes_antigas_criadas: posicoesAntigasCriadas,
    pesos_apagados: criados.length,
    pesos_reativados: reativar.length,
    pesos_movidos: pesosMovidos.length,
    pesos_copiados: copias.length,
    pesos_ajustados: ajustes.length,
    tarefas_restauradas: tarefasRestauradas,
    tarefas_reapontadas: tarefasApontadas.length - tarefasRestauradas,
    posicoes_reprojetadas: posicoes.size,
  };
  const conferenciaPublica = { ...conferencia.resumo, diferencas: [], avisos: avisos.slice(0, LIMITE_DIFERENCAS) };

  await tx.rebanhoLedgerAtivacao.update({
    where: { cliente_id_empresa_id: { cliente_id: clienteId, empresa_id: empresaId } },
    data: { modelo: MODELO_POR_ORIGEM, modelo_ativado_em: null, modelo_ativado_por_usuario_id: null },
  });
  const relatorioAnterior = migracao.relatorio && typeof migracao.relatorio === 'object' && !Array.isArray(migracao.relatorio) ? migracao.relatorio : {};
  const desfeitaEm = agoraDoServidor();
  await tx.rebanhoMigracaoModelo.update({
    where: { cliente_id_id: { cliente_id: clienteId, id: migracao.id } },
    data: {
      desfeita_em: desfeitaEm,
      desfeita_por_usuario_id: auth.usuarioId,
      volta_operation_id: operationKey,
      relatorio: { ...relatorioAnterior, volta: { motivo, desfeita_em: desfeitaEm.toISOString(), resumo, conferencia: conferenciaPublica } },
    },
  });
  await registrarEvento(contexto, {
    acao: 'update',
    entidade: 'RebanhoMigracaoModelo',
    entidadeId: migracao.id,
    dadosAnteriores: { modelo: 'pasto_categoria', desfeita_em: null },
    dadosNovos: { modelo: MODELO_POR_ORIGEM, desfeita_em: desfeitaEm.toISOString(), volta_operation_id: operationKey, motivo, resumo },
  }, tx);

  return { empresa_id: empresaId, modelo: MODELO_POR_ORIGEM, migracao_id: migracao.id, resumo, conferencia: conferenciaPublica };
};

/**
 * POST /rebanho/modelo-novo/volta.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{operation_id?: string, empresa_id?: string, motivo?: string}} entrada
 */
export const voltarModeloNovo = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const operationKey = texto(entrada?.operation_id);
  const empresaId = texto(entrada?.empresa_id);
  const motivo = texto(entrada?.motivo);
  if (!operationKey || !empresaId || !motivo) throw invalido('operation_id, empresa_id e motivo são obrigatórios');
  if (motivo.length > MOTIVO_VOLTA_MAX) throw invalido(`motivo com no máximo ${MOTIVO_VOLTA_MAX} caracteres`, { field: 'motivo' });
  const fingerprint = fingerprintDePayload({ empresaId, motivo });
  const prisma = getPrismaClient();
  const r = await prisma.$transaction(async (tx) => {
    await exigirAdminTenant(contexto, tx);
    return executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey,
      tipoOperacao: TIPO_OPERACAO_VOLTA_MODELO_NOVO,
      fingerprint,
      executar: async () => ({ httpStatus: 200, body: await voltarNaTransacao(tx, contexto, { empresaId, operationKey, motivo }) }),
    });
  }, OPCOES_TRANSACAO_MODELO_NOVO);
  return { status: r.httpStatus, body: { ...r.body, replay: r.replay === true } };
};
