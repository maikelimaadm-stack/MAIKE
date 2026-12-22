/**
 * Núcleo do ledger do rebanho por posição — R2E-P1/R1 (D-PROD-107).
 *
 * Primitivas compartilhadas pelo serviço (ativação, entrada, transferência,
 * cancelamento, leituras) e pelos manejos (morte/abate, nascimento, pesagem,
 * mudança de categoria, junção). Sem import de nenhum comando do mapa (evita
 * ciclo: os comandos legados delegam para cá).
 *
 * Regras:
 *  - quantidade: saldo de cada posição no FIM de cada dia ≥ 0 em toda a linha
 *    do tempo (eventos do mesmo dia valem juntos);
 *  - peso: série `PesoRebanho` por posição; o peso numa data é a última
 *    observação ATIVA até aquele dia (desconhecido = NULL, nunca zero);
 *    `PosicaoRebanho.peso_medio_kg` é a projeção da última observação;
 *  - identidade: o GRUPO do modelo pasto × categoria (área, categoria, sexo,
 *    categoria de manejo, identificador — `rebanhoLedgerGrupo.js`); a origem
 *    vive em cada partida (`PartidaRebanho.origem_id`). Nunca o nome. Desde a
 *    etapa 3B-1 (D-PROD-410) não existe outro modelo;
 *  - travas: área (ordem de id) → posição (ordem de id).
 */

import { Prisma } from '@prisma/client';

import { AppError } from '../../shared/errors/AppError.js';
import { exigirDiaNaoFuturo, hojeDaEmpresa } from './rebanhoLedgerTempo.js';
import { documentoComoPublico } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { registrarEvento, registrarEventosEmLote } from '../auditoria/auditService.js';

export const COMANDO_LEDGER = 'rebanho_ledger';
export const TIPOS_EVENTO = Object.freeze({
  ABERTURA: 'SALDO_ABERTURA',
  ENTRADA: 'ENTRADA',
  TRANSFERENCIA: 'TRANSFERENCIA',
  MORTE: 'MORTE',
  ABATE: 'ABATE',
  NASCIMENTO: 'NASCIMENTO',
  PESAGEM: 'PESAGEM',
  MUDANCA_CATEGORIA: 'MUDANCA_CATEGORIA',
  JUNCAO: 'JUNCAO',
});
/** Fatos que o cancelamento do mapa desfaz (entrada/abertura só pela exclusão do cadastro). */
export const TIPOS_CANCELAVEIS = Object.freeze([
  TIPOS_EVENTO.TRANSFERENCIA,
  TIPOS_EVENTO.MORTE,
  TIPOS_EVENTO.ABATE,
  TIPOS_EVENTO.NASCIMENTO,
  TIPOS_EVENTO.PESAGEM,
  TIPOS_EVENTO.MUDANCA_CATEGORIA,
  TIPOS_EVENTO.JUNCAO,
]);

export const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
export const normal = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
export const invalido = (mensagem, details = {}) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details });
export const recusa = (codigo, mensagem, details = {}) => new AppError(codigo, mensagem, { details });
export const diaDe = (valor) => String(valor).slice(0, 10);
export const comoData = (dia) => new Date(`${dia}T00:00:00.000Z`);
export const diaDoBanco = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
export const pesoNum = (v) => (v === null || v === undefined ? null : Number(v));
/**
 * D-PROD-438 (cocho, fatia 2): o fator de consumo do grupo na forma pública — número com 4 casas, ou null quando o
 * grupo ainda não aprendeu (nulo = 1,00). Só o servidor grava a coluna (no fechamento do ciclo do cocho).
 */
export const fatorConsumoNum = (v) => (v === null || v === undefined ? null : Number(Number(v).toFixed(4)));
export const peso4 = (v) => (v === null || v === undefined ? null : Number(Number(v).toFixed(4)));

/**
 * Mesma regra de `dataOperacionalValida` dos comandos do mapa (cópia local
 * para não criar ciclo de import com eles).
 */
export const dataOperacionalValida = (valor) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/.exec(valor || '');
  if (!m) return false;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia && !Number.isNaN(new Date(valor).getTime());
};

// ─── Ganchos de teste (só NODE_ENV=test): prova de rollback por passo ─────
const ganchos = { falharEm: null };
export const definirFalhaInjetadaLedger = (passo) => {
  if (process.env.NODE_ENV !== 'test') throw new Error('gancho de teste fora de NODE_ENV=test');
  ganchos.falharEm = passo;
};
export const ponto = (passo) => {
  if (ganchos.falharEm === passo) throw new Error(`falha injetada: ${passo}`);
};

// ─── Ativação ──────────────────────────────────────────────────────────────

/** O único modelo do rebanho desde a etapa 3B-1 (D-PROD-410): a posição é o grupo pasto × categoria. */
export const MODELO_PASTO_CATEGORIA = 'pasto_categoria';

/** Ativação da empresa (ou null = empresa sem ledger). Leitura crua: quem decide o modelo usa as funções abaixo. */
export const ativacaoDaEmpresa = (tx, clienteId, empresaId) =>
  tx.rebanhoLedgerAtivacao.findUnique({ where: { cliente_id_empresa_id: { cliente_id: clienteId, empresa_id: empresaId } } });

