/**
 * Porta nativa de MovimentacaoMapa (P5.5).
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';
import { ApiError, API_ERROR_CODES } from '../_core/ApiError.js';
import {
  createOfflineEntityAdapter,
  offlineStorageDisponivel,
  removerRegistroDosCachesOffline,
  pendenciasOfflineDoRegistro,
  getOfflineSyncEventName,
} from '@/lib/offline/offlineEntityRuntime';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';

const RESOURCE = 'MovimentacaoMapa';
const CAMINHO = '/movimentacoes-mapa';
export const ENTIDADE_OFFLINE = 'MovimentacaoMapa';

const ctx = (operation) => ({ operation, resource: RESOURCE });

const operacoesNativas = Object.freeze({
  list: (ordenacao, limite) => {
    void ordenacao;
    const qs = limite ? `?limit=${encodeURIComponent(String(limite))}` : '';
    return nativeRequest(`${CAMINHO}${qs}`, { autenticado: true }, ctx('listMovimentacaoMapa'));
  },

  filter: async (criterio, ordenacao, limite) => {
    void ordenacao;
    const lista = await operacoesNativas.list(undefined, limite);
    const arr = Array.isArray(lista) ? lista : [];
    return arr.filter((item) =>
      Object.entries(criterio || {}).every(([campo, valor]) => item?.[campo] === valor)
    );
  },

  create: (dados) =>
    nativeRequest(CAMINHO, { method: 'POST', body: dados, autenticado: true }, ctx('createMovimentacaoMapa')),

  update: (id, dados) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: dados, autenticado: true },
      ctx('updateMovimentacaoMapa')
    ),

  delete: (id) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'DELETE', autenticado: true },
      ctx('deleteMovimentacaoMapa')
    ),

});

/**
 * Histórico paginado (só leitura, D-PROD-94) — `GET /movimentacoes-mapa/historico`.
 * Resposta `{ items, next_cursor, has_more, total, limit }`. Fica FORA do
 * adaptador offline de propósito: é consulta online; o modo offline do
 * histórico lê o cache do mapa e diz que é cache.
 *
 * @param {{ empresaId: string, areaId?: string|null, loteIds?: string[], loteNomes?: string[],
 *   cursor?: string|null, limit?: number }} filtros
 */
export const listarHistoricoMovimentacoesMapaPagina = (filtros) => {
  const params = new URLSearchParams();
  params.set('empresa_id', filtros.empresaId);
  if (filtros.areaId) params.set('area_id', filtros.areaId);
  for (const id of filtros.loteIds ?? []) if (id) params.append('lote_ids', id);
  for (const nome of filtros.loteNomes ?? []) if (nome) params.append('lote_nomes', nome);
  if (Number.isInteger(filtros.limit) && filtros.limit > 0) params.set('limit', String(filtros.limit));
  if (typeof filtros.cursor === 'string' && filtros.cursor) params.set('cursor', filtros.cursor);
  return nativeRequest(`${CAMINHO}/historico?${params}`, { autenticado: true }, ctx('listarHistoricoMovimentacaoMapa'));
};

/**
 * Cancelamento e elegibilidade (R2A, D-PROD-99) — só online, fora da fila
 * offline: um cancelamento nunca é enfileirado para replay.
 */
export const cancelarMovimentacaoMapaNativa = (id, corpo) =>
  nativeRequest(
    `${CAMINHO}/${encodeURIComponent(id)}/cancelamento`,
    { method: 'POST', body: corpo, autenticado: true },
    ctx('cancelarMovimentacaoMapa')
  );

/** Comando atômico do rebanho (R2B-P1, D-PROD-101): Nascimento, Pesagem, Mudança de Categoria. Só online. */
export const executarManejoRebanhoNativo = (corpo) =>
  nativeRequest(`${CAMINHO}/comandos/manejo-rebanho`, { method: 'POST', body: corpo, autenticado: true }, ctx('executarManejoRebanho'));

/** Comando atômico de baixa multi-lote — Morte/Abate (R2D-P1, D-PROD-105). Só online. */
export const executarBaixaRebanhoNativo = (corpo) =>
  nativeRequest(`${CAMINHO}/comandos/baixa-rebanho`, { method: 'POST', body: corpo, autenticado: true }, ctx('executarBaixaRebanho'));

/** R2E-P1 (D-PROD-107): posições do ledger da empresa (`{ativo, data_corte, itens}`). */
export const listarPosicoesRebanhoNativo = (empresaId) =>
  nativeRequest(`/rebanho/posicoes?empresa_id=${encodeURIComponent(empresaId)}`, { autenticado: true }, ctx('listarPosicoesRebanho'));

/** MAIKE-REBANHO-LOTES-01-R1: lotes operacionais da fazenda (`GET /rebanho/lotes-operacionais`), com suporte a pull incremental (`updated_after`). */
export const listarLotesOperacionaisNativo = (empresaId, opcoes = {}) => {
  const params = new URLSearchParams({ empresa_id: String(empresaId) });
  if (typeof opcoes?.updatedAfter === 'string' && opcoes.updatedAfter.trim()) {
    params.set('updated_after', opcoes.updatedAfter.trim());
  }
  return nativeRequest(`/rebanho/lotes-operacionais?${params}`, { autenticado: true }, ctx('listarLotesOperacionais'));
};

/**
 * D-PROD-508: renomeação integral ou reatribuição de lote operacional (`POST /rebanho/comandos/lote-operacional`).
 * Explicitamente ONLINE: recusa de imediato sem conexão, sem escrita local falsa.
 */
