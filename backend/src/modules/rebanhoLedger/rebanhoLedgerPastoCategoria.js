/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400) — os CAMINHOS DE ESCRITA do modelo `pasto_categoria`.
 *
 * Contrato (desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seção 2). Desde a etapa 3B-1 (D-PROD-410) é a ÚNICA
 * implementação: cada função do ledger (serviço, manejos, correção, informação) chama direto a sua daqui, com a
 * `ativacao` já lida sob a trava da empresa, e a mesma forma de resposta de antes (o mapa e os formulários não mudam).
 *
 * Regras comuns a todos os caminhos:
 *  - travas: área (ordem de id) → posição (ordem de id), como hoje;
 *  - toda posição tocada é um GRUPO (`rebanhoLedgerGrupo.posicaoDoGrupo`); posição antiga recebida do cliente →
 *    `rebanhoLedgerOrigem.exigirPosicoesDoModelo` (409 REBANHO_POSICAO_MIGRADA);
 *  - todo evento leva `dados.modelo = 'pasto_categoria'` e `dados.origens` ([{posicao_id, origem_id, delta}]);
 *  - toda partida leva `origem_id` (`inserirPartidasComOrigem`); saída sem origem escolhida = proporcional na data do
 *    fato, imediatamente ANTES dele (`saldosPorOrigemNaData` com `antesDe` + `repartirSaida`); várias saídas da mesma
 *    posição no mesmo fato consomem o mesmo saldo (o repartidor desconta a cada parte);
 *  - peso: a função única de peso derivado (`registrarPesosDerivados`: média ponderada com o que o grupo já tinha,
 *    desconhecido contamina) — inclusive na ENTRADA, que no modelo novo soma a um grupo que pode já ter cabeças;
 *  - fechamento: `validarEReprojetarPorOrigem` (409 REBANHO_SALDO_ORIGEM_NEGATIVO) e
 *    `verificarDependenciasTemporaisModeloNovo`;
 *  - ponte de histórico (`criarPonteMovimentacao`): `lote_ids` = posições + origens tocadas;
 *  - nada escreve em `Lote`, salvo a origem NASCIMENTO (`rebanhoLedgerOrigemNascimento.criarOrigemNascimento`).
 *
 * Respostas: as posições saem por `comoPosicaoPublicaGrupo` com `origens[]` (saldo atual por origem); `data_entrada`
 * (início da ocupação contínua) é da leitura `GET /rebanho/posicoes` e vem nula aqui.
 */

import { rotuloDaOrigem } from '../lotes/entradaDasLinhas.js';
import { Prisma } from '@prisma/client';

import { AppError } from '../../shared/errors/AppError.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { documentoComoPublico } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { registrarEvento } from '../auditoria/auditService.js';
import {
  TIPOS_CANCELAVEIS,
  TIPOS_EVENTO,
  auditarPosicoes,
  comoData,
  criarEvento,
  criarPonteMovimentacao,
  detalheSaldo,
  diaDe,
  diaDoBanco,
  exigirDiaNoLedger,
  garantirPesoBase,
  invalido,
  normal,
  pesoDerivado,
  pesoNaData,
  pesoNum,
  ponto,
  recusa,
  registrarPeso,
  registrarPesosDerivados,
  saldoNaData,
  travarAreas,
  travarPosicoes,
} from './rebanhoLedgerNucleo.js';
import { MODELO_PASTO_CATEGORIA, comoPosicaoPublicaGrupo, ehPosicaoDoGrupo, identificadorNormalizado, moldeDoGrupo, posicaoDoGrupo } from './rebanhoLedgerGrupo.js';
import {
  exigirPosicoesDoModelo,
  inserirPartidasComOrigem,
  posicoesDaOrigem,
  repartirSaida,
  saldosPorOrigemNaData,
  validarEReprojetarPorOrigem,
  verificarDependenciasTemporaisModeloNovo,
} from './rebanhoLedgerOrigem.js';
import { compararOrigens } from './proporcional.js';
import { criarOrigemNascimento } from './rebanhoLedgerOrigemNascimento.js';
import { reciboDeOrigemDoFato, registrosPosterioresDoMovimento, vinculosCausaisDoMovimento } from './rebanhoLedgerService.js';
import {
  desfazerPassagensDoMovimento,
  misturarFatorNaTransferencia,
  sincronizarCochosDasAreas,
  travarCochosDasAreas,
} from '../suplementacaoEventos/passagensCocho.js';

/**
 * @typedef {import('@prisma/client').Prisma.TransactionClient | any} Tx
 * @typedef {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} Contexto
 * @typedef {{ id: string, empresa_id: string, modo: string, data_corte: Date, modelo: string|null }} Ativacao
 * @typedef {{ posicao_id: string, origem_id: string, delta: number }} PartidaComOrigem
 */


// ─── Utilidades comuns do modelo novo ──────────────────────────────────────

/** `dados` de evento do modelo novo (a marca que separa as conferências causais dos dois modelos). */
const comModelo = (dados) => ({ ...dados, modelo: MODELO_PASTO_CATEGORIA });

/** Partidas somadas por (posição, origem), sem zeros, em ordem estável — a forma de `dados.origens`. */
const origensDasPartidas = (partidas) => {
  /** @type {Map<string, PartidaComOrigem>} */
  const m = new Map();
  for (const p of partidas) {
    const k = `${p.posicao_id}\u0000${p.origem_id}`;
    const atual = m.get(k);
    if (atual) atual.delta += p.delta;
    else m.set(k, { posicao_id: p.posicao_id, origem_id: p.origem_id, delta: p.delta });
  }
  return [...m.values()].filter((p) => p.delta !== 0);
};

/** Grava `dados.modelo` + `dados.origens` (e extras) no evento, mantendo o que já está (ex.: `pesos_derivados`). */
const gravarOrigensNoEvento = async (tx, clienteId, evento, partidas, extras = {}) => {
  const dados = { ...(evento.dados && typeof evento.dados === 'object' ? evento.dados : {}), ...extras, modelo: MODELO_PASTO_CATEGORIA, origens: origensDasPartidas(partidas) };
  await tx.eventoRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: evento.id } }, data: { dados } });
  evento.dados = dados;
};

/** Ids citáveis no histórico do modelo novo: as posições (grupos) e as origens tocadas. */
const idsCitadosModeloNovo = (posicaoIds, partidas) => [...new Set([...posicaoIds, ...partidas.map((p) => p.origem_id)].filter(Boolean))];

/**
 * Repartidor de saídas sobre os saldos por origem de várias posições (lidos uma vez, imediatamente antes do fato).
 * Cada `tirar` aplica o proporcional sobre o saldo QUE RESTA e desconta as partes — duas linhas do mesmo fato que
 * tiram da mesma posição não contam a mesma cabeça duas vezes.
 * @param {Map<string, Array<import('./rebanhoLedgerOrigem.js').SaldoDaOrigem>>} saldos
 */
const criarRepartidor = (saldos) => ({
  /**
   * @param {string} posicaoId
   * @param {number} quantidade
   * @param {Record<string, unknown>} [detalhes]
   * @returns {Array<{origem_id: string, quantidade: number}>}
   */
  tirar(posicaoId, quantidade, detalhes = {}) {
    const lista = saldos.get(posicaoId) ?? [];
    const partes = repartirSaida(lista, quantidade, { detalhes: { posicao_id: posicaoId, ...detalhes } });
    for (const p of partes) {
      const s = lista.find((x) => x.origem_id === p.origem_id);
      if (s) s.saldo -= p.quantidade;
    }
    return partes;
  },
  /** Todo o saldo restante de uma posição, por origem (junção: movimento total). */
  tudo(posicaoId) {
    const lista = saldos.get(posicaoId) ?? [];
    const partes = lista.filter((s) => s.origem_id && s.saldo > 0).map((s) => ({ origem_id: /** @type {string} */ (s.origem_id), quantidade: s.saldo }));
    for (const s of lista) if (s.saldo > 0) s.saldo = 0;
    return partes;
  },
});

/**
 * Saldo ATUAL por origem de cada posição (partidas ativas), com os dados públicos da origem, na ordem de desempate.
 * @returns {Promise<Map<string, Array<{origem_id: string, cabecas: number, numero_entrada: string|null, tipo: string|null, data_entrada: string|null, rotulo: string|null, sistema_produtivo: string|null}>>>}
 */
const origensAtuais = async (tx, clienteId, posicaoIds) => {
  const ids = [...new Set(posicaoIds.filter(Boolean))];
  /** @type {Map<string, any[]>} */
  const m = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return m;
  const linhas = /** @type {Array<{posicao_id: string, origem_id: string, cabecas: number, numero_entrada: string|null, tipo: string|null, data_entrada: Date|null, fornecedor_nome: string|null, cidade_origem: string|null, estado_origem: string|null, sistema_produtivo: string|null}>} */ (await tx.$queryRaw`
    SELECT x.posicao_id, x.origem_id, SUM(x.delta)::int AS cabecas, l.numero_entrada, l.tipo, l.data_entrada, l.fornecedor_nome, l.cidade_origem, l.estado_origem, l.sistema_produtivo
      FROM "PartidaRebanho" x
      LEFT JOIN "CADANIMAIS" l ON l.cliente_id = x.cliente_id AND l.id = x.origem_id
     WHERE x.cliente_id = ${clienteId} AND x.posicao_id = ANY(${ids}::text[]) AND x.ativa AND x.origem_id IS NOT NULL
     GROUP BY x.posicao_id, x.origem_id, l.numero_entrada, l.tipo, l.data_entrada, l.fornecedor_nome, l.cidade_origem, l.estado_origem, l.sistema_produtivo
    HAVING SUM(x.delta) <> 0`);
  for (const l of linhas) {
    m.get(l.posicao_id)?.push({
      origem_id: l.origem_id, cabecas: l.cabecas, numero_entrada: l.numero_entrada ?? null, tipo: l.tipo ?? null,
      data_entrada: l.data_entrada ? diaDoBanco(l.data_entrada) : null, rotulo: rotuloDaOrigem({ ...l, data_entrada: l.data_entrada ? diaDoBanco(l.data_entrada) : null }), sistema_produtivo: l.sistema_produtivo ?? null,
    });
  }
  for (const lista of m.values()) lista.sort((a, b) => compararOrigens({ ...a, saldo: a.cabecas }, { ...b, saldo: b.cabecas }));
  return m;
};

/** Formas públicas das posições tocadas (com `origens[]` e `lote_operacional_nome`). */
const publicasDosGrupos = async (tx, clienteId, posicoes, areas) => {
  const lista = [...posicoes];
  const loteIds = [...new Set(lista.map((p) => p.lote_operacional_id).filter(Boolean))];
  const lotesOp = loteIds.length
    ? await tx.loteOperacional.findMany({ where: { cliente_id: clienteId, id: { in: loteIds } }, select: { id: true, nome: true } })
    : [];
  const nomesLote = new Map(lotesOp.map((l) => [l.id, l.nome]));
  const origens = await origensAtuais(tx, clienteId, lista.map((p) => p.id));
  return lista.map((p) => {
    const os = origens.get(p.id) ?? [];
    const maior = [...os].sort((a, b) => b.cabecas - a.cabecas || compararOrigens({ ...a, saldo: a.cabecas }, { ...b, saldo: b.cabecas }))[0];
    return comoPosicaoPublicaGrupo(p, {
      areaNome: areas?.get?.(p.area_id)?.nome ?? null,
      loteNome: p.lote_operacional_id ? (nomesLote.get(p.lote_operacional_id) ?? null) : null,
      origens: os.map((o) => ({ origem_id: o.origem_id, cabecas: o.cabecas, numero_entrada: o.numero_entrada, tipo: o.tipo, data_entrada: o.data_entrada, rotulo: o.rotulo })),
      sistema_produtivo: maior?.sistema_produtivo ?? null,
    });
  });
};