/**
 * Ativação para LEITURA (sem trava, sem escrita): null = sem ledger. Etapa 3B-2: o banco garante que toda ativação é
 * do modelo pasto × categoria (`modelo` NOT NULL DEFAULT 'pasto_categoria', com CHECK); o modelo por origem saiu do
 * código na etapa 3B-1 (D-PROD-410).
 */
export const ativacaoParaLeitura = (tx, clienteId, empresaId) => ativacaoDaEmpresa(tx, clienteId, empresaId);

/**
 * Ativação lida SOB a trava da empresa (`Empresa FOR SHARE`) — a leitura de um COMANDO. A ativação do ledger trava a
 * Empresa `FOR UPDATE`: com esta trava, o comando roda inteiro antes dela ou inteiro depois. A trava fica até o fim da
 * transação. Ordem de travas: Empresa → áreas → posições; por isso quem chama ainda não travou área, posição nem lote.
 * Empresa inexistente (ou de outro tenant): nenhuma linha travada e a ativação lida é null. Etapa 3B-1: a ativação
 * devolvida é sempre do modelo pasto × categoria (o banco garante desde a etapa 3B-2).
 */
export const ativacaoTravadaDaEmpresa = async (tx, clienteId, empresaId) => {
  await tx.$queryRaw`SELECT id FROM "Empresa" WHERE cliente_id = ${clienteId} AND id = ${empresaId} FOR SHARE`;
  return ativacaoDaEmpresa(tx, clienteId, empresaId);
};

/** Fato com data anterior ao corte só é recusado no modo de saldo de abertura (passado não reconstruído). */
const exigirDiaDepoisDoCorte = (ativacao, dia) => {
  if (ativacao.modo === 'entradas') return;
  if (dia < diaDoBanco(ativacao.data_corte)) {
    throw recusa('REBANHO_ANTES_DO_CORTE', 'a data é anterior ao início do ledger nesta empresa (o histórico anterior ao corte não foi reconstruído)', {
      data: dia,
      data_corte: diaDoBanco(ativacao.data_corte),
    });
  }
};

/**
 * Guarda temporal ÚNICA de todo fato novo do ledger (D-PROD-122): o dia está
 * dentro do ledger (não antes do corte) e não é posterior a hoje no fuso da
 * fazenda. Roda dentro da transação, depois da idempotência (replay não chega
 * aqui) e antes de qualquer escrita. Sem fuso → EMPRESA_FUSO_NAO_CONFIGURADO.
 * @returns {Promise<{hoje: string, fuso: string}>}
 */
export const exigirDiaNoLedger = async (tx, clienteId, ativacao, dia) => {
  exigirDiaDepoisDoCorte(ativacao, dia);
  const referencia = await hojeDaEmpresa(tx, clienteId, ativacao.empresa_id);
  exigirDiaNaoFuturo(referencia, dia);
  return referencia;
};

// ─── Identidade e posição ──────────────────────────────────────────────────

/**
 * Forma pública com os nomes de campo do Lote — hoje só para a AUDITORIA de posições (o antes/depois do `AuditLog`) e a
 * exclusão; a leitura do mapa usa `comoPosicaoPublicaGrupo` (`rebanhoLedgerGrupo.js`). Etapa 3B-2: a posição é sempre
 * o grupo (as antigas saíram do banco); a origem mora em cada partida, então `lote_entrada_id`, `origem`,
 * `numero_lote` vêm nulos e `linhagem` vazia, como na leitura do mapa.
 */
export const comoPosicaoPublica = (p, areaNome = null) => ({
  id: p.id,
  posicao_id: p.id,
  __posicao: true,
  empresa_id: p.empresa_id,
  lote_entrada_id: null,
  origem: null,
  linhagem: [],
  nome: p.nome,
  numero_lote: null,
  quantidade_cabecas: p.quantidade_cabecas,
  area_atual_id: p.area_id,
  area_atual_nome: areaNome ?? p.area?.nome ?? null,
  lote_operacional_id: p.lote_operacional_id ?? null,
  lote_operacional_nome: p.lote_operacional_id ? (p.loteOperacional?.nome ?? null) : null,
  categoria: p.categoria ?? null,
  categoria_manejo_id: p.categoria_manejo_id ?? null,
  categoria_manejo_nome: p.categoria_manejo_nome ?? null,
  sexo: p.sexo ?? null,
  peso_medio_kg: pesoNum(p.peso_medio_kg),
  status: p.quantidade_cabecas > 0 ? 'Ativo' : 'Inativo',
  identificador_nome: p.identificador_nome ?? null,
  identificador_sigla: p.identificador_sigla ?? null,
  identificador_cor: p.identificador_cor ?? null,
  fator_consumo: fatorConsumoNum(p.fator_consumo),
  fator_consumo_aprendido: p.fator_consumo !== null && p.fator_consumo !== undefined,
  sistema_produtivo: null,
  data_entrada: null,
  updated_date: p.updatedAt,
  created_date: p.createdAt,
});

