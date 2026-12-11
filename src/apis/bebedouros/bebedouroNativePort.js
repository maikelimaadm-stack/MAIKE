/**
 * Porta nativa de Bebedouro (P5.4).
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';
import {
  createOfflineEntityAdapter,
  offlineStorageDisponivel,
} from '@/lib/offline/offlineEntityRuntime';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';

const RESOURCE = 'Bebedouro';
const CAMINHO = '/bebedouros';
export const ENTIDADE_OFFLINE = 'Bebedouro';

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
    return nativeRequest(CAMINHO, { autenticado: true }, ctx('listBebedouro'));
  },

  create: (dados) =>
    nativeRequest(CAMINHO, { method: 'POST', body: dados, autenticado: true }, ctx('createBebedouro')),
  update: (id, dados) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: dados, autenticado: true },
      ctx('updateBebedouro')
    ),
  delete: (id) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'DELETE', autenticado: true },
      ctx('deleteBebedouro')
    ),
});

export const bebedouroPort = offlineStorageDisponivel()
  ? createOfflineEntityAdapter({
      entityName: ENTIDADE_OFFLINE,
      operations: operacoesNativas,
      enabled: true,
      // D-PROD-307: cache e fila por conta (antes, duas contas no mesmo celular se misturavam).
      tenantScoped: true,
      // D-PROD-308: o registro novo nasce com o id do aparelho (com ou sem internet); a fila repete sem duplicar.
      idDoAparelho: true,
      adotarFilaSemDono: true,
    })
  : operacoesNativas;

/**
 * Elegibilidade de exclusão (só leitura, só online): `{ id, pode_excluir, motivos }`.
 * @param {string} id
 */
export const consultarElegibilidadeExclusaoBebedouroNativa = (id) =>
  nativeRequest(
    `${CAMINHO}/${encodeURIComponent(id)}/elegibilidade-exclusao`,
    { autenticado: true },
    ctx('elegibilidadeExclusaoBebedouro')
  );

// D-PROD-294: leituras que as telas deste módulo fazem ao abrir — baixadas antes
// de o app abrir pela primeira vez (o caminho fica aqui, na porta do módulo).
registrarLeiturasOffline([
  '/bebedouros',
]);