/** Trava a área e as posições dela (ordem área → posição); devolve área e mapa. */
const travarAreaEPosicoes = async (tx, clienteId, empresaId, areaId, extras = []) => {
  const areas = await travarAreas(tx, clienteId, empresaId, [areaId]);
  // D-PROD-440: área → COCHO → posição (as passagens do cocho mudam na mesma transação).
  await travarCochosDasAreas(tx, clienteId, [areaId]);
  const area = areas.get(areaId);
  if (!area) throw new AppError('AREA_NOT_FOUND', 'área não encontrada nesta empresa');
  const daArea = await tx.posicaoRebanho.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, area_id: areaId }, select: { id: true } });
  const posicoes = await travarPosicoes(tx, clienteId, [...daArea.map((p) => p.id), ...extras]);
  return { area, areas, posicoes };
};

/** Saldo de cada posição da área NA DATA (fim do dia), só as que tinham cabeças. */
const comSaldoNaData = async (tx, clienteId, posicoes, areaId, dia) => {
  const m = new Map();
  for (const p of posicoes.values()) {
    if (p.area_id !== areaId) continue;
    const s = await saldoNaData(tx, clienteId, p.id, dia);
    if (s > 0) m.set(p.id, { ...p, quantidade_cabecas: s });
  }
  return m;
};

/** Mesma ordem estável do modelo por origem (numero_lote da posição — nulo nos grupos — e id). */
const ordemEstavel = (a, b) => {
  const n = (p) => (/^\d+$/.test(String(p.numero_lote ?? '').trim()) ? Number(String(p.numero_lote).trim()) : Number.POSITIVE_INFINITY);
  return n(a) - n(b) || String(a.numero_lote ?? '').localeCompare(String(b.numero_lote ?? '')) || String(a.id).localeCompare(String(b.id));
};

/**
 * Primeiro fato (EventoRebanho) DEPOIS de `ref` na ordem (data, registrado_em, id) que tem partida ou peso numa das
 * posições. `somenteAtivos`: só eventos ativos com partidas/pesos ativos (exclusão); sem ele, qualquer registro, mesmo
 * cancelado (correção: o cancelado documenta o que aconteceu ali).
 * @param {Tx} tx
 * @param {string} clienteId
 * @param {string[]} posicaoIds
 * @param {{id: string, dia: string, registrado_em: Date}} ref
 * @param {{somenteAtivos?: boolean, excluir?: string[]}} [opcoes]
 */
const fatoPosteriorNasPosicoes = async (tx, clienteId, posicaoIds, ref, { somenteAtivos = true, excluir = [] } = {}) => {
  const ids = [...new Set(posicaoIds.filter(Boolean))];
  if (!ids.length) return null;
  const fora = [...new Set([ref.id, ...excluir])];
  const ativo = somenteAtivos ? Prisma.sql`AND e2.situacao = 'ativo'` : Prisma.empty;
  const partidaAtiva = somenteAtivos ? Prisma.sql`AND q.ativa` : Prisma.empty;
  const pesoAtivo = somenteAtivos ? Prisma.sql`AND w.ativa` : Prisma.empty;
  const [f] = /** @type {Array<{id: string, tipo: string, data: Date, situacao: string, movimentacao_id: string|null}>} */ (await tx.$queryRaw`
    SELECT e2.id, e2.tipo, e2.data_operacional AS data, e2.situacao, e2.movimentacao_id
      FROM "EventoRebanho" e2
     WHERE e2.cliente_id = ${clienteId} AND NOT (e2.id = ANY(${fora}::text[])) ${ativo}
       AND (e2.data_operacional, e2.registrado_em, e2.id) > (${comoData(ref.dia)}::date, ${ref.registrado_em}::timestamptz, ${ref.id})
       AND (EXISTS (SELECT 1 FROM "PartidaRebanho" q WHERE q.cliente_id = e2.cliente_id AND q.evento_id = e2.id ${partidaAtiva} AND q.posicao_id = ANY(${ids}::text[]))
         OR EXISTS (SELECT 1 FROM "PesoRebanho" w WHERE w.cliente_id = e2.cliente_id AND w.evento_id = e2.id ${pesoAtivo} AND w.posicao_id = ANY(${ids}::text[])))
     ORDER BY e2.data_operacional, e2.registrado_em, e2.id
     LIMIT 1`);
  return f ? { evento_id: f.id, tipo: f.tipo, data: diaDoBanco(f.data), situacao: f.situacao, movimentacao_id: f.movimentacao_id ?? null } : null;
};

/**
 * Fecha um manejo do modelo novo: grava `dados.origens`, valida a linha do tempo (posição e origem) e a guarda
 * temporal, cria a ponte de histórico, audita e responde na forma de hoje.
 */
const concluir = async (tx, contexto, { e, evento, partidas, envolvidas, antes, areas, pedidos, dia, dadosPonte }) => {
  const auth = exigirAuthContext(contexto?.auth);
  await gravarOrigensNoEvento(tx, auth.clienteId, evento, partidas);
  await validarEReprojetarPorOrigem(tx, auth.clienteId, envolvidas, 'REBANHO_SALDO_HISTORICO_NEGATIVO', 'o manejo deixaria saldo negativo numa data; nada foi gravado',
    detalheSaldo(antes, areas, pedidos, dia));
  await verificarDependenciasTemporaisModeloNovo(tx, auth.clienteId, envolvidas, dia, { exceto: evento.id });
  // D-PROD-440: cabeças mudaram (baixa, nascimento, mudança de categoria) → as passagens dos cochos do pasto, na mesma
  // transação (ciclo aberto; ciclo fechado que contém o dia: regra 7). Pesagem não mexe em cabeças.
  if (partidas.length) await sincronizarCochosDasAreas(tx, contexto, { areaIds: [...areas.keys()], dias: [dia], origem: { tipo: 'evento_rebanho', id: evento.id } });
  ponto('apos_validar_manejo');
  const mov = await criarPonteMovimentacao(tx, contexto, {
    clienteId: auth.clienteId, empresaId: e.empresaId, evento, operationKey: e.operationKey, usuarioId: auth.usuarioId,
    dados: { ...dadosPonte, lote_ids: idsCitadosModeloNovo(envolvidas, partidas) },
  });
  ponto('antes_auditoria_manejo');
  const depois = await auditarPosicoes(contexto, tx, auth.clienteId, envolvidas, antes);
  const publicas = await publicasDosGrupos(tx, auth.clienteId, depois.values(), areas);
  return { httpStatus: 201, body: { evento: { id: evento.id, tipo: evento.tipo, data_operacional: dia }, movimentacao: documentoComoPublico(mov), lotes: publicas, posicoes: publicas } };
};

// ─── Entrada (cadastro da entrada de animais) ──────────────────────────────

/**
 * Linhas da entrada (uma por categoria). Etapa 3B-2: toda entrada com cabeças tem linha gravada (sem linha, nada
 * entra). A categoria vazia de uma entrada antiga sem categoria é o grupo sem categoria (null), como antes.
 */
const linhasDaEntrada = (lote) => (Array.isArray(lote.linhas)
  ? [...lote.linhas].sort((a, b) => Number(a.ordem ?? 0) - Number(b.ordem ?? 0))
    .map((l) => ({ categoria: l.categoria || null, sexo: l.sexo ?? null, categoria_manejo_id: l.categoria_manejo_id ?? null, categoria_manejo_nome: l.categoria_manejo_nome ?? null, quantidade: Number(l.cabecas), peso: pesoNum(l.peso_medio_kg) }))
  : []);

/**
 * ENTRADA — par de `registrarEntrada` (rebanhoLedgerService). Uma posição de GRUPO por linha da entrada (na
 * área de entrada; o identificador do grupo é o da entrada), partida `+cabeças` com `origem_id = lote.id`, peso da
 * linha ponderado com o que o grupo já tinha na data (peso desconhecido contamina: `pesoDerivado`/`combinarPesos`),
 * todas as linhas no MESMO evento ENTRADA (`operation_id = entrada-<lote.id>`, `dados.lote_id`, `dados.modelo`,
 * `dados.origens`).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {any} lote o Lote recém-gravado, com `linhas` (EntradaAnimaisLinha) quando houver
 * @param {Ativacao} ativacao
 * @returns {Promise<{evento_id: string, posicao_id: string, posicao_ids: string[]}|null>} mesma resposta de hoje
 */