/**
 * Trava as áreas do manejo até o fim da transação, em ordem de id: um manejo por vez em cada área.
 *
 * `FOR NO KEY UPDATE` (e não `FOR UPDATE`): os manejos continuam em fila entre si e com quem edita ou apaga a área, mas
 * a trava não conflita com a que o PostgreSQL pega sozinho ao gravar algo LIGADO à área (tarefa, apontamento,
 * processo, medição). Com `FOR UPDATE`, lançar uma tarefa no pasto esperava o manejo inteiro. O que o manejo protege
 * (o grupo da área, a posição) só é gravado por quem passa por esta trava.
 *
 * Quem grava algo ligado à área E faz manejo na mesma transação chama isto ANTES da primeira gravação (o cadastro da
 * entrada: `travarAreaDaEntradaNoLedger`). A gravação já não espera a área, e pedir a trava depois de pegar a
 * numeração da organização fecha um ciclo com outro manejo (40P01).
 */
export const travarAreas = async (tx, clienteId, empresaId, areaIds) => {
  const ids = [...new Set(areaIds.filter(Boolean))].sort();
  if (!ids.length) return new Map();
  await tx.$queryRaw`SELECT id FROM "AreaPastagem" WHERE cliente_id = ${clienteId} AND id = ANY(${ids}::text[]) ORDER BY id FOR NO KEY UPDATE`;
  const areas = await tx.areaPastagem.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, id: { in: ids } }, select: { id: true, nome: true, ativo: true } });
  return new Map(areas.map((a) => [a.id, a]));
};

export const travarPosicoes = async (tx, clienteId, ids) => {
  const ordenados = [...new Set(ids.filter(Boolean))].sort();
  if (!ordenados.length) return new Map();
  await tx.$queryRaw`SELECT id FROM "PosicaoRebanho" WHERE cliente_id = ${clienteId} AND id = ANY(${ordenados}::text[]) ORDER BY id FOR UPDATE`;
  const ps = await tx.posicaoRebanho.findMany({ where: { cliente_id: clienteId, id: { in: ordenados } } });
  return new Map(ps.map((p) => [p.id, p]));
};

/**
 * D-PROD-730 — as colunas de uma cópia da lixeira que a tabela ainda tem: a criada depois da exclusão fica com o padrão
 * dela, a que saiu do banco é ignorada. Os nomes vêm do catálogo do PostgreSQL.
 * @param {any} tx @param {string} tabela @param {Array<Record<string, unknown>>} linhas
 */
export const colunasDaCopia = async (tx, tabela, linhas) => {
  const chaves = [...new Set(linhas.flatMap((l) => Object.keys(l)))];
  const nomes = /** @type {Array<{nome: string}>} */ (await tx.$queryRaw`
    SELECT a.attname::text AS nome FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_class f ON f.oid = a.attrelid AND f.relname = ${tabela}
      JOIN pg_catalog.pg_namespace n ON n.oid = f.relnamespace AND n.nspname = current_schema()
     WHERE a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' AND a.attname::text = ANY(${chaves}::text[])`);
  return Prisma.join(nomes.map((c) => Prisma.raw(`"${c.nome}"`)));
};

// ─── Motor temporal (quantidade) ───────────────────────────────────────────

/** Primeiro fim de dia negativo de cada posição (só partidas ativas; sem teto). */
export const primeirosSaldosNegativos = async (tx, clienteId, posicaoIds) => {
  const ids = [...new Set(posicaoIds)];
  if (!ids.length) return [];
  return /** @type {Array<{posicao_id: string, dia: Date, saldo: number}>} */ (
    await tx.$queryRaw`
      WITH por_dia AS (
        SELECT posicao_id, data_operacional AS dia, SUM(delta)::int AS s
          FROM "PartidaRebanho"
         WHERE cliente_id = ${clienteId} AND posicao_id = ANY(${ids}::text[]) AND ativa
         GROUP BY posicao_id, data_operacional
      ), acumulado AS (
        SELECT posicao_id, dia, (SUM(s) OVER (PARTITION BY posicao_id ORDER BY dia))::int AS saldo FROM por_dia
      )
      SELECT DISTINCT ON (posicao_id) posicao_id, dia, saldo FROM acumulado WHERE saldo < 0 ORDER BY posicao_id, dia`
  );
};

/** Saldo de uma posição no fim de um dia (partidas ativas), opcionalmente sem um evento. */
export const saldoNaData = async (tx, clienteId, posicaoId, dia, semEventoId = null) => {
  const [l] = /** @type {Array<{s: number}>} */ (
    await tx.$queryRaw`
      SELECT COALESCE(SUM(delta), 0)::int AS s FROM "PartidaRebanho"
       WHERE cliente_id = ${clienteId} AND posicao_id = ${posicaoId} AND ativa AND data_operacional <= ${dia}::date
         AND (${semEventoId}::text IS NULL OR evento_id <> ${semEventoId})`
  );
  return l?.s ?? 0;
};

// ─── Série de peso ─────────────────────────────────────────────────────────

/**
 * Peso da posição no fim de um dia: última observação ATIVA até o dia
 * (desempate: a gravada por último). `undefined` = nenhuma observação.
 */
