/**
 * Guarda de escrita: registro novo (ou alterado) que cita lote — MAIKE-LOTES-R1.
 *
 * Toma `FOR SHARE` nos lotes citados (em ordem de id) dentro da transação do
 * escritor. A exclusão do Cadastro trava o lote com `FOR UPDATE`; as duas
 * travas conflitam, então:
 *   - escritor primeiro → a exclusão espera, vê o vínculo novo e é recusada;
 *   - exclusão primeiro → o escritor espera, vê `excluido_em` e é recusado
 *     (409 LOTE_EXCLUIDO).
 * Lote inexistente segue o contrato anterior (não é validado aqui).
 */

import { AppError } from '../errors/AppError.js';
import { origensDasPosicoesNaData } from '../../modules/rebanhoLedger/rebanhoLedgerRetratos.js';

/** Campos de documento que citam lote por id. */
export const CAMPOS_DE_LOTE = Object.freeze(['lote_id', 'lote_destino_id']);

/** @param {Array<Record<string, unknown>|null|undefined>} documentos */
export const idsDeLoteCitados = (documentos) => {
  const ids = new Set();
  for (const doc of documentos) {
    if (!doc || typeof doc !== 'object') continue;
    for (const campo of CAMPOS_DE_LOTE) {
      const v = doc[campo];
      if (typeof v === 'string' && v.trim()) ids.add(v.trim());
    }
  }
  return [...ids].sort();
};

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string[]} ids
 */
export const exigirLotesNaoExcluidos = async (tx, clienteId, ids) => {
  const ordenados = [...new Set(ids.filter(Boolean))].sort();
  if (!ordenados.length) return;
  const linhas = /** @type {Array<{id: string, excluido_em: Date|null}>} */ (
    await tx.$queryRaw`SELECT id, excluido_em FROM "CADANIMAIS" WHERE cliente_id = ${clienteId} AND id = ANY(${ordenados}::text[]) ORDER BY id FOR SHARE`
  );
  const excluido = linhas.find((l) => l.excluido_em);
  if (excluido) {
    throw new AppError('LOTE_EXCLUIDO', 'o lote foi excluído do cadastro e não recebe novos registros', { details: { lote_id: excluido.id } });
  }
};

/**
 * Campos de data dos documentos que levam o retrato das origens (o primeiro que existir vale): sanidade
 * (`data_aplicacao`, `data_evento`), manejo técnico (`data_evento`), suplementação (`data_lancamento`).
 */
export const CAMPOS_DE_DATA_DO_RETRATO = Object.freeze(['data_aplicacao', 'data_evento', 'data_lancamento', 'data']);

/** Dia AAAA-MM-DD do documento (o primeiro campo de data válido), ou null. */
const diaDoDocumento = (doc) => {
  for (const campo of CAMPOS_DE_DATA_DO_RETRATO) {
    const v = doc[campo];
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  }
  return null;
};

/**
 * Atalho para documentos JSON (`dados` montado ou corpo de entrada).
 *
 * Etapa 5 (D-PROD-412): com `{ origens: true }` (sanidade, manejo técnico e suplementação), o documento que cita um
 * grupo (`posicao_id`) leva também `origens: [{origem_id, cabecas}]`, o retrato do saldo por entrada de animais daquele
 * grupo na data do documento (fim do dia; sem data, hoje). As origens do retrato também passam pela trava `FOR SHARE`
 * e pela recusa de entrada excluída ("origens não excluídas").
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {Array<Record<string, unknown>|null|undefined>} documentos
 * @param {{ origens?: boolean }} [opcoes]
 */
export const exigirLotesDosDocumentos = async (tx, clienteId, documentos, opcoes = {}) => {
  await resolverPosicoesNosDocumentos(tx, clienteId, documentos, opcoes);
  const origens = opcoes.origens
    ? documentos.flatMap((d) => (d && typeof d === 'object' && Array.isArray(d.origens) ? d.origens.map((o) => o?.origem_id).filter((v) => typeof v === 'string') : []))
    : [];
  return exigirLotesNaoExcluidos(tx, clienteId, [...idsDeLoteCitados(documentos), ...origens]);
};

/**
 * R2E-R1 (D-PROD-107): numa empresa no ledger o mapa entrega ids de POSIÇÃO.
 * Documento que cita uma posição em `lote_id`/`lote_destino_id` passa a
 * guardar as DUAS coisas, cada uma no seu campo: `posicao_id` (a posição
 * operacional) e `lote_id` = null (etapa 3B-2: a posição é o grupo pasto ×
 * categoria, sem entrada própria; a origem mora em cada partida). Nunca grava id
 * de posição como se fosse entrada. Escopo: só posições do mesmo tenant.
 *
 * Etapa 5 (D-PROD-412): com `{ origens: true }`, o documento com `posicao_id` de um grupo que existe recebe
 * `origens[]` (o retrato na data do documento), calculado AQUI — o que o app mandar em `origens` é trocado. Documento
 * antigo cujo `posicao_id` já não existe (as posições antigas saíram na etapa 3B-2) fica como está: é histórico.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {Array<Record<string, unknown>|null|undefined>} documentos
 * @param {{ origens?: boolean }} [opcoes]
 */
export const resolverPosicoesNosDocumentos = async (tx, clienteId, documentos, opcoes = {}) => {
  const pares = [['lote_id', 'posicao_id'], ['lote_destino_id', 'posicao_destino_id']];
  const campos = opcoes.origens ? [...pares.map(([c]) => c), 'posicao_id'] : pares.map(([c]) => c);
  const ids = /** @type {string[]} */ ([...new Set(documentos.flatMap((d) => (d && typeof d === 'object' ? campos.map((c) => d[c]).filter(/** @returns {v is string} */ (v) => typeof v === 'string' && v.trim() !== '').map((v) => v.trim()) : [])))]);
  if (!ids.length) return;
  const posicoes = await tx.posicaoRebanho.findMany({ where: { cliente_id: clienteId, id: { in: ids } }, select: { id: true } });
  if (!posicoes.length) return;
  const porId = new Map(posicoes.map((p) => [p.id, p]));
  for (const d of documentos) {
    if (!d || typeof d !== 'object') continue;
    for (const [campoLote, campoPosicao] of pares) {
      const p = typeof d[campoLote] === 'string' ? porId.get(d[campoLote].trim()) : null;
      if (!p) continue;
      d[campoPosicao] = p.id;
      d[campoLote] = null;
    }
  }
  if (!opcoes.origens) return;
  // Um retrato por data: os documentos do mesmo dia dividem a consulta.
  /** @type {Map<string, Array<Record<string, unknown>>>} */
  const porDia = new Map();
  for (const d of documentos) {
    if (!d || typeof d !== 'object' || typeof d.posicao_id !== 'string' || !porId.has(d.posicao_id)) continue;
    const chave = diaDoDocumento(d) ?? '';
    porDia.set(chave, [...(porDia.get(chave) ?? []), d]);
  }
  for (const [dia, docs] of porDia) {
    const retratos = await origensDasPosicoesNaData(tx, clienteId, docs.map((d) => /** @type {string} */ (d.posicao_id)), dia || null);
    for (const d of docs) d.origens = retratos.get(/** @type {string} */ (d.posicao_id)) ?? [];
  }
};