export const registrarEntradaPastoCategoria = async (tx, contexto, lote, ativacao) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;
  const linhas = linhasDaEntrada(lote);
  const quantidade = linhas.reduce((t, l) => t + (Number(l.quantidade) || 0), 0);
  const areaId = lote.area_destino_id;
  if (!areaId) throw invalido('lote precisa de área de entrada no ledger', { field: 'area_destino_id' });
  if (!lote.data_entrada) throw invalido('lote precisa de data de entrada no ledger', { field: 'data_entrada' });
  const dia = diaDoBanco(lote.data_entrada);
  await exigirDiaNoLedger(tx, clienteId, ativacao, dia);
  if (!(quantidade > 0)) return null;
  const areas = await travarAreas(tx, clienteId, lote.empresa_id, [areaId]);
  await travarCochosDasAreas(tx, clienteId, [areaId]); // D-PROD-440: área → cocho → posição
  const area = areas.get(areaId);
  if (!area) throw new AppError('AREA_NOT_FOUND', 'área de entrada não encontrada nesta empresa');
  const evento = await criarEvento(tx, {
    clienteId, empresaId: lote.empresa_id, tipo: TIPOS_EVENTO.ENTRADA, dia, usuarioId: auth.usuarioId, operationKey: `entrada-${lote.id}`,
    dados: comModelo({ lote_id: lote.id, quantidade, area_id: areaId, ...(linhas.length > 1 ? { linhas: linhas.map((l) => ({ categoria: l.categoria, quantidade: l.quantidade })) } : {}) }),
  });
  /** @type {string[]} */
  const posicoes = [];
  /** @type {PartidaComOrigem[]} */
  const partidas = [];
  /** @type {Map<string, Array<{q: number, posicao_id: string|null, peso_informado: number|null}>>} */
  const pesosPorGrupo = new Map();
  for (const l of linhas) {
    if (!(Number(l.quantidade) > 0)) continue;
    const { posicao } = await posicaoDoGrupo(tx, clienteId, lote.empresa_id, areaId, {
      categoria: l.categoria, sexo: l.sexo, categoria_manejo_id: l.categoria_manejo_id, categoria_manejo_nome: l.categoria_manejo_nome,
      identificador_nome: lote.identificador_nome ?? null, identificador_sigla: lote.identificador_sigla ?? null, identificador_cor: lote.identificador_cor ?? null,
      lote_operacional_id: lote.lote_operacional_id ?? null,
    }, { areaNome: area.nome, dia });
    if (!posicoes.includes(posicao.id)) posicoes.push(posicao.id);
    partidas.push({ posicao_id: posicao.id, origem_id: lote.id, delta: Number(l.quantidade) });
    if (!pesosPorGrupo.has(posicao.id)) pesosPorGrupo.set(posicao.id, []);
    pesosPorGrupo.get(posicao.id)?.push({ q: Number(l.quantidade), posicao_id: null, peso_informado: l.peso ?? null });
  }
  await travarPosicoes(tx, clienteId, posicoes);
  // Peso do grupo NA DATA: ponderado com o que ele já tinha antes deste fato (a mesma função que reconfere depois).
  await registrarPesosDerivados(tx, { clienteId, empresaId: lote.empresa_id, evento, dia, destinos: pesosPorGrupo });
  await inserirPartidasComOrigem(tx, { clienteId, empresaId: lote.empresa_id, eventoId: evento.id, dia, partidas });
  await gravarOrigensNoEvento(tx, clienteId, evento, partidas);
  await validarEReprojetarPorOrigem(tx, clienteId, posicoes, 'REBANHO_SALDO_HISTORICO_NEGATIVO', 'a entrada deixaria saldo negativo', (n) => n);
  await verificarDependenciasTemporaisModeloNovo(tx, clienteId, posicoes, dia, { exceto: evento.id });
  // D-PROD-440: a entrada (compra) num pasto com cocho de ciclo aberto abre a passagem de quem chegou.
  await sincronizarCochosDasAreas(tx, contexto, { areaIds: [areaId], dias: [dia], origem: { tipo: 'evento_rebanho', id: evento.id } });
  await registrarEvento(contexto, { acao: 'create', entidade: 'EventoRebanho', entidadeId: evento.id, dadosNovos: { tipo: evento.tipo, lote_id: lote.id, posicao_id: posicoes[0], posicao_ids: posicoes, quantidade, data_operacional: dia, modelo: MODELO_PASTO_CATEGORIA } }, tx);
  return { evento_id: evento.id, posicao_id: posicoes[0], posicao_ids: posicoes };
};

/** Evento da ATIVAÇÃO/migração (agregado, sem `lote_id`) — nas partidas DESTA origem, ele é a entrada dela. */
const eventoDaAtivacao = (ev) => ev.tipo === TIPOS_EVENTO.ABERTURA || (ev.tipo === TIPOS_EVENTO.ENTRADA && !!ev.dados?.ativacao && !ev.dados?.lote_id);
const eventoDaEntradaDoLote = (ev, loteId) => ev.tipo === TIPOS_EVENTO.ENTRADA && ev.dados?.lote_id === loteId;

/**
 * EXCLUSÃO DE ENTRADA — par de `cancelarEntradaParaExclusao`. Busca as partidas por `origem_id = lote.id` (não por
 * `lote_entrada_id`): só sai se TODAS as partidas ativas dessa origem são do evento ENTRADA próprio (ou da ativação
 * agregada) e nenhum fato posterior ativo toca os grupos; então desativa as partidas da origem e os pesos do evento,
 * reprojeta e cancela o evento próprio (o agregado da ativação fica).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {any} lote
 * @param {Ativacao} ativacao
 * @returns {Promise<{ativo: true, posicoes: number, desfeito: { eventos: string[], partidas: string[], pesos: string[] }}>} `desfeito`: o
 *   que foi desativado, para a volta da lixeira (D-PROD-730)
 */
export const cancelarEntradaParaExclusaoPastoCategoria = async (tx, contexto, lote, ativacao) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;
  const grupos = await posicoesDaOrigem(tx, clienteId, lote.id);
  await travarAreas(tx, clienteId, ativacao.empresa_id, grupos.map((g) => g.area_id));
  await travarCochosDasAreas(tx, clienteId, grupos.map((g) => g.area_id)); // D-PROD-440: área → cocho → posição
  await travarPosicoes(tx, clienteId, grupos.map((g) => g.id));
  const partidas = await tx.partidaRebanho.findMany({ where: { cliente_id: clienteId, origem_id: lote.id, ativa: true }, include: { evento: true } });
  const proprio = (ev) => eventoDaEntradaDoLote(ev, lote.id) || eventoDaAtivacao(ev);
  const alheia = partidas.find((p) => !proprio(p.evento));
  if (alheia) {
    throw new AppError('LOTE_DELETE_BLOCKED', 'a entrada tem movimentação ativa no ledger; cancele-a antes', {
      details: { id: lote.id, motivo: 'movimentacao_ativa', vinculo: 'movimentacoes_mapa', evento_id: alheia.evento_id, evento_tipo: alheia.evento.tipo },
    });
  }
  const eventos = [...new Map(partidas.map((p) => [p.evento_id, p.evento])).values()];
  const tocadas = [...new Set(partidas.map((p) => p.posicao_id))];
  // D-PROD-410: as cabeças vieram de um evento AGREGADO da ativação (saldo de abertura ou migração) que também pôs
  // outras origens no mesmo grupo — o peso gravado é a média das origens e não se separa por origem. Excluir só esta
  // entrada deixaria as outras com o peso errado; recusa (o grupo fica como está).
  for (const ev of eventos) {
    if (eventoDaEntradaDoLote(ev, lote.id)) continue;
    const outra = await tx.partidaRebanho.findFirst({
      where: { cliente_id: clienteId, evento_id: ev.id, posicao_id: { in: tocadas }, ativa: true, NOT: { origem_id: lote.id } },
      select: { posicao_id: true },
    });
    if (outra) {
      throw new AppError('REBANHO_ENTRADA_ABERTURA_COMPARTILHADA', 'as cabeças desta entrada vieram do saldo de abertura junto com outras entradas do mesmo grupo; o peso do grupo é a média delas e não se separa — a entrada não pode ser excluída sozinha (nada foi alterado)', {
        details: { id: lote.id, evento_id: ev.id, evento_tipo: ev.tipo, posicao_id: outra.posicao_id },
      });
    }
  }
  // Nada depois: nenhum fato ativo posterior à entrada nos grupos dela (o grupo é compartilhado com outras origens).
  for (const ev of eventos) {
    const depois = await fatoPosteriorNasPosicoes(tx, clienteId, tocadas, { id: ev.id, dia: diaDoBanco(ev.data_operacional), registrado_em: ev.registrado_em }, { excluir: eventos.map((x) => x.id) });
    if (depois) {
      throw new AppError('LOTE_DELETE_BLOCKED', 'há fato posterior à entrada no grupo dela; cancele-o antes', {
        details: { id: lote.id, motivo: 'movimentacao_ativa', vinculo: 'movimentacoes_mapa', evento_id: depois.evento_id, evento_tipo: depois.tipo, data: depois.data },
      });
    }
  }
  if (partidas.length) await tx.partidaRebanho.updateMany({ where: { cliente_id: clienteId, id: { in: partidas.map((p) => p.id) } }, data: { ativa: false } });
  /** @type {string[]} */
  const pesosDesativados = [];
  for (const ev of eventos) {
    // Peso do evento nos grupos: o da entrada própria sai; o da ativação agregada só sai no grupo em que ela era só desta origem.
    let grupos = tocadas;
    if (!eventoDaEntradaDoLote(ev, lote.id)) {
      const outras = await tx.partidaRebanho.findMany({ where: { cliente_id: clienteId, evento_id: ev.id, posicao_id: { in: tocadas }, NOT: { origem_id: lote.id } }, select: { posicao_id: true } });
      const compartilhadas = new Set(outras.map((o) => o.posicao_id));
      grupos = tocadas.filter((id) => !compartilhadas.has(id));
    }
    if (grupos.length) {
      const pesos = await tx.pesoRebanho.findMany({ where: { cliente_id: clienteId, evento_id: ev.id, posicao_id: { in: grupos }, ativa: true }, select: { id: true } });
      pesosDesativados.push(...pesos.map((w) => w.id));
      await tx.pesoRebanho.updateMany({ where: { cliente_id: clienteId, evento_id: ev.id, posicao_id: { in: grupos } }, data: { ativa: false } });
    }
  }
  await validarEReprojetarPorOrigem(tx, clienteId, tocadas, 'REBANHO_SALDO_HISTORICO_NEGATIVO', 'excluir a entrada deixaria saldo negativo numa data; nada foi alterado', (n) => n);
  const diaMin = eventos.map((ev) => diaDoBanco(ev.data_operacional)).sort()[0];
  if (diaMin) await verificarDependenciasTemporaisModeloNovo(tx, clienteId, tocadas, diaMin, {});
  for (const ev of eventos) {
    if (!eventoDaEntradaDoLote(ev, lote.id)) continue;
    await tx.eventoRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: ev.id } }, data: { situacao: 'cancelado', cancelado_em: new Date(), cancelado_por_usuario_id: auth.usuarioId, motivo_cancelamento: 'exclusão do lote no cadastro' } });
  }
  // D-PROD-440: as passagens que a entrada abriu saem (as partidas dela já estão inativas).
  const proprios = eventos.filter((ev) => eventoDaEntradaDoLote(ev, lote.id));
  if (proprios.length) {
    await sincronizarCochosDasAreas(tx, contexto, {
      areaIds: grupos.map((g) => g.area_id), dias: proprios.map((ev) => diaDoBanco(ev.data_operacional)), origem: { tipo: 'evento_rebanho', id: proprios[0].id },
    });
  }
  return { ativo: true, posicoes: tocadas.length, desfeito: { eventos: proprios.map((ev) => ev.id), partidas: partidas.map((p) => p.id), pesos: pesosDesativados } };
};

// ─── Transferência ─────────────────────────────────────────────────────────

/**
 * D-PROD-440 — mistura de fator na transferência, item a item: cada grupo de destino fica com a média dos fatores
 * pelas cabeças (as que já tinha + as que chegaram antes no mesmo fato). Anotada no fato para o cancelamento desfazer.
 * @param {Tx} tx @param {Contexto} contexto
 * @param {{ itens: Array<{posicao_id: string, quantidade: number}>, destinos: Map<string, string>, antes: Map<string, any>, eventoId: string }} p
 */
const misturarFatoresDaTransferencia = async (tx, contexto, { itens, destinos, antes, eventoId }) => {
  /** @type {Map<string, { cabecas: number, fator: number|null }>} */
  const estado = new Map();
  for (const it of itens) {
    const destinoId = destinos.get(it.posicao_id);
    const fonte = antes.get(it.posicao_id);
    if (!destinoId || !fonte) continue;
    const d = antes.get(destinoId);
    const atual = estado.get(destinoId) ?? { cabecas: Math.max(0, Number(d?.quantidade_cabecas ?? 0)), fator: fatorDoGrupo(d) };
    const item = await misturarFatorNaTransferencia(tx, contexto, {
      posicaoDestinoId: destinoId,
      cabecasDestinoAntes: atual.cabecas,
      fatorDestino: atual.fator,
      cabecasChegando: it.quantidade,
      fatorChegando: fatorDoGrupo(fonte),
      eventoRebanhoId: eventoId,
    });
    estado.set(destinoId, { cabecas: atual.cabecas + it.quantidade, fator: item ? item.depois : atual.fator });
  }
};