export const pesoNaData = async (tx, clienteId, posicaoId, dia) => {
  const [o] = /** @type {Array<{peso: unknown}>} */ (await tx.$queryRaw`
    SELECT w.peso_medio_kg AS peso
      FROM "PesoRebanho" w JOIN "EventoRebanho" ev ON ev.cliente_id = w.cliente_id AND ev.id = w.evento_id
     WHERE w.cliente_id = ${clienteId} AND w.posicao_id = ${posicaoId} AND w.ativa AND w.data_operacional <= ${comoData(dia)}::date
     ORDER BY w.data_operacional DESC, ev.registrado_em DESC, ev.id DESC, w."createdAt" DESC, w.id DESC
     LIMIT 1`);
  return o ? pesoNum(o.peso) : undefined;
};

/**
 * Posições anteriores ao R1 podem ter peso só na coluna (sem série): antes da
 * primeira observação nova, grava esse peso como observação-base no dia da
 * primeira partida, ligada ao evento dela. Assim cancelar a observação nova
 * devolve o peso anterior em vez de apagá-lo.
 */
export const garantirPesoBase = async (tx, clienteId, p) => {
  if (pesoNum(p.peso_medio_kg) === null) return;
  const existe = await tx.pesoRebanho.count({ where: { cliente_id: clienteId, posicao_id: p.id } });
  if (existe) return;
  const primeira = await tx.partidaRebanho.findFirst({ where: { cliente_id: clienteId, posicao_id: p.id }, orderBy: [{ data_operacional: 'asc' }, { createdAt: 'asc' }] });
  if (!primeira) return;
  await tx.pesoRebanho.create({
    data: { cliente_id: clienteId, empresa_id: p.empresa_id, evento_id: primeira.evento_id, posicao_id: p.id, data_operacional: primeira.data_operacional, peso_medio_kg: pesoNum(p.peso_medio_kg), medido: false },
  });
};

export const registrarPeso = (tx, { clienteId, empresaId, eventoId, posicaoId, dia, peso, medido = false }) =>
  tx.pesoRebanho.create({
    data: { cliente_id: clienteId, empresa_id: empresaId, evento_id: eventoId, posicao_id: posicaoId, data_operacional: comoData(dia), peso_medio_kg: peso4(peso), medido },
  });

// ─── Projeção ──────────────────────────────────────────────────────────────

/** Projeção = soma das partidas ativas + última observação de peso (idempotente; corrige qualquer desvio). */
export const reprojetar = async (tx, clienteId, posicaoIds) => {
  const ids = [...new Set(posicaoIds)].sort();
  if (!ids.length) return;
  await tx.$executeRaw`
    UPDATE "PosicaoRebanho" p
       SET quantidade_cabecas = COALESCE((SELECT SUM(x.delta) FROM "PartidaRebanho" x WHERE x.cliente_id = p.cliente_id AND x.posicao_id = p.id AND x.ativa), 0),
           peso_medio_kg = CASE
             WHEN EXISTS (SELECT 1 FROM "PesoRebanho" w WHERE w.cliente_id = p.cliente_id AND w.posicao_id = p.id)
             THEN (SELECT w.peso_medio_kg FROM "PesoRebanho" w JOIN "EventoRebanho" ev ON ev.cliente_id = w.cliente_id AND ev.id = w.evento_id
                    WHERE w.cliente_id = p.cliente_id AND w.posicao_id = p.id AND w.ativa
                    ORDER BY w.data_operacional DESC, ev.registrado_em DESC, ev.id DESC, w."createdAt" DESC, w.id DESC LIMIT 1)
             ELSE p.peso_medio_kg END,
           "updatedAt" = now()
     WHERE p.cliente_id = ${clienteId} AND p.id = ANY(${ids}::text[])`;
};

// ─── Evento, partidas, auditoria, ponte de histórico ───────────────────────

/**
 * PR174-R2: `registrado_em` é o relógio do BANCO no momento da criação
 * (clock_timestamp, depois das travas), não o início da transação. Fatos que
 * disputam as mesmas posições ficam em ordem de registro real — é o
 * desempate de "mesmo dia" do motor de peso causal.
 */
export const criarEvento = async (tx, { clienteId, empresaId, tipo, dia, usuarioId, operationKey, dados }) => {
  const [{ agora }] = /** @type {Array<{agora: Date}>} */ (await tx.$queryRaw`SELECT clock_timestamp() AS agora`);
  return tx.eventoRebanho.create({
    data: { cliente_id: clienteId, empresa_id: empresaId, tipo, data_operacional: comoData(dia), registrado_em: agora, registrado_por_usuario_id: usuarioId ?? null, operation_id: operationKey, dados },
  });
};

