/**
 * D-PROD-703 — na edição de algumas entidades, a trilha guarda só o que mudou, em vez de dois retratos inteiros.
 *
 * Lista FECHADA (entidade nova grava inteiro). Só entram as que cumprem as duas condições:
 *  - ninguém lê o retrato inteiro delas de volta. `Lote`, `SuplementacaoEvento`, `SuplementacaoLote`, `EstoqueLoteNota` e
 *    `Produto` são PROIBIDAS: exclusão da entrada, cancelamento do cocho, retificação da compra e conferência do estoque
 *    refazem o passado a partir do retrato;
 *  - a criação e a exclusão continuam inteiras, então o estado em qualquer data se refaz a partir da criação.
 *
 * A linha de `update` guarda dos dois lados `id`, `empresa_id` e os campos que mudaram; em `dados_novos`, também
 * `campos_alterados` e o contexto que só o depois traz (`comando`, `suplementacao_evento_id`…). Edição que não mudou nada
 * não grava linha. Registro mais antigo que a trilha (sem nenhum retrato inteiro nela) grava a primeira edição inteira.
 */

import { getPrismaClient } from '../../database/prismaClient.js';

export const ENTIDADES_SO_O_QUE_MUDOU = Object.freeze([
  'AreaPastagem',
  'Bebedouro',
  'ConfiguracaoIcone',
  'LancamentoTarefa',
  'LinhaGeografica',
  'PontoReferencia',
  'PosicaoRebanho',
]);

/** Carimbo da gravação e o que se calcula do relógio: mudam sozinhos, não são edição. */
const NAO_CONTAM = new Set(['updated_date', 'updatedAt', 'atrasada']);
/** O nome de quem fez anda com o id: a exclusão de conta decide pelo id de quem é a cópia do nome (`conta/copiasDoNome.js`). */
const COMPANHEIROS = Object.freeze({ responsavel: 'responsavel_id' });

/** @param {unknown} v @returns {v is Record<string, any>} */
const ehObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);

/** JSON com as chaves em ordem (o jsonb do banco reordena); ausente e nulo são o mesmo. @param {any} v @returns {any} */
const canonico = (v) => {
  if (v === undefined) return null;
  if (typeof v !== 'object' || v === null || typeof v.toJSON === 'function') return v;
  if (Array.isArray(v)) return v.map(canonico);
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonico(v[k])]));
};
/** @param {any} a @param {any} b */
const iguais = (a, b) => a === b || (typeof a !== 'string' || typeof b !== 'string' ? JSON.stringify(canonico(a)) === JSON.stringify(canonico(b)) : false);

/** Os campos do retrato que mudaram. @param {Record<string, any>} antes @param {Record<string, any>} depois */
export const camposQueMudaram = (antes, depois) =>
  Object.keys(antes).filter((k) => !NAO_CONTAM.has(k) && !iguais(antes[k], depois[k])).sort();

/** @param {any} evento */
const seAplica = (evento) =>
  evento.acao === 'update' && ENTIDADES_SO_O_QUE_MUDOU.includes(evento.entidade) && Boolean(evento.entidadeId) && ehObjeto(evento.dadosAnteriores) && ehObjeto(evento.dadosNovos);

/** @param {any} evento @param {string[]} campos */
const reduzir = (evento, campos) => {
  const { dadosAnteriores: antes, dadosNovos: depois } = evento;
  const guardar = new Set(['id', 'empresa_id', ...campos, ...campos.map((c) => /** @type {Record<string, string>} */ (COMPANHEIROS)[c]).filter(Boolean)]);
  const lado = (/** @type {Record<string, any>} */ r) => Object.fromEntries(Object.entries(r).filter(([k]) => guardar.has(k)));
  const contexto = Object.fromEntries(Object.entries(depois).filter(([k]) => !Object.hasOwn(antes, k)));
  return { ...evento, dadosAnteriores: lado(antes), dadosNovos: { ...lado(depois), ...contexto, campos_alterados: campos } };
};

/**
 * Quais registros já têm um retrato inteiro na trilha: a criação, ou uma edição gravada inteira.
 * @param {any} db @param {string} clienteId @param {string} entidade @param {string[]} ids
 */
const comRetratoInteiro = async (db, clienteId, entidade, ids) => {
  const linhas = /** @type {Array<{ id: string }>} */ (
    await db.$queryRaw`SELECT DISTINCT "entidade_id" AS id FROM "AuditLog"
      WHERE "cliente_id" = ${clienteId} AND "entidade" = ${entidade} AND "entidade_id" = ANY(${ids}::text[])
        AND ("acao" = 'create' OR ("acao" = 'update' AND NOT jsonb_exists("dados_novos", 'campos_alterados')))`
  );
  return new Set(linhas.map((l) => l.id));
};

/**
 * Os eventos como devem ir para a trilha: as edições das entidades da lista reduzidas ao que mudou, as vazias fora, e
 * todo o resto como veio, na mesma ordem.
 * @template {{ acao: string, entidade: string, entidadeId?: string|null, dadosAnteriores?: unknown, dadosNovos?: unknown }} E
 * @param {string} clienteId @param {E[]} eventos @param {any} [tx]
 * @returns {Promise<E[]>}
 */
export const soOQueMudou = async (clienteId, eventos, tx) => {
  if (!eventos.some(seAplica)) return eventos;
  const mudancas = new Map();
  /** @type {Map<string, Set<string>>} */
  const ids = new Map();
  for (const e of eventos) {
    if (!seAplica(e)) continue;
    const campos = camposQueMudaram(/** @type {any} */ (e.dadosAnteriores), /** @type {any} */ (e.dadosNovos));
    mudancas.set(e, campos);
    if (campos.length) ids.set(e.entidade, (ids.get(e.entidade) ?? new Set()).add(String(e.entidadeId)));
  }
  /** @type {Map<string, Set<string>>} */
  const inteiros = new Map();
  for (const [entidade, lista] of ids) inteiros.set(entidade, await comRetratoInteiro(tx ?? getPrismaClient(), clienteId, entidade, [...lista]));
  /** @type {E[]} */
  const saida = [];
  for (const e of eventos) {
    const campos = mudancas.get(e);
    if (campos === undefined) {
      if (e.acao === 'create') inteiros.get(e.entidade)?.add(String(e.entidadeId)); // criado neste mesmo lote
      saida.push(e);
    } else if (campos.length) {
      const base = /** @type {Set<string>} */ (inteiros.get(e.entidade));
      saida.push(base.has(String(e.entidadeId)) ? reduzir(e, campos) : e);
      base.add(String(e.entidadeId));
    }
  }
  return saida;
};
