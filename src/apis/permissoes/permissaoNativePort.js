/**
 * Porta nativa de Permissao (P5.4).
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';
import {
  createOfflineEntityAdapter,
  offlineStorageDisponivel,
} from '@/lib/offline/offlineEntityRuntime';

const RESOURCE = 'Permissao';
const CAMINHO = '/permissoes';
export const ENTIDADE_OFFLINE = 'Permissao';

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
    return nativeRequest(CAMINHO, { autenticado: true }, ctx('listPermissao'));
  },

  create: (dados) =>
    nativeRequest(CAMINHO, { method: 'POST', body: dados, autenticado: true }, ctx('createPermissao')),
  update: (id, dados) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: dados, autenticado: true },
      ctx('updatePermissao')
    ),
  delete: (id) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'DELETE', autenticado: true },
      ctx('deletePermissao')
    ),
});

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

export const permissaoPort = offlineStorageDisponivel()
  ? comEscritaDireta(createOfflineEntityAdapter({
      entityName: ENTIDADE_OFFLINE,
      operations: operacoesNativas,
      enabled: true,
      // D-PROD-307: cache e fila por conta (antes, duas contas no mesmo celular se misturavam).
      tenantScoped: true,
      adotarFilaSemDono: true,
    }))
  : operacoesNativas;