// ─── Peso causal (PR174-R2) ────────────────────────────────────────────────
//
// Ordem dos fatos: (data_operacional, registrado_em, id do evento). "Antes de
// F" = data anterior, ou mesma data e registrado antes de F. Um fato lançado
// depois no MESMO dia é posterior (desempate documentado na D-PROD-107).
//
// Peso derivado (transferência, junção, mudança de categoria, nascimento) é
// UMA função pura das entradas do fato: média ponderada do destino antes de F
// com cada entrada (peso da origem antes de F, ou peso informado). Peso
// desconhecido contamina (null, nunca zero). A mesma função grava e reconfere:
// toda mudança retroativa/cancelamento reconfere os fatos derivados
// posteriores que tocam as posições afetadas; se o peso deles mudaria,
// 409 REBANHO_PESO_DEPENDENCIA_CAUSAL (desfazer na ordem inversa).

/** No modelo pasto × categoria a ENTRADA também pondera o peso com o grupo que já estava lá (etapa 3A). */
const TIPOS_PESO_DERIVADO = Object.freeze(['TRANSFERENCIA', 'JUNCAO', 'MUDANCA_CATEGORIA', 'NASCIMENTO', 'ENTRADA']);

/**
 * Etapa 3A (D-PROD-400): todo evento gravado pelo modelo pasto × categoria leva `dados.modelo`. Os ids de posição
 * DENTRO do JSON (`dados.pesos_derivados`, `maes_posicao_ids`) de um evento ANTIGO (anterior à migração da fazenda)
 * apontam para posições antigas, cujas partidas foram para os grupos — por isso a guarda só reconfere os eventos do
 * modelo novo. Desde a etapa 3B-1 (D-PROD-410) não existe outro modelo: o filtro é fixo.
 */
const FILTRO_DO_MODELO = Prisma.sql`AND ev.dados ? 'modelo'`;

/** Peso ativo de uma posição imediatamente antes do fato `ref` (undefined = sem observação). */
export const pesoAntesDoEvento = async (tx, clienteId, posicaoId, dia, ref) => {
  const [l] = /** @type {Array<{peso: unknown}>} */ (await tx.$queryRaw`
    SELECT w.peso_medio_kg AS peso
      FROM "PesoRebanho" w JOIN "EventoRebanho" ev ON ev.cliente_id = w.cliente_id AND ev.id = w.evento_id
     WHERE w.cliente_id = ${clienteId} AND w.posicao_id = ${posicaoId} AND w.ativa AND w.evento_id <> ${ref.id}
       AND (w.data_operacional < ${comoData(dia)}::date
            OR (w.data_operacional = ${comoData(dia)}::date AND (ev.registrado_em, ev.id) < (SELECT r.registrado_em, r.id FROM "EventoRebanho" r WHERE r.cliente_id = ${clienteId} AND r.id = ${ref.id})))
     ORDER BY w.data_operacional DESC, ev.registrado_em DESC, ev.id DESC, w."createdAt" DESC, w.id DESC
     LIMIT 1`);
  return l ? pesoNum(l.peso) : undefined;
};

/** Saldo de uma posição imediatamente antes do fato `ref`. */
export const saldoAntesDoEvento = async (tx, clienteId, posicaoId, dia, ref) => {
  const [l] = /** @type {Array<{s: number}>} */ (await tx.$queryRaw`
    SELECT COALESCE(SUM(x.delta), 0)::int AS s
      FROM "PartidaRebanho" x JOIN "EventoRebanho" ev ON ev.cliente_id = x.cliente_id AND ev.id = x.evento_id
     WHERE x.cliente_id = ${clienteId} AND x.posicao_id = ${posicaoId} AND x.ativa AND x.evento_id <> ${ref.id}
       AND (x.data_operacional < ${comoData(dia)}::date
            OR (x.data_operacional = ${comoData(dia)}::date AND (ev.registrado_em, ev.id) < (SELECT r.registrado_em, r.id FROM "EventoRebanho" r WHERE r.cliente_id = ${clienteId} AND r.id = ${ref.id})))`);
  return l?.s ?? 0;
};

/** Média ponderada de [(cabeças, peso)]; qualquer peso desconhecido com cabeças → null. */
export const combinarPesos = (pares) => {
  const validos = pares.filter(([q]) => q > 0);
  if (!validos.length) return null;
  if (validos.some(([, w]) => w === null || w === undefined)) return null;
  const total = validos.reduce((t, [q]) => t + q, 0);
  return peso4(validos.reduce((t, [q, w]) => t + q * w, 0) / total);
};

/**
 * @typedef {{ q: number, posicao_id: string|null, peso_informado: number|null }} EntradaDePeso
 * @param {{id: string, registrado_em: Date}} ref fato que grava o peso
 * @param {EntradaDePeso[]} entradas
 */
export const pesoDerivado = async (tx, clienteId, ref, destinoId, dia, entradas) => {
  const s = await saldoAntesDoEvento(tx, clienteId, destinoId, dia, ref);
  const pares = [];
  if (s > 0) pares.push([s, (await pesoAntesDoEvento(tx, clienteId, destinoId, dia, ref)) ?? null]);
  for (const e of entradas) {
    const w = e.posicao_id ? (await pesoAntesDoEvento(tx, clienteId, e.posicao_id, dia, ref)) ?? null : e.peso_informado ?? null;
    pares.push([e.q, w]);
  }
  return combinarPesos(pares);
};