export const executarLoteOperacionalNativo = (corpo) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return Promise.reject(new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, {
      ...ctx('executarLoteOperacional'),
      details: { offline: true },
    }));
  }
  return nativeRequest('/rebanho/comandos/lote-operacional', { method: 'POST', body: corpo, autenticado: true }, ctx('executarLoteOperacional'));
};

/** D-PROD-504: total de cabeças da fazenda numa data (`GET /rebanho/saldos`) — a linha dos 30 dias da tela Início. */
export const consultarSaldosRebanhoNativo = (empresaId, data) =>
  nativeRequest(
    `/rebanho/saldos?empresa_id=${encodeURIComponent(empresaId)}&data=${encodeURIComponent(data)}`,
    { autenticado: true },
    ctx('consultarSaldosRebanho'),
  );

/** D-PROD-701: o mesmo total em várias datas (1 a 31, sem repetir), numa ida só: `{ totais: [{ data, total }] }` na ordem pedida. */
export const consultarSaldosRebanhoPorDatasNativo = (empresaId, datas) =>
  nativeRequest(
    `/rebanho/saldos?empresa_id=${encodeURIComponent(empresaId)}&datas=${encodeURIComponent(datas.join(','))}`,
    { autenticado: true },
    ctx('consultarSaldosRebanhoPorDatas'),
  );

/**
 * Etapa 5 (D-PROD-412): cabeças × dias de cada grupo do pasto no período [de, ate) — o fechamento do consumo do cocho.
 * @param {{ empresaId: string, de: string, ate: string, posicaoIds: string[] }} p
 */
export const consultarCabecasNoPeriodoNativo = ({ empresaId, de, ate, posicaoIds }) =>
  nativeRequest(
    `/rebanho/periodo?empresa_id=${encodeURIComponent(empresaId)}&de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}&posicao_ids=${encodeURIComponent(posicaoIds.join(','))}`,
    { autenticado: true },
    ctx('consultarCabecasNoPeriodo')
  );

/** R2E-P1: transferência retroativa no ledger (uma confirmação = um POST). Só online. */
/** D-PROD-139: Editar Informação da posição (nome e identificação). Só online; nunca vai para a fila. */
export const editarInformacaoPosicaoNativo = (posicaoId, corpo) =>
  nativeRequest(`/rebanho/posicoes/${encodeURIComponent(posicaoId)}/informacoes`, { method: 'PATCH', body: corpo, autenticado: true }, ctx('editarInformacaoPosicao'));

/** Etapa 4: comando do identificador de um grupo do modelo novo (pôr, trocar ou tirar). Só online. */
export const executarIdentificadorRebanhoNativo = (corpo) =>
  nativeRequest('/rebanho/comandos/identificador', { method: 'POST', body: corpo, autenticado: true }, ctx('executarIdentificadorRebanho'));

export const executarTransferenciaLedgerNativo = (corpo) =>
  nativeRequest('/rebanho/comandos/transferencia', { method: 'POST', body: corpo, autenticado: true }, ctx('executarTransferenciaLedger'));

/**
 * Exclusão definitiva segura (D-PROD-110) — só online, nunca enfileirada.
 * Corpo só `{operation_id, motivo}`; o servidor revalida tudo sob trava.
 */
export const excluirMovimentacaoMapaNativa = (id, corpo) =>
  nativeRequest(
    `${CAMINHO}/${encodeURIComponent(id)}/exclusao`,
    { method: 'POST', body: corpo, autenticado: true },
    ctx('excluirMovimentacaoMapa')
  );

/** `opcoes.signal` (opcional, PR181-R2) cancela o GET de verdade (fetch e corpo). */
export const elegibilidadeExclusaoMovimentacaoMapaNativa = (id, opcoes = {}) =>
  nativeRequest(`${CAMINHO}/${encodeURIComponent(id)}/elegibilidade-exclusao`, { autenticado: true, signal: opcoes?.signal }, ctx('elegibilidadeExclusaoMovimentacaoMapa'));

/** Depois da exclusão confirmada: tira o movimento de todas as cópias offline do tenant. */
export const removerMovimentacaoDosCachesOffline = (id) => removerRegistroDosCachesOffline(ENTIDADE_OFFLINE, id);
/** Operações deste movimento ainda na fila offline (exclusão fica bloqueada enquanto houver). */
export const pendenciasOfflineDaMovimentacao = (id) => pendenciasOfflineDoRegistro(ENTIDADE_OFFLINE, id);
/** Nome do evento de janela emitido a cada mudança da fila offline (inclusive ao sincronizar). */
export const eventoMudancaFilaOffline = () => getOfflineSyncEventName();

export const movimentacaoMapaPort = offlineStorageDisponivel()
  ? createOfflineEntityAdapter({
      entityName: ENTIDADE_OFFLINE,
      operations: operacoesNativas,
      enabled: true,
      tenantScoped: true,
    })
  : operacoesNativas;

// D-PROD-294: leituras que as telas deste módulo fazem ao abrir — baixadas antes
// de o app abrir pela primeira vez (o caminho fica aqui, na porta do módulo).
registrarLeiturasOffline([
  '/movimentacoes-mapa?limit=500',
  '/rebanho/posicoes?empresa_id={empresa}',
  '/rebanho/lotes-operacionais?empresa_id={empresa}',
]);
