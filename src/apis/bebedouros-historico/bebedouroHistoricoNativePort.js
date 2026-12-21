/**
 * Porta nativa de BebedouroHistorico (P5.5).
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';
import { registrarTipoDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { TIPO_LANCAMENTO_BEBEDOURO } from '@/lib/offline/sincronizacao/tiposDeEnvio';

const RESOURCE = 'BebedouroHistorico';
const CAMINHO = '/bebedouros-historico';


const ctx = (operation) => ({ operation, resource: RESOURCE });

const operacoesNativas = Object.freeze({
  list: (ordenacao, limite) => {
    void ordenacao;
    const qs = limite ? `?limit=${encodeURIComponent(String(limite))}` : '';
    return nativeRequest(`${CAMINHO}${qs}`, { autenticado: true }, ctx('listBebedouroHistorico'));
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
    nativeRequest(CAMINHO, { method: 'POST', body: dados, autenticado: true }, ctx('createBebedouroHistorico')),

  update: (id, dados) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: dados, autenticado: true },
      ctx('updateBebedouroHistorico')
    ),

  delete: (id) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'DELETE', autenticado: true },
      ctx('deleteBebedouroHistorico')
    ),

});

export const bebedouroHistoricoPort = operacoesNativas;

// D-PROD-294: leituras que as telas deste módulo fazem ao abrir — baixadas antes
// de o app abrir pela primeira vez (o caminho fica aqui, na porta do módulo).
registrarLeiturasOffline([
  '/bebedouros-historico',
]);

/**
 * D-PROD-691 — o lançamento no bebedouro pelo motor: com internet vai direto; sem internet fica no aparelho e sobe depois
 * com o código único que o servidor deduplica. Os do mesmo bebedouro sobem na ordem em que foram feitos (só o último se
 * exclui). Exportado para os testes, que zeram o motor.
 */
export const registrarEnvioDoBebedouro = () =>
  registrarTipoDeEnvio({
    tipo: TIPO_LANCAMENTO_BEBEDOURO,
    versao: 1,
    offline: true,
    recursos: (p) => [`bebedouro:${p?.bebedouro_id ?? ''}`],
    rotulo: (p) => `${p?.tipo_lancamento || 'Lançamento'} no bebedouro ${p?.bebedouro_nome || ''}`.trim(),
    consultas: ['bebedouro-historico', 'bebedouro-historico-all'],
    enviar: (p, { operationId }) => operacoesNativas.create({ ...p, operation_id: operationId }),
  });
registrarEnvioDoBebedouro();