/**
 * Grava UMA observação por destino e guarda no evento o descritor
 * (`dados.pesos_derivados`) que permite reconferir o cálculo depois.
 * @param {any} tx
 * @param {{clienteId: string, empresaId: string, evento: any, dia: string, destinos: Map<string, EntradaDePeso[]>}} opcoes
 * @returns {Promise<Map<string, number|null>>}
 */
export const registrarPesosDerivados = async (tx, { clienteId, empresaId, evento, dia, destinos }) => {
  const resultado = new Map();
  const descritor = [];
  for (const [destinoId, entradas] of [...destinos.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const peso = await pesoDerivado(tx, clienteId, evento, destinoId, dia, entradas);
    const medido = entradas.every((e) => !e.posicao_id && e.peso_informado !== null && e.peso_informado !== undefined);
    await registrarPeso(tx, { clienteId, empresaId, eventoId: evento.id, posicaoId: destinoId, dia, peso, medido });
    resultado.set(destinoId, peso);
    descritor.push({ destino_posicao_id: destinoId, entradas: entradas.map((e) => ({ q: e.q, posicao_id: e.posicao_id ?? null, peso_informado: e.peso_informado ?? null })) });
  }
  const dados = evento.dados && typeof evento.dados === 'object' ? evento.dados : {};
  await tx.eventoRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: evento.id } }, data: { dados: { ...dados, pesos_derivados: descritor } } });
  evento.dados = { ...dados, pesos_derivados: descritor };
  return resultado;
};

/**
 * Reconfere os pesos derivados de fatos ATIVOS, de `diaMin` em diante, que
 * tocam `posicaoIds`. Divergência → 409 com o primeiro fato afetado (ordem
 * causal) e os dois pesos. A transação do chamador desfaz tudo.
 */
export const verificarCausalidadeDePeso = async (tx, clienteId, posicaoIds, diaMin, { exceto = null } = {}) => {
  const ids = [...new Set(posicaoIds)];
  if (!ids.length) return;
  const candidatos = /** @type {Array<{id: string, tipo: string, data_operacional: Date, registrado_em: Date, dados: any}>} */ (await tx.$queryRaw`
    SELECT ev.id, ev.tipo, ev.data_operacional, ev.registrado_em, ev.dados
      FROM "EventoRebanho" ev
     WHERE ev.cliente_id = ${clienteId} AND ev.situacao = 'ativo' AND ev.tipo = ANY(${TIPOS_PESO_DERIVADO}::text[])
       AND ev.data_operacional >= ${comoData(diaMin)}::date AND ev.id <> ${exceto ?? ''}
       AND ev.dados ? 'pesos_derivados'
       ${FILTRO_DO_MODELO}
       AND EXISTS (SELECT 1 FROM "PartidaRebanho" x WHERE x.cliente_id = ev.cliente_id AND x.evento_id = ev.id AND x.ativa AND x.posicao_id = ANY(${ids}::text[]))
     ORDER BY ev.data_operacional, ev.registrado_em, ev.id`);
  for (const ev of candidatos) {
    const dia = diaDoBanco(ev.data_operacional);
    for (const d of ev.dados.pesos_derivados ?? []) {
      const esperado = await pesoDerivado(tx, clienteId, ev, d.destino_posicao_id, dia, d.entradas ?? []);
      const obs = await tx.pesoRebanho.findFirst({ where: { cliente_id: clienteId, evento_id: ev.id, posicao_id: d.destino_posicao_id, ativa: true }, orderBy: { id: 'desc' } });
      const registrado = obs ? pesoNum(obs.peso_medio_kg) : null;
      if ((registrado ?? null) !== (esperado ?? null)) {
        throw recusa('REBANHO_PESO_DEPENDENCIA_CAUSAL', 'um fato posterior calculou o peso com o valor que esta mudança alteraria; desfaça os fatos dependentes na ordem inversa antes (nada foi gravado)', {
          evento_id: ev.id, tipo: ev.tipo, data: dia, posicao_id: d.destino_posicao_id, peso_registrado_kg: registrado, peso_recalculado_kg: esperado,
        });
      }
    }
  }
};

// Partidas: a ÚNICA escrita é `inserirPartidasComOrigem` (`rebanhoLedgerOrigem.js`), que exige `origem_id` em toda
// partida (etapa 3B-1, D-PROD-410; a 3B-2 torna a coluna NOT NULL).

export const auditarPosicoes = async (contexto, tx, clienteId, ids, antes) => {
  const depois = await tx.posicaoRebanho.findMany({ where: { cliente_id: clienteId, id: { in: [...new Set(ids)] } } });
  await registrarEventosEmLote(contexto, depois.map((p) => {
    const a = antes.get(p.id);
    return { acao: a ? 'update' : 'create', entidade: 'PosicaoRebanho', entidadeId: p.id, dadosAnteriores: a ? comoPosicaoPublica(a) : undefined, dadosNovos: comoPosicaoPublica(p) };
  }), tx);
  return new Map(depois.map((p) => [p.id, p]));
};

/**
 * Ponte com o histórico existente (`MovimentacaoMapa`): o fato aparece por
 * cadastro de origem, por posição e por área; `efeito_servidor` reservado
 * aponta para o evento (o cancelamento confere evento + operação).
 */
