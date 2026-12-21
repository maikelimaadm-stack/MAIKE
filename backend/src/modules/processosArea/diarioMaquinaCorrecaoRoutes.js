/**
 * D-PROD-644 — rotas da correção sem estorno do diário da máquina (registradas dentro das rotas de `/processos-area`,
 * para valer o mesmo gancho que tira os valores de quem não tem "ver custo").
 *
 * - PATCH  /processos-area/diario-maquina/:id/corrigir   (os campos do lançamento, todos opcionais; o tipo e a máquina
 *   do serviço não mudam; com um campo do estoque, `operation_id` é obrigatório)
 * - DELETE /processos-area/diario-maquina/:id            (exclusão lógica)
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { LANCAR_SCHEMA, recusarDecimalNumero } from './diarioMaquinaRoutes.js';
import { corrigirDiario, excluirDiario } from './diarioMaquinaCorrecao.js';

const PARAMS_ID = Object.freeze({ type: 'object', required: ['id'], additionalProperties: false, properties: { id: { type: 'string', minLength: 1, maxLength: 64 } } });

/** Os mesmos campos do lançamento (sem a máquina do serviço), nenhum obrigatório. */
const CAMPOS_CORRIGIVEIS = Object.fromEntries(Object.entries(LANCAR_SCHEMA.body.properties).filter(([k]) => k !== 'maquina_servico_id'));

const CORRIGIR_SCHEMA = {
  params: PARAMS_ID,
  body: { type: 'object', additionalProperties: false, minProperties: 1, properties: CAMPOS_CORRIGIVEIS },
};
const EXCLUIR_SCHEMA = { params: PARAMS_ID };

/** @param {unknown} valor @returns {any} */
const comoObjeto = (valor) => valor ?? {};

/** @param {import('fastify').FastifyInstance} app */
export const registrarDiarioMaquinaCorrecaoRoutes = (app) => {
  app.patch(
    '/processos-area/diario-maquina/:id/corrigir',
    { onRequest: [app.autenticar], preValidation: [recusarDecimalNumero], preHandler: [GUARDAS.lancarAtividade.editar], schema: CORRIGIR_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id } = /** @type {{id: string}} */ (request.params);
      return corrigirDiario(request.contexto, id, comoObjeto(request.body));
    }
  );

  app.delete(
    '/processos-area/diario-maquina/:id',
    { onRequest: [app.autenticar], preHandler: [GUARDAS.lancarAtividade.excluir], schema: EXCLUIR_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id } = /** @type {{id: string}} */ (request.params);
      return excluirDiario(request.contexto, id);
    }
  );
};
