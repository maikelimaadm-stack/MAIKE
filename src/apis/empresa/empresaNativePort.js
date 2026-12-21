/**
 * Porta nativa de Empresa (P5.4).
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';
import { ApiError, API_ERROR_CODES } from '../_core/ApiError.js';
import {
  createOfflineEntityAdapter,
  offlineStorageDisponivel,
} from '@/lib/offline/offlineEntityRuntime';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';

const RESOURCE = 'Empresa';
const CAMINHO = '/empresas';
export const ENTIDADE_OFFLINE = 'Empresa';

const ctx = (operation) => ({ operation, resource: RESOURCE });

const queryDeFiltro = (criterio) => {
  if (!criterio || typeof criterio !== 'object') return '';
  const params = new URLSearchParams();
  for (const [chave, valor] of Object.entries(criterio)) {
    if (valor === undefined || valor === null || valor === '') continue;
    params.set(chave, String(valor));
  }
  const texto = params.toString();
  return texto ? `?${texto}` : '';
};

const operacoesNativas = Object.freeze({
  list: (ordenacao) => {
    void ordenacao;
    return nativeRequest(CAMINHO, { autenticado: true }, ctx('listEmpresa'));
  },

  create: (dados) =>
    nativeRequest(CAMINHO, { method: 'POST', body: dados, autenticado: true }, ctx('createEmpresa')),
  update: (id, dados) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: dados, autenticado: true },
      ctx('updateEmpresa')
    ),
  delete: (id) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'DELETE', autenticado: true },
      ctx('deleteEmpresa')
    ),
});

/** D-PROD-124: rota administrativa do fuso (online; nunca entra na fila offline). */
export const configurarFusoHorarioNativo = (id, corpo) =>
  nativeRequest(
    `${CAMINHO}/${encodeURIComponent(id)}/fuso-horario`,
    { method: 'PUT', body: corpo, autenticado: true },
    ctx('configurarFusoHorarioEmpresa')
  );

/** MAIKE-REBANHO-LOTES-01: rota administrativa da apresentação visual do rebanho (online; nunca entra na fila offline). */
export const configurarVisualizacaoRebanhoNativo = (id, corpo) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return Promise.reject(new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, {
      ...ctx('configurarVisualizacaoRebanhoEmpresa'),
      details: { offline: true },
    }));
  }
  return nativeRequest(
    `${CAMINHO}/${encodeURIComponent(id)}/visualizacao-rebanho`,
    { method: 'PUT', body: corpo, autenticado: true },
    ctx('configurarVisualizacaoRebanhoEmpresa')
  );
};

/**
 * D-PROD-691: criar, editar e excluir só com internet. É configuração da conta: guardada no aparelho, subiria dias depois
 * por cima do que outra pessoa mudou. Ler continua sem internet, e o que uma versão anterior deixou na fila ainda sobe.
 */
const comEscritaDireta = (/** @type {any} */ adaptador) => ({
  ...adaptador,
  create: operacoesNativas.create,
  update: operacoesNativas.update,
  delete: operacoesNativas.delete,
});

export const empresaPort = offlineStorageDisponivel()
  ? comEscritaDireta(createOfflineEntityAdapter({
      entityName: ENTIDADE_OFFLINE,
      operations: operacoesNativas,
      enabled: true,
      tenantScoped: true,
      tenantCatalog: true,
    }))
  : operacoesNativas;

// D-PROD-294: leituras que as telas deste módulo fazem ao abrir — baixadas antes
// de o app abrir pela primeira vez (o caminho fica aqui, na porta do módulo).
registrarLeiturasOffline([
  '/empresas',
]);
