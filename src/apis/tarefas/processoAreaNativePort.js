/**
 * Porta nativa do Processo na área (ATIVIDADES-C — um Modelo de processo aplicado num pasto, com a data de início).
 *
 * Só com internet: sem `createOfflineEntityAdapter` e sem fila. A fazenda (`empresa_id`) vai na query da leitura;
 * nas escritas o servidor tira a fazenda da área, nunca do corpo.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';

const RESOURCE = 'ProcessoArea';
const CAMINHO = '/processos-area';

const ctx = (operation) => ({ operation, resource: RESOURCE });

/** @param {string} id */
const doId = (id) => `${CAMINHO}/${encodeURIComponent(id)}`;

/** @param {unknown} valor */
const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return null;
  const limpo = valor.trim();
  return limpo ? limpo : null;
};

/** @param {unknown} valor */
const numeroOuUndefined = (valor) => {
  if (valor === null || valor === undefined || valor === '') return undefined;
  const n = Number(valor);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Corpo do POST: só o que o servidor aceita (`additionalProperties: false`). A área trabalhada só vai com UMA área.
 * @param {Record<string, any>} dados
 */
export const corpoDeCriacao = (dados) => {
  const areaIds = Array.isArray(dados?.area_ids) ? dados.area_ids.map(String) : [];
  /** @type {Record<string, unknown>} */
  const corpo = {
    modelo_processo_id: dados?.modelo_processo_id ?? null,
    area_ids: areaIds,
    data_inicio: dados?.data_inicio ?? null,
  };
  const areaTrabalhada = numeroOuUndefined(dados?.area_trabalhada_ha);
  if (areaIds.length === 1 && areaTrabalhada !== undefined) corpo.area_trabalhada_ha = areaTrabalhada;
  const observacao = textoOuNulo(dados?.observacao);
  if (observacao) corpo.observacao = observacao;
  return corpo;
};

/**
 * Corpo do PATCH: só a data de início, a área trabalhada e a observação (o resto do processo não muda).
 * @param {Record<string, any>} dados
 */
export const corpoDeEdicao = (dados) => {
  /** @type {Record<string, unknown>} */
  const corpo = {};
  if (typeof dados?.data_inicio === 'string' && dados.data_inicio) corpo.data_inicio = dados.data_inicio;
  const areaTrabalhada = numeroOuUndefined(dados?.area_trabalhada_ha);
  if (areaTrabalhada !== undefined) corpo.area_trabalhada_ha = areaTrabalhada;
  if (Object.prototype.hasOwnProperty.call(dados ?? {}, 'observacao')) corpo.observacao = textoOuNulo(dados.observacao);
  return corpo;
};

export const processoAreaPort = Object.freeze({
  /** @param {string} empresaId */
  list: (empresaId) =>
    nativeRequest(
      `${CAMINHO}?${new URLSearchParams({ empresa_id: String(empresaId) }).toString()}`,
      { autenticado: true },
      ctx('listProcessosArea')
    ),

  /** @param {Record<string, any>} dados */
  create: (dados) =>
    nativeRequest(CAMINHO, { method: 'POST', body: corpoDeCriacao(dados), autenticado: true }, ctx('createProcessosArea')),

  /** @param {string} id @param {Record<string, any>} dados */
  update: (id, dados) =>
    nativeRequest(doId(id), { method: 'PATCH', body: corpoDeEdicao(dados), autenticado: true }, ctx('updateProcessoArea')),

  /** @param {string} id @param {string} motivo */
  cancelar: (id, motivo) =>
    nativeRequest(
      `${doId(id)}/cancelar`,
      { method: 'POST', body: { motivo: textoOuNulo(motivo) }, autenticado: true },
      ctx('cancelarProcessoArea')
    ),

  /** @param {string} id */
  delete: (id) => nativeRequest(doId(id), { method: 'DELETE', autenticado: true }, ctx('deleteProcessoArea')),
});