/** Fator de consumo do grupo (null = ainda não aprendeu). @param {any} p */
const fatorDoGrupo = (p) => (p?.fator_consumo === null || p?.fator_consumo === undefined ? null : Number(Number(p.fator_consumo).toFixed(4)));

/**
 * TRANSFERÊNCIA — par de `executarTransferencia` (entrada já normalizada por `lerEntradaTransferencia`). Em cada
 * item, o proporcional na FONTE (saldo por origem imediatamente antes do fato); o destino é o MESMO grupo
 * (`moldeDoGrupo`) na área de destino, com as MESMAS origens (partidas −q/+q por origem). Peso derivado por destino
 * como hoje (`registrarPesosDerivados`). Resposta igual à de hoje (`evento`, `movimentacao`, `posicoes`, `lotes`).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {{operationKey: string, empresaId: string, areaDestinoId: string, data: string, dia: string, itens: Array<{posicao_id: string, quantidade: number}>, observacoes: string|null}} e
 * @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const executarTransferenciaPastoCategoria = async (tx, contexto, e, ativacao) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;
  await exigirDiaNoLedger(tx, clienteId, ativacao, e.dia);
  // Leitura sem trava só para saber as áreas; a trava vem em seguida, na ordem área → posição.
  const previas = await tx.posicaoRebanho.findMany({ where: { cliente_id: clienteId, id: { in: e.itens.map((i) => i.posicao_id) } }, select: { id: true, area_id: true, empresa_id: true, chave_identidade: true } });
  const porIdPrevia = new Map(previas.map((p) => [p.id, p]));
  for (const it of e.itens) {
    const p = porIdPrevia.get(it.posicao_id);
    if (!p || p.empresa_id !== e.empresaId) throw new AppError('POSICAO_REBANHO_NOT_FOUND', 'posição não encontrada nesta empresa', { details: { posicao_id: it.posicao_id } });
  }
  await exigirPosicoesDoModelo(tx, clienteId, previas);
  const areas = await travarAreas(tx, clienteId, e.empresaId, [e.areaDestinoId, ...previas.map((p) => p.area_id)]);
  await travarCochosDasAreas(tx, clienteId, [e.areaDestinoId, ...previas.map((p) => p.area_id)]); // D-PROD-440: área → cocho → posição
  const destino = areas.get(e.areaDestinoId);
  if (!destino) throw new AppError('AREA_NOT_FOUND', 'área de destino não encontrada nesta empresa');
  if (destino.ativo === false) throw recusa('REBANHO_AREA_INATIVA', 'área de destino inativa');
  const fontes = await travarPosicoes(tx, clienteId, e.itens.map((i) => i.posicao_id));
  for (const it of e.itens) {
    const o = fontes.get(it.posicao_id);
    if (!o || o.empresa_id !== e.empresaId) throw new AppError('POSICAO_REBANHO_NOT_FOUND', 'posição não encontrada nesta empresa', { details: { posicao_id: it.posicao_id } });
    if (o.area_id === e.areaDestinoId) throw recusa('REBANHO_DESTINO_IGUAL_ORIGEM', 'a área de destino é a mesma da origem', { posicao_id: o.id });
  }
  ponto('apos_validar');

  // Destino de cada item: o MESMO grupo (classificação + identificador) na área de destino.
  const destinos = new Map();
  for (const it of e.itens) {
    const { posicao } = await posicaoDoGrupo(tx, clienteId, e.empresaId, e.areaDestinoId, moldeDoGrupo(fontes.get(it.posicao_id)), { areaNome: destino.nome, dia: e.dia });
    destinos.set(it.posicao_id, posicao.id);
  }
  const todas = await travarPosicoes(tx, clienteId, [...e.itens.map((i) => i.posicao_id), ...destinos.values()]);
  const antes = new Map(todas);

  const evento = await criarEvento(tx, {
    clienteId, empresaId: e.empresaId, tipo: TIPOS_EVENTO.TRANSFERENCIA, dia: e.dia, usuarioId: auth.usuarioId, operationKey: e.operationKey,
    dados: comModelo({
      area_destino_id: destino.id,
      area_destino_nome: destino.nome,
      ...(e.observacoes ? { observacoes: e.observacoes } : {}),
      itens: e.itens.map((it) => {
        const o = todas.get(it.posicao_id);
        return {
          origem_posicao_id: o.id, destino_posicao_id: destinos.get(it.posicao_id), quantidade: it.quantidade,
          area_origem_id: o.area_id, area_origem_nome: areas.get(o.area_id)?.nome ?? null,
          lote_entrada_id: null, nome: o.nome, categoria: o.categoria, sexo: o.sexo,
        };
      }),
    }),
  });
  ponto('apos_evento');
  for (const p of todas.values()) await garantirPesoBase(tx, clienteId, p);
  const entradasPorDestino = new Map();
  for (const it of e.itens) {
    const d = destinos.get(it.posicao_id);
    if (!entradasPorDestino.has(d)) entradasPorDestino.set(d, []);
    entradasPorDestino.get(d).push({ q: it.quantidade, posicao_id: it.posicao_id, peso_informado: null });
  }
  await registrarPesosDerivados(tx, { clienteId, empresaId: e.empresaId, evento, dia: e.dia, destinos: entradasPorDestino });
  // Proporcional na fonte, imediatamente antes deste fato; o destino recebe as mesmas origens.
  const repartidor = criarRepartidor(await saldosPorOrigemNaData(tx, clienteId, e.itens.map((i) => i.posicao_id), e.dia, { antesDe: evento }));
  /** @type {PartidaComOrigem[]} */
  const partidas = [];
  const partesPorItem = [];
  let n = 0;
  for (const it of e.itens) {
    const o = todas.get(it.posicao_id);
    const partes = repartidor.tirar(it.posicao_id, it.quantidade, { data: e.dia, area_id: o.area_id, area_nome: areas.get(o.area_id)?.nome ?? null, nome: o.nome });
    const itemPartidas = partes.flatMap((pt) => [
      { posicao_id: it.posicao_id, origem_id: pt.origem_id, delta: -pt.quantidade },
      { posicao_id: destinos.get(it.posicao_id), origem_id: pt.origem_id, delta: pt.quantidade },
    ]);
    await inserirPartidasComOrigem(tx, { clienteId, empresaId: e.empresaId, eventoId: evento.id, dia: e.dia, partidas: itemPartidas });
    partidas.push(...itemPartidas);
    partesPorItem.push(partes);
    n += 1;
    if (n === 1) ponto('apos_primeira_partida');
  }
  const itensComOrigens = evento.dados.itens.map((x, i) => ({ ...x, origens: partesPorItem[i] }));
  await gravarOrigensNoEvento(tx, clienteId, evento, partidas, { itens: itensComOrigens });
  const envolvidas = [...todas.keys()];
  await validarEReprojetarPorOrigem(tx, clienteId, envolvidas, 'REBANHO_SALDO_HISTORICO_NEGATIVO', 'a transferência deixaria saldo negativo numa data; nada foi gravado',
    detalheSaldo(todas, areas, new Map(e.itens.map((it) => [it.posicao_id, it.quantidade])), e.dia));
  await verificarDependenciasTemporaisModeloNovo(tx, clienteId, envolvidas, e.dia, { exceto: evento.id });
  // D-PROD-440: o fator anda com o gado — o grupo de destino mistura o fator de quem chegou (média pelas cabeças) — e
  // as passagens dos cochos da origem e do destino mudam na mesma transação.
  await misturarFatoresDaTransferencia(tx, contexto, { itens: e.itens, destinos, antes, eventoId: evento.id });
  await sincronizarCochosDasAreas(tx, contexto, { areaIds: [...areas.keys()], dias: [e.dia], origem: { tipo: 'evento_rebanho', id: evento.id } });
  ponto('apos_segunda_posicao');

  const primeira = todas.get(e.itens[0].posicao_id);
  const total = e.itens.reduce((t, it) => t + it.quantidade, 0);
  const mov = await criarPonteMovimentacao(tx, contexto, {
    clienteId, empresaId: e.empresaId, evento, operationKey: e.operationKey, usuarioId: auth.usuarioId,
    dados: {
      tipo: 'Transferência de Área',
      lote: primeira.nome,
      lote_id: primeira.id,
      lote_ids: idsCitadosModeloNovo(envolvidas, partidas),
      quantidade_animais: total,
      data_movimentacao: e.data,
      area_origem_id: primeira.area_id,
      area_origem_nome: areas.get(primeira.area_id)?.nome ?? null,
      area_destino_id: destino.id,
      area_destino_nome: destino.nome,
      categoria_animal: [...new Set(e.itens.map((it) => todas.get(it.posicao_id).categoria).filter(Boolean))].join(', ') || null,
      linhas: itensComOrigens,
      ...(e.observacoes ? { observacoes: e.observacoes } : {}),
    },
  });
  ponto('antes_auditoria');
  const depois = await auditarPosicoes(contexto, tx, clienteId, envolvidas, antes);
  const publicas = await publicasDosGrupos(tx, clienteId, depois.values(), areas);
  return {
    httpStatus: 201,
    body: {
      evento: { id: evento.id, tipo: evento.tipo, data_operacional: e.dia, registrado_em: evento.registrado_em.toISOString() },
      movimentacao: documentoComoPublico(mov),
      posicoes: publicas,
      lotes: publicas,
    },
  };
};

// ─── Morte / Abate ─────────────────────────────────────────────────────────