export const criarPonteMovimentacao = async (tx, contexto, { clienteId, empresaId, evento, operationKey, usuarioId, dados }) => {
  const mov = await tx.movimentacaoMapa.create({
    data: {
      cliente_id: clienteId,
      empresa_id: empresaId,
      dados: {
        ...dados,
        efeito_servidor: { comando: COMANDO_LEDGER, evento_id: evento.id, operation_id: operationKey, registrado_em: evento.registrado_em.toISOString(), registrado_por_usuario_id: usuarioId ?? null },
      },
    },
  });
  await tx.eventoRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: evento.id } }, data: { movimentacao_id: mov.id } });
  await registrarEvento(contexto, { acao: 'create', entidade: 'EventoRebanho', entidadeId: evento.id, dadosNovos: { tipo: evento.tipo, data_operacional: diaDoBanco(evento.data_operacional), movimentacao_id: mov.id } }, tx);
  await registrarEvento(contexto, { acao: 'create', entidade: 'MovimentacaoMapa', entidadeId: mov.id, dadosNovos: documentoComoPublico(mov) }, tx);
  return mov;
};

/** Detalhe padrão do 409 de saldo histórico: data, área, posição, disponível e pedido. */
export const detalheSaldo = (posicoes, areas, pedidos, dia) => (neg) => {
  const p = posicoes.get(neg.posicao_id);
  const pedido = pedidos.get(neg.posicao_id) ?? null;
  return {
    data: neg.dia,
    area_id: p?.area_id ?? null,
    area_nome: areas.get(p?.area_id)?.nome ?? null,
    posicao_id: neg.posicao_id,
    lote_entrada_id: null,
    nome: p?.nome ?? null,
    disponivel: pedido !== null && neg.dia >= dia ? neg.saldo + pedido : null,
    pedido,
    saldo_resultante: neg.saldo,
  };
};

// ─── Pré-condições de fatos SEM delta (PR174-R3) ───────────────────────────
//
// Pesagem e nascimento não movem cabeças, então a regra de saldo ≥ 0 não os
// protege. Cada um tem uma pré-condição estrutural, avaliada "no fato" (antes
// dele na ordem (data, registrado_em, id) — a mesma ordem do peso causal):
//  - PESAGEM: cada posição pesada (PesoRebanho do evento) tinha cabeças.
//  - NASCIMENTO: em cada linha, ALGUMA das posições maternas certificadas na
//    criação (`maes_posicao_ids` gravados pelo servidor) tinha cabeças.
// Vínculo por id estrutural, nunca por nome; evento cancelado não conta.

/**
 * O saldo da posição imediatamente antes do fato `f` (`id`, `data_operacional`, `registrado_em`), como subconsulta: a
 * mesma conta de `saldoAntesDoEvento`, dentro da consulta que traz os fatos.
 * @param {string} clienteId @param {Prisma.Sql} posicao
 */
const saldoNoFato = (clienteId, posicao) => Prisma.sql`
  SELECT COALESCE(SUM(x.delta), 0)::int AS saldo
    FROM "PartidaRebanho" x JOIN "EventoRebanho" anterior ON anterior.cliente_id = x.cliente_id AND anterior.id = x.evento_id
   WHERE x.cliente_id = ${clienteId} AND x.posicao_id = ${posicao} AND x.ativa AND x.evento_id <> f.id
     AND (x.data_operacional < f.data_operacional
          OR (x.data_operacional = f.data_operacional AND (anterior.registrado_em, anterior.id) < (f.registrado_em, f.id)))`;

/**
 * Lista violações (sem alterar nada). Filtro por `posicaoIds` (guarda dos
 * comandos) ou por `empresaId` (verificação).
 * @param {any} tx
 * @param {string} clienteId
 * Olha só os eventos do modelo pasto × categoria (`dados.modelo`), cujas matrizes são sempre grupos.
 * @param {{posicaoIds?: string[]|null, empresaId?: string|null, diaMin?: string|null, exceto?: string|null, limite?: number}} [filtro]
 */
