/**
 * Rotas das máquinas do serviço e dos serviços concluídos. Registradas de dentro de `registrarProcessoAreaRoutes`,
 * então vale o mesmo gancho que tira os campos de custo de quem não tem "ver custo".
 *
 * O corpo nunca leva cliente, fazenda nem usuário: a fazenda, o pasto e o tipo saem do serviço; o pasto e o tipo do
 * corpo só conferem o que a tela mostrou. Toda rota recusa com 422 enquanto a migration não foi aplicada.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { alterarMaquinaServico, concluirServico, entrarNoServico, listarMaquinasServico, listarServicosConcluidos } from './maquinasServicoService.js';
import { avisoMaquinaEmManutencao } from '../manutencao/manutencaoBemService.js';
import { getPrismaClient } from '../../database/prismaClient.js';

const ID_TEXTO = Object.freeze({ type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' });
/** O pasto do serviço: nulo no serviço "Sem áreas". */
const ID_OU_NULO = Object.freeze({ anyOf: [ID_TEXTO, { type: 'null' }] });
/** Data pura `AAAA-MM-DD`. "Não futura" e "não antes do serviço" são conferidos no serviço (422). */
const DATA = Object.freeze({ type: 'string', format: 'date', pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
/** O nome que a tela mostrou: o gravado é o do cadastro. */
const NOME = Object.freeze({ type: 'string', maxLength: 255 });

const ID = Object.freeze({
  type: 'object',
  required: ['id'],
  additionalProperties: false,
  properties: { id: ID_TEXTO },
});

const LISTAR_MAQUINAS_SCHEMA = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: { empresa_id: ID_TEXTO, servico_id: ID_TEXTO, incluir_inativas: { type: 'boolean' } },
  },
};

const ENTRAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['servico_id', 'area_id', 'tipo_atividade_id', 'bem_id', 'operador_id'],
    additionalProperties: false,
    properties: {
      servico_id: ID_TEXTO,
      area_id: ID_OU_NULO,
      tipo_atividade_id: ID_TEXTO,
      bem_id: ID_TEXTO,
      implemento_bem_id: ID_OU_NULO,
      operador_id: ID_TEXTO,
      operador_nome: NOME,
    },
  },
};

/** Corpo vazio e `ativo: true` são recusados no serviço, com a frase clara (422). */
const ALTERAR_SCHEMA = {
  params: ID,
  body: {
    type: 'object',
    additionalProperties: false,
    properties: { implemento_bem_id: ID_OU_NULO, operador_id: ID_TEXTO, operador_nome: NOME, ativo: { type: 'boolean' } },
  },
};

const LISTAR_CONCLUIDOS_SCHEMA = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: { empresa_id: ID_TEXTO, servico_id: ID_TEXTO, area_id: ID_TEXTO },
  },
};

const CONCLUIR_SCHEMA = {
  body: {
    type: 'object',
    required: ['servico_id', 'area_id', 'tipo_atividade_id', 'data'],
    additionalProperties: false,
    properties: {
      servico_id: ID_TEXTO,
      area_id: ID_OU_NULO,
      tipo_atividade_id: ID_TEXTO,
      data: DATA,
      por_id: ID_TEXTO,
      por_nome: NOME,
      observacao: { type: ['string', 'null'], maxLength: 2000 },
    },
  },
};

/** @param {unknown} valor @returns {any} */
const comoObjeto = (valor) => valor ?? {};

/** @param {import('fastify').FastifyInstance} app */
export const registrarMaquinasServicoRoutes = (app) => {
  app.get('/processos-area/maquinas-servico', { onRequest: [app.autenticar], preHandler: [GUARDAS.lancarAtividade.ver], schema: LISTAR_MAQUINAS_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarMaquinasServico(request.contexto, comoObjeto(request.query));
  });

  // Nova: 201. A máquina já ativa no serviço: 200 com a que existe ("entra na que existe").
  app.post('/processos-area/maquinas-servico', { onRequest: [app.autenticar], preHandler: [GUARDAS.lancarAtividade.criar], schema: ENTRAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { criada, maquina } = await entrarNoServico(request.contexto, comoObjeto(request.body));
    // D-PROD-644: a máquina com manutenção ABERTA entra (não bloqueia), com o aviso na resposta.
    const aviso = await avisoMaquinaEmManutencao(getPrismaClient(), request.contexto.auth.clienteId, maquina.bem_id);
    return reply.status(criada ? 201 : 200).send(aviso ? { ...maquina, aviso } : maquina);
  });

  app.patch('/processos-area/maquinas-servico/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.lancarAtividade.editar], schema: ALTERAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return alterarMaquinaServico(request.contexto, id, comoObjeto(request.body));
  });

  app.get('/processos-area/servicos-concluidos', { onRequest: [app.autenticar], preHandler: [GUARDAS.lancarAtividade.ver], schema: LISTAR_CONCLUIDOS_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarServicosConcluidos(request.contexto, comoObjeto(request.query));
  });

  // Nova: 201. O serviço já concluído: 200 com a conclusão que existe, sem mudar nada.
  app.post('/processos-area/servicos-concluidos', { onRequest: [app.autenticar], preHandler: [GUARDAS.lancarAtividade.criar], schema: CONCLUIR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { criada, conclusao } = await concluirServico(request.contexto, comoObjeto(request.body));
    return reply.status(criada ? 201 : 200).send(conclusao);
  });
};