/**
 * MORTE/ABATE — par de `baixaNoLedger`. `deps.distribuirBaixa` entre os grupos da área como hoje; dentro de cada
 * grupo, o proporcional entre as origens (a origem escolhida pelo usuário é da etapa 4: REBANHO_ORIGEM_SEM_SALDO
 * reservado).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {any} e entrada normalizada da baixa (`lerEntradaBaixa`)
 * @param {{CATEGORIAS_OFICIAIS: Record<string,string>, distribuirBaixa: Function, POLITICA_ALOCACAO: string}} deps
 * @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const baixaPastoCategoria = async (tx, contexto, e, deps, ativacao) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;
  const dia = diaDe(e.dataMovimentacao);
  await exigirDiaNoLedger(tx, clienteId, ativacao, dia);
  const { area, areas, posicoes } = await travarAreaEPosicoes(tx, clienteId, e.empresaId, e.areaId, e.selecionados ?? []);
  if (e.selecionados) {
    const fora = e.selecionados.find((id) => posicoes.get(id)?.empresa_id !== e.empresaId);
    if (fora) throw new AppError('POSICAO_REBANHO_NOT_FOUND', 'posição selecionada não encontrada nesta empresa', { details: { posicao_id: fora } });
    await exigirPosicoesDoModelo(tx, clienteId, e.selecionados.map((id) => posicoes.get(id)));
  }
  const filtro = e.selecionados ? new Set(e.selecionados) : null;
  const naData = await comSaldoNaData(tx, clienteId, posicoes, area.id, dia);
  // Só grupos: uma posição antiga com saldo (dado inconsistente numa fazenda migrada) não entra na distribuição.
  const elegiveis = [...naData.values()].filter((p) => ehPosicaoDoGrupo(p) && (!filtro || filtro.has(p.id)));
  for (const linha of e.linhas) {
    const oficial = Object.keys(deps.CATEGORIAS_OFICIAIS).find((c) => normal(c) === normal(linha.categoria));
    if (!oficial) continue;
    const divergente = elegiveis.find((p) => normal(p.categoria) === normal(linha.categoria) && p.sexo && normal(p.sexo) !== normal(deps.CATEGORIAS_OFICIAIS[oficial]));
    if (divergente) throw recusa('BAIXA_CLASSIFICACAO_DIVERGENTE', 'há posição desta categoria com sexo incompatível; corrija antes de baixar', { posicao_id: divergente.id, categoria: linha.categoria, sexo: divergente.sexo });
  }
  const linhas = deps.distribuirBaixa(elegiveis, e.linhas);
  const baixaPorPosicao = new Map();
  for (const l of linhas) for (const d of l.distribuicao) baixaPorPosicao.set(d.lote_id, (baixaPorPosicao.get(d.lote_id) ?? 0) + d.quantidade);
  const tipo = e.tipo === 'Morte' ? TIPOS_EVENTO.MORTE : TIPOS_EVENTO.ABATE;
  const evento = await criarEvento(tx, {
    clienteId, empresaId: e.empresaId, tipo, dia, usuarioId: auth.usuarioId, operationKey: e.operationKey,
    dados: comModelo({ tipo: e.tipo, area_id: area.id, linhas: linhas.map((l) => ({ ...l })), ...(e.observacoes ? { observacoes: e.observacoes } : {}) }),
  });
  // Dentro de cada grupo: o proporcional entre as origens, imediatamente antes deste fato.
  const repartidor = criarRepartidor(await saldosPorOrigemNaData(tx, clienteId, [...baixaPorPosicao.keys()], dia, { antesDe: evento }));
  /** @type {PartidaComOrigem[]} */
  const partidas = [];
  const origensPorPosicao = new Map();
  let n = 0;
  for (const [posicaoId, q] of baixaPorPosicao) {
    const partes = repartidor.tirar(posicaoId, q, { data: dia, area_id: area.id, area_nome: area.nome });
    origensPorPosicao.set(posicaoId, partes);
    const daPosicao = partes.map((pt) => ({ posicao_id: posicaoId, origem_id: pt.origem_id, delta: -pt.quantidade }));
    await inserirPartidasComOrigem(tx, { clienteId, empresaId: e.empresaId, eventoId: evento.id, dia, partidas: daPosicao });
    partidas.push(...daPosicao);
    n += 1;
    if (n === 1) ponto('apos_primeira_partida');
  }
  const participantes = [...baixaPorPosicao.keys()].map((id) => posicoes.get(id));
  const nome = (id) => ({ nome: posicoes.get(id).nome, numero_lote: posicoes.get(id).numero_lote ?? null });
  const total = e.linhas.reduce((t, l) => t + l.quantidade, 0);
  const saldosAntes = new Map(participantes.map((p) => [p.id, naData.get(p.id).quantidade_cabecas]));
  return concluir(tx, contexto, {
    e, evento, partidas, envolvidas: participantes.map((p) => p.id), antes: posicoes, areas, pedidos: baixaPorPosicao, dia,
    dadosPonte: {
      tipo: e.tipo,
      lote: participantes[0].nome,
      lote_id: participantes[0].id,
      quantidade_animais: total,
      data_movimentacao: e.dataMovimentacao,
      area_origem_id: area.id,
      area_origem_nome: area.nome,
      categoria_animal: [...new Set(e.linhas.map((l) => l.categoria))].join(', '),
      baixa: {
        politica_alocacao: deps.POLITICA_ALOCACAO,
        politica_origem: 'proporcional',
        total_cabecas: total,
        lotes: participantes.map((p) => ({
          lote_id: p.id, posicao_id: p.id, lote_entrada_id: null, ...nome(p.id), quantidade: baixaPorPosicao.get(p.id),
          saldo_antes: saldosAntes.get(p.id), saldo_depois: saldosAntes.get(p.id) - baixaPorPosicao.get(p.id), origens: origensPorPosicao.get(p.id) ?? [],
        })),
      },
      linhas: linhas.map((l) => ({ ...l, distribuicao: l.distribuicao.map((d) => ({ ...d, posicao_id: d.lote_id, ...nome(d.lote_id) })) })),
      ...(e.observacoes ? { observacoes: e.observacoes } : {}),
    },
  });
};

// ─── Nascimento, Pesagem, Mudança de categoria (o comando do rebanho) ──────

/**
 * @typedef {{CATEGORIAS_OFICIAIS: Record<string,string>, CATEGORIAS_MATERNAS: readonly string[], categoriaDoFilhote: Function, resolverCategoriaManejo: Function}} DepsRebanho
 */

/** Abre o fato do comando do rebanho (guarda temporal, travas, saldo na data, evento). */
const abrirFatoDoRebanho = async (tx, contexto, e, ativacao, tipo, extras = []) => {
  const auth = exigirAuthContext(contexto?.auth);
  const dia = diaDe(e.dataMovimentacao);
  await exigirDiaNoLedger(tx, auth.clienteId, ativacao, dia);
  const { area, areas, posicoes } = await travarAreaEPosicoes(tx, auth.clienteId, e.empresaId, e.areaId, extras);
  // Posições pedidas pelo cliente (pesagem): grupos; uma antiga migrada → 409 com o grupo novo.
  await exigirPosicoesDoModelo(tx, auth.clienteId, extras.map((id) => posicoes.get(id)).filter(Boolean));
  const naData = await comSaldoNaData(tx, auth.clienteId, posicoes, area.id, dia);
  for (const [id, p] of naData) if (!ehPosicaoDoGrupo(p)) naData.delete(id);
  const evento = await criarEvento(tx, {
    clienteId: auth.clienteId, empresaId: e.empresaId, tipo, dia, usuarioId: auth.usuarioId, operationKey: e.operationKey,
    dados: comModelo({ tipo: e.tipo, area_id: area.id, linhas: e.linhas, ...(e.observacoes ? { observacoes: e.observacoes } : {}) }),
  });
  return { auth, dia, area, areas, posicoes, naData, evento };
};

/** Dados da ponte comuns aos três manejos do comando do rebanho. */
const ponteDoRebanho = (e, area, lista, total, linhasPonte) => ({
  tipo: e.tipo,
  lote: lista[0]?.nome ?? null,
  lote_id: lista[0]?.id ?? null,
  quantidade_animais: total,
  data_movimentacao: e.dataMovimentacao,
  area_origem_id: area.id,
  area_origem_nome: area.nome,
  ...(e.modoPesagem ? { modo_pesagem: e.modoPesagem } : {}),
  linhas: linhasPonte,
  ...(e.observacoes ? { observacoes: e.observacoes } : {}),
});

/** Valor único de uma lista (ou null quando há mais de um). */
const unico = (valores) => {
  const s = [...new Set(valores.map((v) => v ?? null))];
  return s.length === 1 ? s[0] : null;
};

/**
 * NASCIMENTO — a parte de `rebanhoNoLedger` com `e.tipo === 'Nascimento'`. Cria a origem NASCIMENTO
 * (`criarOrigemNascimento`, uma `Lote` escondida da lista de entradas, `nascimento_evento_id` = o evento; UMA por
 * evento) e põe os filhotes no grupo (área, categoria do filhote, sexo, categoria de manejo, sem identificador) com
 * essa origem; `maes_posicao_ids` = os grupos de matrizes vivos na data; `maes_lote_ids` = as origens deles.
 * @param {Tx} tx @param {Contexto} contexto @param {any} e @param {DepsRebanho} deps @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const nascimentoPastoCategoria = async (tx, contexto, e, deps, ativacao) => {
  const { auth, dia, area, areas, posicoes, naData, evento } = await abrirFatoDoRebanho(tx, contexto, e, ativacao, TIPOS_EVENTO.NASCIMENTO);
  const vivas = [...naData.values()];
  // Validação e classificação de todas as linhas ANTES de criar a origem (nada de origem sem filhote).
  const preparadas = [];
  for (const linha of e.linhas) {
    const maternal = deps.CATEGORIAS_MATERNAS.some((c) => normal(c) === normal(linha.categoria_mae));
    const maes = vivas.filter((p) => normal(p.categoria) === normal(linha.categoria_mae) && normal(p.sexo) === 'FEMEA');
    if (!maternal || !maes.length) {
      throw recusa('MANEJO_CATEGORIA_MAE_INVALIDA', 'não há posição ativa de FÊMEAS de categoria de matriz desta categoria na área', { categoria_mae: linha.categoria_mae });
    }
    const categoria = deps.categoriaDoFilhote(linha.sexo);
    // Recém-nascido: idade 0 desempata categorias de manejo da mesma oficial (0–8 antes de 9–12).
    const cm = await deps.resolverCategoriaManejo(tx, auth.clienteId, e.empresaId, categoria, null, 0);
    preparadas.push({ linha, maes, categoria, cm });
  }
  const total = e.linhas.reduce((t, l) => t + l.quantidade, 0);
  const origem = await criarOrigemNascimento(tx, contexto, {
    clienteId: auth.clienteId, empresaId: e.empresaId, evento, dia, areaId: area.id, areaNome: area.nome, quantidade: total,
    categoria: unico(preparadas.map((x) => x.categoria)), sexo: unico(preparadas.map((x) => x.linha.sexo)),
    categoriaManejoId: unico(preparadas.map((x) => x.cm?.id ?? null)), categoriaManejoNome: unico(preparadas.map((x) => x.cm?.nome ?? null)),
  });
  const origensDasMaes = await saldosPorOrigemNaData(tx, auth.clienteId, vivas.map((p) => p.id), dia, { antesDe: evento });
  /** @type {PartidaComOrigem[]} */
  const partidas = [];
  const linhasPonte = [];
  const tocadas = new Set();
  const pesosPorDestino = new Map();
  for (const { linha, maes, categoria, cm } of preparadas) {
    const { posicao } = await posicaoDoGrupo(tx, auth.clienteId, e.empresaId, area.id, {
      categoria, sexo: linha.sexo, categoria_manejo_id: cm?.id ?? null, categoria_manejo_nome: cm?.nome ?? null,
    }, { areaNome: area.nome, dia });
    posicoes.set(posicao.id, posicao);
    await garantirPesoBase(tx, auth.clienteId, posicao);
    if (!pesosPorDestino.has(posicao.id)) pesosPorDestino.set(posicao.id, []);
    pesosPorDestino.get(posicao.id).push({ q: linha.quantidade, posicao_id: null, peso_informado: linha.peso_medio_kg ?? null });
    partidas.push({ posicao_id: posicao.id, origem_id: origem.id, delta: linha.quantidade });
    tocadas.add(posicao.id);
    const maesOrigens = [...new Set(maes.flatMap((m) => (origensDasMaes.get(m.id) ?? []).filter((s) => s.saldo > 0).map((s) => s.origem_id)).filter(Boolean))];
    linhasPonte.push({
      sexo: linha.sexo, categoria_mae: linha.categoria_mae, categoria_filhote: categoria, quantidade: linha.quantidade, peso_medio_kg: linha.peso_medio_kg ?? null,
      posicao_id: posicao.id, origem_id: origem.id, maes_posicao_ids: maes.map((m) => m.id), maes_lote_ids: maesOrigens,
      lote_criado: false,
    });
  }
  await travarPosicoes(tx, auth.clienteId, [...tocadas]);
  await registrarPesosDerivados(tx, { clienteId: auth.clienteId, empresaId: e.empresaId, evento, dia, destinos: pesosPorDestino });
  await inserirPartidasComOrigem(tx, { clienteId: auth.clienteId, empresaId: e.empresaId, eventoId: evento.id, dia, partidas });
  await gravarOrigensNoEvento(tx, auth.clienteId, evento, partidas, { origem_nascimento_id: origem.id });
  ponto('apos_primeira_partida');
  const envolvidas = [...tocadas];
  const lista = envolvidas.map((id) => posicoes.get(id));
  return concluir(tx, contexto, {
    e, evento, partidas, envolvidas, antes: posicoes, areas, pedidos: new Map(), dia,
    dadosPonte: { ...ponteDoRebanho(e, area, lista, total, linhasPonte), origem_nascimento_id: origem.id },
  });
};