export const violacoesDePrecondicao = async (tx, clienteId, { posicaoIds = null, empresaId = null, diaMin = null, exceto = null, limite = 50 } = {}) => {
  const ids = posicaoIds ? [...new Set(posicaoIds)] : null;
  if (ids && !ids.length) return [];
  const desde = comoData(diaMin ?? '0001-01-01');
  // Cada tipo numa consulta só: antes era uma ida ao banco por pesagem e por matriz de cada nascimento.
  const pesagens = /** @type {Array<{id: string, data_operacional: Date, posicao_id: string, area_id: string, saldo: number}>} */ (await tx.$queryRaw`
    WITH f AS (
      SELECT DISTINCT ev.id, ev.data_operacional, ev.registrado_em, w.posicao_id, p.area_id
        FROM "EventoRebanho" ev
        JOIN "PesoRebanho" w ON w.cliente_id = ev.cliente_id AND w.evento_id = ev.id AND w.ativa
        JOIN "PosicaoRebanho" p ON p.cliente_id = w.cliente_id AND p.id = w.posicao_id
       WHERE ev.cliente_id = ${clienteId} AND ev.tipo = 'PESAGEM' AND ev.situacao = 'ativo' AND ev.id <> ${exceto ?? ''}
         ${FILTRO_DO_MODELO}
         AND ev.data_operacional >= ${desde}::date
         AND (${empresaId}::text IS NULL OR ev.empresa_id = ${empresaId})
         AND (${ids}::text[] IS NULL OR w.posicao_id = ANY(${ids}::text[]))
    )
    SELECT f.id, f.data_operacional, f.posicao_id, f.area_id, s.saldo
      FROM f CROSS JOIN LATERAL (${saldoNoFato(clienteId, Prisma.sql`f.posicao_id`)}) s
     WHERE s.saldo <= 0
     ORDER BY f.data_operacional, f.registrado_em, f.id, f.posicao_id
     LIMIT ${limite}`);
  const violacoes = /** @type {any[]} */ (pesagens.map((v) => ({
    evento_id: v.id, tipo: 'PESAGEM', data: diaDoBanco(v.data_operacional), posicao_id: v.posicao_id, area_id: v.area_id, saldo_no_fato: v.saldo,
  })));
  if (violacoes.length >= limite) return violacoes;
  // A linha viola quando NENHUMA das matrizes dela (ids distintos, na ordem gravada) tinha cabeças.
  const nascimentos = /** @type {Array<{id: string, data_operacional: Date, maes: string[], categoria_mae: any, area_id: string|null}>} */ (await tx.$queryRaw`
    WITH f AS (
      SELECT ev.id, ev.data_operacional, ev.registrado_em, l.ordem, l.linha->'categoria_mae' AS categoria_mae,
             ARRAY(SELECT m.v #>> '{}' FROM jsonb_array_elements(CASE jsonb_typeof(l.linha->'maes_posicao_ids') WHEN 'array' THEN l.linha->'maes_posicao_ids' ELSE '[]'::jsonb END) WITH ORDINALITY m(v, n)
                    WHERE jsonb_typeof(m.v) = 'string' GROUP BY m.v ORDER BY min(m.n)) AS maes
        FROM "EventoRebanho" ev
        JOIN "MovimentacaoMapa" mm ON mm.cliente_id = ev.cliente_id AND mm.id = ev.movimentacao_id
        CROSS JOIN LATERAL jsonb_array_elements(CASE jsonb_typeof(mm.dados->'linhas') WHEN 'array' THEN mm.dados->'linhas' ELSE '[]'::jsonb END) WITH ORDINALITY l(linha, ordem)
       WHERE ev.cliente_id = ${clienteId} AND ev.tipo = 'NASCIMENTO' AND ev.situacao = 'ativo' AND ev.id <> ${exceto ?? ''}
         ${FILTRO_DO_MODELO}
         AND ev.data_operacional >= ${desde}::date
         AND (${empresaId}::text IS NULL OR ev.empresa_id = ${empresaId})
    )
    SELECT f.id, f.data_operacional, f.maes, f.categoria_mae, p.area_id
      FROM f LEFT JOIN "PosicaoRebanho" p ON p.cliente_id = ${clienteId} AND p.id = f.maes[1]
     WHERE cardinality(f.maes) > 0
       AND (${ids}::text[] IS NULL OR f.maes && ${ids}::text[])
       AND NOT EXISTS (SELECT 1 FROM unnest(f.maes) AS mae(id) CROSS JOIN LATERAL (${saldoNoFato(clienteId, Prisma.sql`mae.id`)}) s WHERE s.saldo > 0)
     ORDER BY f.data_operacional, f.registrado_em, f.id, f.ordem
     LIMIT ${limite - violacoes.length}`);
  for (const v of nascimentos) {
    violacoes.push({ evento_id: v.id, tipo: 'NASCIMENTO', data: diaDoBanco(v.data_operacional), posicao_ids: v.maes, area_id: v.area_id ?? null, categoria_mae: v.categoria_mae ?? null, saldo_no_fato: 0 });
  }
  return violacoes;
};

/**
 * Guarda temporal ÚNICA dos comandos (PR174-R2 + R3), na mesma transação e
 * depois das travas: peso causal dos fatos derivados + pré-condições dos fatos
 * sem delta. Primeira violação → 409 estável (a transação desfaz tudo).
 * Só sobre os eventos do modelo pasto × categoria (o único desde a etapa 3B-1).
 */
export const verificarDependenciasTemporais = async (tx, clienteId, posicaoIds, diaMin, { exceto = null } = {}) => {
  await verificarCausalidadeDePeso(tx, clienteId, posicaoIds, diaMin, { exceto });
  const [v] = await violacoesDePrecondicao(tx, clienteId, { posicaoIds, diaMin, exceto, limite: 1 });
  if (v) {
    throw recusa('REBANHO_DEPENDENCIA_FATO_SEM_SALDO', v.tipo === 'PESAGEM'
      ? 'uma pesagem posterior ficaria numa posição sem cabeças na data dela; cancele-a antes (nada foi gravado)'
      : 'um nascimento posterior ficaria sem as matrizes certificadas na data dele; cancele-o antes (nada foi gravado)', v);
  }
};
