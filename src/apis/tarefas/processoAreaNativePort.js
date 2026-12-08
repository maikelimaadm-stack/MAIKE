/**
 * Porta nativa do Processo na área (ATIVIDADES-C — um Modelo de processo aplicado num pasto, com a data de início).
 *
 * Só com internet: sem `createOfflineEntityAdapter` e sem fila. A fazenda (`empresa_id`) vai na query da leitura;
 * nas escritas o servidor tira a fazenda da área, nunca do corpo.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { decimalDeEnvio } from './modeloProcessoNativePort.js';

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

/** @param {string} id @param {string} etapaId */
const daEtapa = (id, etapaId) => `${doId(id)}/etapas/${encodeURIComponent(etapaId)}`;
/** @param {string} id @param {string} apontamentoId */
const doApontamento = (id, apontamentoId) => `${doId(id)}/apontamentos/${encodeURIComponent(apontamentoId)}`;

/**
 * ATIVIDADES-D — corpo do POST do lançamento (o apontamento do dia de uma etapa). O app nunca manda a situação da
 * etapa: o servidor a calcula pelos lançamentos e pelo "Terminou a etapa?".
 * @param {Record<string, any>} dados
 */
export const corpoDoApontamento = (dados) => {
  /** @type {Record<string, unknown>} */
  const corpo = {
    data: typeof dados?.data === 'string' ? dados.data : null,
    quantidade: numeroOuUndefined(dados?.quantidade) ?? null,
    concluiu_etapa: dados?.concluiu_etapa === true,
    observacao: textoOuNulo(dados?.observacao),
  };
  const produtos = produtosDeEnvio(dados?.produtos);
  if (produtos.length) {
    corpo.produtos = produtos;
    corpo.operation_id = dados?.operation_id ?? null;
  }
  return corpo;
};

/**
 * ATIVIDADES-E1 — as linhas de produto gasto (cada uma é uma saída do estoque): produto, depósito, unidade e a
 * quantidade em TEXTO decimal com ponto (o servidor recusa número). Linha sem produto não vai.
 * @param {unknown} linhas
 */
export const produtosDeEnvio = (linhas) =>
  (Array.isArray(linhas) ? linhas : [])
    .filter((l) => l?.produto_id)
    .map((l) => ({
      produto_id: String(l.produto_id),
      local_estoque_id: String(l.local_estoque_id ?? ''),
      unidade: String(l.unidade ?? '').trim().toUpperCase(),
      quantidade: decimalDeEnvio(l.quantidade),
    }));

/**
 * ATIVIDADES-D — corpo do PATCH do lançamento: só os campos que vieram (data, quantidade, terminou e observação).
 * @param {Record<string, any>} dados
 */
export const corpoDaEdicaoDoApontamento = (dados) => {
  const tem = (/** @type {string} */ campo) => Object.prototype.hasOwnProperty.call(dados ?? {}, campo);
  /** @type {Record<string, unknown>} */
  const corpo = {};
  if (typeof dados?.data === 'string' && dados.data) corpo.data = dados.data;
  const quantidade = numeroOuUndefined(dados?.quantidade);
  if (quantidade !== undefined) corpo.quantidade = quantidade;
  if (tem('concluiu_etapa')) corpo.concluiu_etapa = dados.concluiu_etapa === true;
  if (tem('observacao')) corpo.observacao = textoOuNulo(dados.observacao);
  // ATIVIDADES-E1: com `produtos`, a lista inteira é trocada (estorno das linhas e saídas novas).
  if (tem('produtos')) {
    corpo.produtos = produtosDeEnvio(dados.produtos);
    corpo.operation_id = dados?.operation_id ?? null;
  }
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

  // ── ATIVIDADES-D: lançar a etapa. Toda escrita devolve o processo inteiro, atualizado (o mesmo item da lista). ──

  /** @param {string} id @param {string} etapaId @param {Record<string, any>} dados */
  lancarApontamento: (id, etapaId, dados) =>
    nativeRequest(
      `${daEtapa(id, etapaId)}/apontamentos`,
      { method: 'POST', body: corpoDoApontamento(dados), autenticado: true },
      ctx('lancarApontamentoProcessoArea')
    ),

  /** @param {string} id @param {string} apontamentoId @param {Record<string, any>} dados */
  editarApontamento: (id, apontamentoId, dados) =>
    nativeRequest(
      doApontamento(id, apontamentoId),
      { method: 'PATCH', body: corpoDaEdicaoDoApontamento(dados), autenticado: true },
      ctx('editarApontamentoProcessoArea')
    ),

  /** @param {string} id @param {string} apontamentoId */
  excluirApontamento: (id, apontamentoId) =>
    nativeRequest(
      doApontamento(id, apontamentoId),
      { method: 'DELETE', autenticado: true },
      ctx('excluirApontamentoProcessoArea')
    ),

  // ── ATIVIDADES-E1: as opções do formulário (produtos ativos da fazenda; depósitos ativos). ──

  /** @param {string} empresaId @param {string} [q] */
  opcoesProdutos: (empresaId, q) =>
    nativeRequest(
      `${CAMINHO}/opcoes/produtos?${new URLSearchParams({ empresa_id: String(empresaId), limit: '100', ...(q ? { q } : {}) }).toString()}`,
      { autenticado: true },
      ctx('opcoesProdutosProcessoArea')
    ),

  opcoesLocais: () => nativeRequest(`${CAMINHO}/opcoes/locais?limit=100`, { autenticado: true }, ctx('opcoesLocaisProcessoArea')),

  /** @param {string} id @param {string} etapaId @param {string} motivo */
  pularEtapa: (id, etapaId, motivo) =>
    nativeRequest(
      `${daEtapa(id, etapaId)}/pular`,
      { method: 'POST', body: { motivo: textoOuNulo(motivo) }, autenticado: true },
      ctx('pularEtapaProcessoArea')
    ),

  /** @param {string} id @param {string} etapaId */
  desfazerPulo: (id, etapaId) =>
    nativeRequest(
      `${daEtapa(id, etapaId)}/desfazer-pulo`,
      { method: 'POST', body: {}, autenticado: true },
      ctx('desfazerPuloEtapaProcessoArea')
    ),

  /** @param {string} id @param {string} etapaId */
  reabrirEtapa: (id, etapaId) =>
    nativeRequest(
      `${daEtapa(id, etapaId)}/reabrir`,
      { method: 'POST', body: {}, autenticado: true },
      ctx('reabrirEtapaProcessoArea')
    ),
});