/**
 * PESAGEM — a parte de `rebanhoNoLedger` com `e.tipo === 'Pesagem'`: por posição (o grupo), como hoje; `linhas[].lote_id`
 * é o id do grupo.
 * @param {Tx} tx @param {Contexto} contexto @param {any} e @param {DepsRebanho} deps @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const pesagemPastoCategoria = async (tx, contexto, e, deps, ativacao) => {
  void deps;
  const { auth, dia, area, areas, posicoes, evento } = await abrirFatoDoRebanho(tx, contexto, e, ativacao, TIPOS_EVENTO.PESAGEM, e.linhas.map((l) => l.lote_id));
  const linhasPonte = [];
  const tocadas = new Set();
  for (const linha of e.linhas) {
    const p = posicoes.get(linha.lote_id);
    if (!p || p.empresa_id !== e.empresaId || p.area_id !== area.id) throw new AppError('POSICAO_REBANHO_NOT_FOUND', 'posição da pesagem não está nesta área', { details: { posicao_id: linha.lote_id } });
    if (linha.categoria && normal(linha.categoria) !== normal(p.categoria)) throw recusa('MANEJO_ESTADO_INVALIDO', 'categoria informada não confere com a da posição', { posicao_id: p.id, categoria_posicao: p.categoria ?? null });
    const s = await saldoNaData(tx, auth.clienteId, p.id, dia);
    if (s <= 0) throw recusa('MANEJO_ESTADO_INVALIDO', 'a posição não tinha cabeças na data da pesagem', { posicao_id: p.id, data: dia });
    await garantirPesoBase(tx, auth.clienteId, p);
    const anterior = await pesoNaData(tx, auth.clienteId, p.id, dia);
    await registrarPeso(tx, { clienteId: auth.clienteId, empresaId: e.empresaId, eventoId: evento.id, posicaoId: p.id, dia, peso: linha.peso_medio_kg, medido: true });
    tocadas.add(p.id);
    const ant = anterior ?? null;
    linhasPonte.push({
      lote_id: p.id, posicao_id: p.id, lote_entrada_id: null, lote_nome: p.nome, quantidade_cabecas: s,
      peso_anterior_kg: ant, peso_novo_kg: linha.peso_medio_kg, ganho_kg: ant === null ? null : Number((linha.peso_medio_kg - ant).toFixed(4)),
    });
  }
  ponto('apos_primeira_partida');
  const envolvidas = [...tocadas];
  const lista = envolvidas.map((id) => posicoes.get(id));
  return concluir(tx, contexto, { e, evento, partidas: [], envolvidas, antes: posicoes, areas, pedidos: new Map(), dia, dadosPonte: ponteDoRebanho(e, area, lista, 0, linhasPonte) });
};

/**
 * MUDANÇA DE CATEGORIA — a parte de `rebanhoNoLedger` com `e.tipo === 'Mudança de Categoria'`. Proporcional entre as
 * origens da fonte; destino = o grupo novo (categoria e categoria de manejo novas) com o MESMO identificador e as
 * MESMAS origens. A ponte guarda as partes (`de_posicao_id`, `para_posicao_id`, origens).
 * @param {Tx} tx @param {Contexto} contexto @param {any} e @param {DepsRebanho} deps @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const mudancaCategoriaPastoCategoria = async (tx, contexto, e, deps, ativacao) => {
  const { auth, dia, area, areas, posicoes, naData, evento } = await abrirFatoDoRebanho(tx, contexto, e, ativacao, TIPOS_EVENTO.MUDANCA_CATEGORIA, e.selecionados ?? []);
  if (e.selecionados) {
    const fora = e.selecionados.find((id) => {
      const p = posicoes.get(id);
      return !p || p.empresa_id !== e.empresaId || p.area_id !== area.id;
    });
    if (fora) throw new AppError('POSICAO_REBANHO_NOT_FOUND', 'posição selecionada não encontrada nesta área', { details: { posicao_id: fora } });
  }
  const filtro = e.selecionados ? new Set(e.selecionados) : null;
  const vivas = [...naData.values()].filter((p) => !filtro || filtro.has(p.id));
  const repartidor = criarRepartidor(await saldosPorOrigemNaData(tx, auth.clienteId, vivas.map((p) => p.id), dia, { antesDe: evento }));
  const livre = new Map(vivas.map((p) => [p.id, p.quantidade_cabecas]));
  /** @type {PartidaComOrigem[]} */
  const partidas = [];
  const pedidos = new Map();
  const linhasPonte = [];
  const tocadas = new Set();
  const pesosPorDestino = new Map();
  for (const linha of e.linhas) {
    const sexoNovo = deps.CATEGORIAS_OFICIAIS[linha.categoria_nova];
    const cm = await deps.resolverCategoriaManejo(tx, auth.clienteId, e.empresaId, linha.categoria_nova, linha.categoria_manejo_id_novo);
    // D-PROD-435: com a categoria do cadastro de onde sai, só os grupos dela.
    const fontes = vivas
      .filter((p) => normal(p.categoria) === normal(linha.categoria_atual))
      .filter((p) => !linha.categoria_manejo_id_atual || String(p.categoria_manejo_id ?? '') === linha.categoria_manejo_id_atual)
      .sort(ordemEstavel);
    const disponivel = fontes.reduce((t, p) => t + livre.get(p.id), 0);
    if (disponivel < linha.quantidade) throw recusa('MANEJO_SALDO_INSUFICIENTE', 'saldo insuficiente na categoria nesta área', { categoria: linha.categoria_atual, disponivel, pedido: linha.quantidade });
    // MAIKE-REBANHO-LOTES-01-R1: cliente antigo sem `lotes_selecionados` não pode operar parcialmente quando há >1 lote operacional com a mesma categoria no pasto.
    if (!e.selecionados && linha.quantidade < disponivel) {
      const lotesDistintos = new Set(fontes.map((p) => p.lote_operacional_id ?? ''));
      if (lotesDistintos.size > 1) {
        throw recusa('REBANHO_LOTE_SELECAO_OBRIGATORIA', 'há mais de um lote operacional com esta categoria neste pasto; atualize o aplicativo e selecione o lote desejado (nada foi gravado)', {
          categoria: linha.categoria_atual,
          lotes_operacionais: [...lotesDistintos].filter(Boolean),
        });
      }
    }
    let restante = linha.quantidade;
    const partes = [];
    for (const f of fontes) {
      if (restante <= 0) break;
      const q = Math.min(restante, livre.get(f.id));
      if (q <= 0) continue;
      if (f.sexo && sexoNovo && normal(f.sexo) !== normal(sexoNovo)) throw recusa('MANEJO_CATEGORIA_INCOMPATIVEL', 'a categoria nova não combina com o sexo da posição', { posicao_id: f.id, sexo: f.sexo, categoria_nova: linha.categoria_nova });
      // Destino: o grupo novo com o MESMO identificador (e sexo e identificador_desde) da fonte.
      const { posicao: d } = await posicaoDoGrupo(tx, auth.clienteId, e.empresaId, area.id,
        moldeDoGrupo(f, { categoria: linha.categoria_nova, categoria_manejo_id: cm?.id ?? null, categoria_manejo_nome: cm?.nome ?? null }),
        { areaNome: area.nome, dia, identificadorDesde: f.identificador_desde ?? null });
      posicoes.set(d.id, d);
      await garantirPesoBase(tx, auth.clienteId, d);
      await garantirPesoBase(tx, auth.clienteId, f);
      if (!pesosPorDestino.has(d.id)) pesosPorDestino.set(d.id, []);
      pesosPorDestino.get(d.id).push(linha.peso_medio_kg !== null && linha.peso_medio_kg !== undefined
        ? { q, posicao_id: null, peso_informado: linha.peso_medio_kg }
        : { q, posicao_id: f.id, peso_informado: null });
      const porOrigem = repartidor.tirar(f.id, q, { data: dia, area_id: area.id, area_nome: area.nome, nome: f.nome });
      for (const pt of porOrigem) partidas.push({ posicao_id: f.id, origem_id: pt.origem_id, delta: -pt.quantidade }, { posicao_id: d.id, origem_id: pt.origem_id, delta: pt.quantidade });
      pedidos.set(f.id, (pedidos.get(f.id) ?? 0) + q);
      livre.set(f.id, livre.get(f.id) - q);
      tocadas.add(f.id);
      tocadas.add(d.id);
      restante -= q;
      partes.push({ modo: q === f.quantidade_cabecas ? 'total' : 'parcial', quantidade: q, de_posicao_id: f.id, para_posicao_id: d.id, origens: porOrigem });
    }
    linhasPonte.push({ quantidade: linha.quantidade, categoria_atual: linha.categoria_atual, categoria_nova: linha.categoria_nova, categoria_manejo_nome: cm?.nome ?? null, partes });
  }
  await travarPosicoes(tx, auth.clienteId, [...tocadas]);
  if (pesosPorDestino.size) await registrarPesosDerivados(tx, { clienteId: auth.clienteId, empresaId: e.empresaId, evento, dia, destinos: pesosPorDestino });
  if (partidas.length) await inserirPartidasComOrigem(tx, { clienteId: auth.clienteId, empresaId: e.empresaId, eventoId: evento.id, dia, partidas });
  ponto('apos_primeira_partida');
  const envolvidas = [...tocadas];
  const lista = envolvidas.map((id) => posicoes.get(id));
  const total = e.linhas.reduce((t, l) => t + (l.quantidade ?? 0), 0);
  return concluir(tx, contexto, { e, evento, partidas, envolvidas, antes: posicoes, areas, pedidos, dia, dadosPonte: ponteDoRebanho(e, area, lista, total, linhasPonte) });
};

/**
 * Par de `rebanhoNoLedger`: só escolhe o caminho pelo tipo (a guarda e a leitura da entrada já foram feitas pelo
 * comando do rebanho).
 * @param {Tx} tx @param {Contexto} contexto @param {any} e @param {DepsRebanho} deps @param {Ativacao} ativacao
 */
export const rebanhoPastoCategoria = (tx, contexto, e, deps, ativacao) => {
  if (e.tipo === 'Nascimento') return nascimentoPastoCategoria(tx, contexto, e, deps, ativacao);
  if (e.tipo === 'Pesagem') return pesagemPastoCategoria(tx, contexto, e, deps, ativacao);
  return mudancaCategoriaPastoCategoria(tx, contexto, e, deps, ativacao);
};

// ─── Correção de entrada ───────────────────────────────────────────────────

const bloqueio = (motivo, detalhes = {}) => ({ elegivel: false, motivo, detalhes });

/**
 * Elegibilidade da CORREÇÃO DE ENTRADA — par de `avaliarNoLedger` (loteCorrecaoEntradaService). Elegível só se TODAS
 * as partidas da origem (`origem_id = lote.id`, ativas ou não) são do evento ENTRADA próprio e nada depois toca o
 * grupo; senão `{bloqueio}` com motivo `origem_com_movimento` (o comando responde LOTE_CORRECAO_ENTRADA_BLOQUEADA).
 * Entrada trazida do modelo antigo pela migração da etapa 3A: motivo `entrada_migrada` (a partida foi reapontada ou
 * dividida pela migração; corrigi-la reescreveria o histórico migrado). Só entradas lançadas no modelo novo se corrigem.
 * @param {Tx} tx
 * @param {string} clienteId
 * @param {any} lote
 * @param {Ativacao} ativacao
 * @returns {Promise<{bloqueio: {elegivel: boolean, motivo: string, detalhes: Record<string, unknown>}, fato?: undefined} | {fato: {posicao: any, evento: any, partida: any, pesos: any[]}, bloqueio?: undefined}>}
 */
export const avaliarCorrecaoEntradaPastoCategoria = async (tx, clienteId, lote, ativacao) => {
  void ativacao;
  const partidas = await tx.partidaRebanho.findMany({ where: { cliente_id: clienteId, origem_id: lote.id }, include: { evento: true } });
  if (!partidas.length) return { bloqueio: bloqueio('entrada_sem_posicao_no_ledger') };
  const eventos = new Map(partidas.map((p) => [p.evento.id, p.evento]));
  // Entrada que veio do modelo antigo pela migração da etapa 3A: o evento dela é do modelo antigo (sem `dados.modelo`;
  // a migração reapontou ou dividiu a partida e não reescreveu evento). A partida guarda o que a migração gravou, então
  // não se reescreve. Só entradas lançadas no modelo novo se corrigem. (Etapa 3B-2: o rastreio da migração saiu do
  // banco; o evento sem `dados.modelo` é a mesma prova.)
  const antigo = [...eventos.values()].find((ev) => !(ev.dados && typeof ev.dados === 'object' && 'modelo' in ev.dados));
  if (antigo) return { bloqueio: bloqueio('entrada_migrada', { evento_id: antigo.id }) };
  for (const ev of eventos.values()) {
    if (eventoDaAtivacao(ev)) return { bloqueio: bloqueio('entrada_por_ativacao_agregada', { evento_id: ev.id, tipo: ev.tipo }) };
  }
  const alheio = [...eventos.values()].find((ev) => !eventoDaEntradaDoLote(ev, lote.id));
  if (alheio) return { bloqueio: bloqueio('origem_com_movimento', { evento_id: alheio.id, tipo: alheio.tipo, situacao: alheio.situacao }) };
  const proprios = [...eventos.values()];
  if (proprios.length !== 1) return { bloqueio: bloqueio('entrada_ambigua_no_ledger', { eventos: proprios.length }) };
  const [evento] = proprios;
  if (evento.situacao !== 'ativo') return { bloqueio: bloqueio('entrada_cancelada', { evento_id: evento.id }) };
  const partidasDoEvento = await tx.partidaRebanho.count({ where: { cliente_id: clienteId, evento_id: evento.id } });
  if (partidasDoEvento !== 1 || partidas.length !== 1 || !partidas[0].ativa) return { bloqueio: bloqueio('entrada_ambigua_no_ledger', { partidas: partidasDoEvento }) };
  const [partida] = partidas;
  const posicao = await tx.posicaoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: partida.posicao_id } } });
  // Nada depois no grupo (o grupo é compartilhado com outras origens): qualquer registro posterior, mesmo cancelado.
  const depois = await fatoPosteriorNasPosicoes(tx, clienteId, [posicao.id], { id: evento.id, dia: diaDoBanco(evento.data_operacional), registrado_em: evento.registrado_em }, { somenteAtivos: false });
  if (depois) return { bloqueio: bloqueio('origem_com_movimento', { posicao_id: posicao.id, evento_id: depois.evento_id, tipo: depois.tipo, data: depois.data, situacao: depois.situacao }) };
  const tarefa = await tx.lancamentoTarefa.findFirst({ where: { cliente_id: clienteId, posicao_id: posicao.id, createdAt: { gt: evento.registrado_em } }, select: { id: true } });
  if (tarefa) return { bloqueio: bloqueio('lancamentos_tarefa', { posicao_id: posicao.id }) };
  const pesos = await tx.pesoRebanho.findMany({ where: { cliente_id: clienteId, evento_id: evento.id, posicao_id: posicao.id } });
  return { fato: { posicao, evento, partida, pesos } };
};

/**
 * CORREÇÃO DE ENTRADA — par de `corrigirEntradaNoLedger` (mesmos parâmetros). Reescreve o MESMO fato: se a
 * classificação ou a área mudam, a partida passa para o grupo certo (`posicaoDoGrupo`, o identificador do grupo fica)
 * com a mesma origem; delta, data e peso do evento (peso recalculado ponderado com o grupo de destino antes do fato);
 * nada no grupo de destino pode ficar DEPOIS do novo lugar do fato; reprojeta pelos dois grupos (o antigo e o novo).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {{ clienteId: string, empresaId: string, loteId: string, ativacao: Ativacao, fato: any,
 *   novo: { quantidade: number, peso: number|null, dia: string, categoria: string|null, categoriaManejoId: string|null, sexo: string|null, areaId: string },
 *   categoriaManejoNome: string|null, operationKey: string, motivo: string }} p
 * @returns {Promise<{ evento_id: string, posicao_id: string }>}
 */
export const corrigirEntradaPastoCategoria = async (tx, contexto, p) => {
  const { clienteId, empresaId, loteId, ativacao, fato, novo, categoriaManejoNome, operationKey, motivo } = p;
  const usuarioId = exigirAuthContext(contexto?.auth).usuarioId;
  await exigirDiaNoLedger(tx, clienteId, ativacao, novo.dia);
  const { posicao: previa, evento, partida, pesos } = fato;
  const areas = await travarAreas(tx, clienteId, empresaId, [previa.area_id, novo.areaId]);
  await travarCochosDasAreas(tx, clienteId, [previa.area_id, novo.areaId]); // D-PROD-440: área → cocho → posição
  const area = areas.get(novo.areaId);
  if (!area) throw new AppError('AREA_NOT_FOUND', 'área de entrada não encontrada nesta empresa');
  // O identificador do grupo fica (muda só pelo comando do identificador, etapa 4).
  const molde = moldeDoGrupo(previa, { categoria: novo.categoria, sexo: novo.sexo, categoria_manejo_id: novo.categoriaManejoId, categoria_manejo_nome: categoriaManejoNome });
  const { posicao: destinoPrevio } = await posicaoDoGrupo(tx, clienteId, empresaId, novo.areaId, molde, { areaNome: area.nome, dia: novo.dia });
  const travadas = await travarPosicoes(tx, clienteId, [previa.id, destinoPrevio.id]);
  const origem = travadas.get(previa.id);
  const destino = travadas.get(destinoPrevio.id);
  const depois = await fatoPosteriorNasPosicoes(tx, clienteId, [destino.id], { id: evento.id, dia: novo.dia, registrado_em: evento.registrado_em }, { somenteAtivos: false });
  if (depois) {
    throw new AppError('LOTE_CORRECAO_ENTRADA_BLOQUEADA', 'a entrada corrigida ficaria antes de um fato do grupo de destino', {
      details: { id: loteId, motivo: 'origem_com_movimento', posicao_id: destino.id, evento_id: depois.evento_id, tipo: depois.tipo, data: depois.data },
    });
  }
  const posicaoAntes = { posicao_id: origem.id, area_id: origem.area_id, categoria: origem.categoria, categoria_manejo_id: origem.categoria_manejo_id, sexo: origem.sexo, quantidade_cabecas: origem.quantidade_cabecas, peso_medio_kg: pesoNum(origem.peso_medio_kg) };
  const eventoAntes = { data_operacional: diaDoBanco(evento.data_operacional), dados: evento.dados };
  // Mesmo fato, mesmos ids: a partida muda de grupo (se preciso), delta e data; a origem fica.
  await tx.partidaRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: partida.id } }, data: { posicao_id: destino.id, delta: novo.quantidade, data_operacional: comoData(novo.dia) } });
  ponto('correcao_entrada:apos_partida');
  // Peso: a função única de peso derivado, no grupo de destino, no novo lugar do fato.
  const entradas = [{ q: novo.quantidade, posicao_id: null, peso_informado: novo.peso }];
  const peso = await pesoDerivado(tx, clienteId, evento, destino.id, novo.dia, entradas);
  const pesoAtivo = pesos.find((w) => w.ativa) ?? pesos[0] ?? null;
  if (pesoAtivo) {
    await tx.pesoRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: pesoAtivo.id } }, data: { posicao_id: destino.id, peso_medio_kg: peso, data_operacional: comoData(novo.dia), ativa: true, medido: novo.peso !== null } });
  } else {
    await tx.pesoRebanho.create({ data: { cliente_id: clienteId, empresa_id: empresaId, evento_id: evento.id, posicao_id: destino.id, data_operacional: comoData(novo.dia), peso_medio_kg: peso, medido: novo.peso !== null } });
  }
  const outros = pesos.filter((w) => w.id !== pesoAtivo?.id && w.ativa).map((w) => w.id);
  if (outros.length) await tx.pesoRebanho.updateMany({ where: { cliente_id: clienteId, id: { in: outros } }, data: { ativa: false } });
  const correcoes = (Array.isArray(evento.dados?.correcoes) ? evento.dados.correcoes : []).concat([{ operation_id: operationKey, usuario_id: usuarioId ?? null, motivo }]);
  await tx.eventoRebanho.update({
    where: { cliente_id_id: { cliente_id: clienteId, id: evento.id } },
    data: {
      data_operacional: comoData(novo.dia),
      dados: comModelo({
        ...evento.dados, quantidade: novo.quantidade, area_id: novo.areaId, correcoes,
        origens: [{ posicao_id: destino.id, origem_id: loteId, delta: novo.quantidade }],
        pesos_derivados: [{ destino_posicao_id: destino.id, entradas }],
      }),
    },
  });
  const grupos = [...new Set([origem.id, destino.id])];
  await validarEReprojetarPorOrigem(tx, clienteId, grupos, 'REBANHO_SALDO_HISTORICO_NEGATIVO', 'a correção deixaria saldo negativo', (n) => n);
  const diaMin = [eventoAntes.data_operacional, novo.dia].sort()[0];
  await verificarDependenciasTemporaisModeloNovo(tx, clienteId, grupos, diaMin, { exceto: evento.id });
  // D-PROD-440: a entrada mudou de dia/quantidade/pasto → as passagens dos cochos dos dois pastos (e a regra 7).
  await sincronizarCochosDasAreas(tx, contexto, {
    areaIds: [previa.area_id, novo.areaId], dias: [eventoAntes.data_operacional, novo.dia], origem: { tipo: 'evento_rebanho', id: evento.id },
  });
  ponto('correcao_entrada:apos_projecao');
  const final = await tx.posicaoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: destino.id } } });
  await registrarEvento(contexto, {
    acao: 'correcao_entrada',
    entidade: 'EventoRebanho',
    entidadeId: evento.id,
    dadosAnteriores: { ...eventoAntes, posicao: posicaoAntes },
    dadosNovos: {
      data_operacional: novo.dia,
      quantidade: novo.quantidade,
      area_id: novo.areaId,
      motivo,
      operation_id: operationKey,
      modelo: MODELO_PASTO_CATEGORIA,
      posicao: { posicao_id: final.id, area_id: final.area_id, categoria: final.categoria, categoria_manejo_id: final.categoria_manejo_id, sexo: final.sexo, quantidade_cabecas: final.quantidade_cabecas, peso_medio_kg: pesoNum(final.peso_medio_kg) },
    },
  }, tx);
  return { evento_id: evento.id, posicao_id: destino.id };
};

// ─── Cancelamento (e exclusão definitiva, que reverte por ele) ─────────────

/**
 * CANCELAMENTO — par de `cancelarMovimentoDoLedger` (mesmos parâmetros + a ativação). Pelo `evento_id`: as mesmas
 * guardas de hoje (recibo de origem, vínculos causais, nada depois — D-PROD-311), desativa partidas e pesos do
 * evento e valida POR ORIGEM (`validarEReprojetarPorOrigem`) + a guarda temporal do modelo novo. Evento antigo
 * (sem `dados.modelo`, anterior à ativação) segue as mesmas guardas sobre os grupos para onde as partidas foram.
 * A exclusão definitiva (`excluirMovimentoDoLedger`) reverte por aqui antes de apagar. A origem NASCIMENTO de um
 * nascimento cancelado fica em `Lote` (sem cabeças: as partidas dela ficam inativas).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {any} mov o MovimentacaoMapa travado
 * @param {string} motivo
 * @param {string} operationKey
 * @param {Ativacao} ativacao
 * @returns {Promise<{efeitos: Array<Record<string, unknown>>, cancelamento: Record<string, unknown>}>}
 */
export const cancelarMovimentoPastoCategoria = async (tx, contexto, mov, motivo, operationKey, ativacao) => {
  void ativacao;
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;
  const eventoId = mov.dados.efeito_servidor.evento_id;
  const evento = await tx.eventoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: String(eventoId) } } });
  if (!evento || evento.movimentacao_id !== mov.id || evento.empresa_id !== mov.empresa_id || !TIPOS_CANCELAVEIS.includes(evento.tipo)) {
    throw recusa('CANCELAMENTO_EFEITO_NAO_COMPROVADO', 'o evento do ledger não confere com este movimento');
  }
  await reciboDeOrigemDoFato(tx, clienteId, evento, mov.id);
  if (evento.situacao === 'cancelado') throw recusa('CANCELAMENTO_JA_REALIZADO', 'a movimentação já está cancelada');
  const vinculados = await vinculosCausaisDoMovimento(tx, clienteId, evento, mov.id);
  if (vinculados.length) {
    throw recusa('REBANHO_CANCELAMENTO_VINCULO_POSTERIOR', 'há lançamentos de outros módulos que dependem desta movimentação (citam a posição criada por ela ou o próprio movimento); trate-os antes (nada foi alterado)', { bloqueadores: vinculados });
  }
  const partidas = await tx.partidaRebanho.findMany({ where: { cliente_id: clienteId, evento_id: evento.id } });
  const pesos = await tx.pesoRebanho.findMany({ where: { cliente_id: clienteId, evento_id: evento.id }, select: { posicao_id: true } });
  const ids = [...new Set([...partidas.map((p) => p.posicao_id), ...pesos.map((p) => p.posicao_id)])];
  const previas = await tx.posicaoRebanho.findMany({ where: { cliente_id: clienteId, id: { in: ids } }, select: { area_id: true } });
  const areas = await travarAreas(tx, clienteId, evento.empresa_id, previas.map((p) => p.area_id));
  await travarCochosDasAreas(tx, clienteId, previas.map((p) => p.area_id)); // D-PROD-440: área → cocho → posição
  const antes = await travarPosicoes(tx, clienteId, ids);
  await tx.partidaRebanho.updateMany({ where: { cliente_id: clienteId, evento_id: evento.id }, data: { ativa: false } });
  await tx.pesoRebanho.updateMany({ where: { cliente_id: clienteId, evento_id: evento.id }, data: { ativa: false } });
  await validarEReprojetarPorOrigem(tx, clienteId, ids, 'CANCELAMENTO_SALDO_HISTORICO_NEGATIVO',
    'cancelar esta movimentação deixaria saldo negativo numa data (um fato posterior usa estas cabeças); cancele o posterior antes', (neg) => {
      const p = antes.get(neg.posicao_id);
      return { data: neg.dia, area_id: p?.area_id ?? null, area_nome: areas.get(p?.area_id)?.nome ?? null, posicao_id: neg.posicao_id, nome: p?.nome ?? null, saldo_resultante: neg.saldo };
    });
  await verificarDependenciasTemporaisModeloNovo(tx, clienteId, ids, diaDoBanco(evento.data_operacional), { exceto: evento.id });
  const posteriores = await registrosPosterioresDoMovimento(tx, clienteId, evento);
  if (posteriores.length) {
    const primeiro = posteriores[0];
    const posicao = primeiro.posicao_id
      ? await tx.posicaoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: String(primeiro.posicao_id) } }, select: { area_id: true } })
      : null;
    const area = posicao?.area_id
      ? await tx.areaPastagem.findFirst({ where: { cliente_id: clienteId, id: posicao.area_id }, select: { id: true, nome: true } })
      : null;
    throw recusa('REBANHO_EXCLUSAO_REGISTRO_POSTERIOR', 'há registro posterior na origem ou no destino desta movimentação (outra movimentação, pesagem, nutrição, sanidade ou tarefa); exclua primeiro o mais recente (nada foi alterado)', {
      bloqueadores: posteriores,
      tipo: primeiro.evento_tipo ?? primeiro.tipo,
      data: primeiro.data ?? null,
      area_id: area?.id ?? null,
      area_nome: area?.nome ?? null,
    });
  }
  const agora = new Date();
  await tx.eventoRebanho.update({
    where: { cliente_id_id: { cliente_id: clienteId, id: evento.id } },
    data: { situacao: 'cancelado', cancelado_em: agora, cancelado_por_usuario_id: auth.usuarioId, motivo_cancelamento: motivo },
  });
  // D-PROD-440: desfaz a mistura de fator do fato e refaz as passagens dos cochos (as que ele abriu saem; as que ele
  // fechou reabrem; ciclo fechado que contém o dia: regra 7).
  await desfazerPassagensDoMovimento(tx, contexto, evento.id);
  const depois = await auditarPosicoes(contexto, tx, clienteId, ids, antes);
  const efeitos = origensDasPartidas(partidas.map((p) => ({ posicao_id: p.posicao_id, origem_id: p.origem_id ?? '', delta: p.delta }))).map((p) => ({
    posicao_id: p.posicao_id, origem_id: p.origem_id || null, delta_desfeito: -p.delta, depois: depois.get(p.posicao_id)?.quantidade_cabecas ?? null,
  }));
  return { efeitos, cancelamento: { em: agora.toISOString(), por_usuario_id: auth.usuarioId, motivo, operation_id: operationKey, modo: 'ledger', modelo: MODELO_PASTO_CATEGORIA, evento_tipo: evento.tipo, efeitos } };
};

// ─── Editar informação ─────────────────────────────────────────────────────

/**
 * EDITAR INFORMAÇÃO — par de `editarInformacaoPosicao`, já dentro da transação dele (ativação lida, entrada
 * normalizada). Nome e cor do grupo mudam; mudar o identificador NORMALIZADO (sigla/nome) → 409
 * REBANHO_IDENTIFICADOR_POR_COMANDO (o comando do identificador é da etapa 4).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {string} posicaoId
 * @param {Record<string, string|null>} patch campos normalizados (`nome`, `identificador_nome`, `identificador_sigla`, `identificador_cor`)
 * @param {Ativacao} ativacao
 * @returns {Promise<{alterados: string[], posicao: Record<string, unknown>}>}
 */
export const editarInformacaoPastoCategoria = async (tx, contexto, posicaoId, patch, ativacao) => {
  const auth = exigirAuthContext(contexto?.auth);
  const travadas = await travarPosicoes(tx, auth.clienteId, [posicaoId]);
  const antes = travadas.get(posicaoId);
  if (!antes || antes.empresa_id !== ativacao.empresa_id) throw recusa('POSICAO_REBANHO_NOT_FOUND', 'posição do rebanho não encontrada nesta empresa');
  await exigirPosicoesDoModelo(tx, auth.clienteId, [antes]);
  if (antes.quantidade_cabecas <= 0) throw recusa('POSICAO_REBANHO_VAZIA', 'a posição não tem cabeças; edite o grupo que está na área', { posicao_id: posicaoId });
  const mudancas = Object.fromEntries(Object.entries(patch).filter(([campo, valor]) => (antes[campo] ?? null) !== valor));
  const identAntes = identificadorNormalizado(antes);
  const identDepois = identificadorNormalizado({ ...antes, ...mudancas });
  if (identAntes !== identDepois) {
    throw recusa('REBANHO_IDENTIFICADOR_POR_COMANDO', 'no rebanho por pasto × categoria o identificador do grupo muda pelo comando do identificador; nada foi gravado', {
      posicao_id: posicaoId, identificador_atual: identAntes, identificador_pedido: identDepois,
    });
  }
  const area = await tx.areaPastagem.findFirst({ where: { cliente_id: auth.clienteId, id: antes.area_id }, select: { id: true, nome: true } });
  const areas = new Map(area ? [[area.id, area]] : []);
  if (!Object.keys(mudancas).length) {
    const [publica] = await publicasDosGrupos(tx, auth.clienteId, [antes], areas);
    return { alterados: [], posicao: publica };
  }
  const depois = await tx.posicaoRebanho.update({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: posicaoId } }, data: mudancas });
  const [publicaAntes, publicaDepois] = await publicasDosGrupos(tx, auth.clienteId, [antes, depois], areas);
  await registrarEvento(contexto, {
    acao: 'update',
    entidade: 'PosicaoRebanho',
    entidadeId: posicaoId,
    dadosAnteriores: publicaAntes,
    dadosNovos: { ...publicaDepois, comando: 'editar_informacao_posicao' },
  }, tx);
  return { alterados: Object.keys(mudancas), posicao: publicaDepois };
};
