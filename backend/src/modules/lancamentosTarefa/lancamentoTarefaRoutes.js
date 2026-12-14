/**
 * Rotas de LancamentoTarefa e histórico (P5.3, D-PROD-49).
 *
 * D-PROD-392 (fatia 2): ações da tarefa (`/:id/acoes`), comentários e anexos, e a sincronização deles. A permissão
 * deixou de ser "só acesso total": ver lancamentosTarefa/tarefaPermissoes.js (criar, editar e excluir pela guarda da
 * rota; agir, comentar e anexar no serviço, que sabe quem são os responsáveis da tarefa).
 */

import { schemaMudancas, schemaConferencia, conferirExistentes } from '../../shared/sincronizacao/mudancasIncrementais.js';
import { SCHEMA_VERSAO_ESPERADA } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { SCHEMA_ID_DO_APARELHO } from '../../shared/idempotency/idDoAparelho.js';
import {
  listar,
  mudancas,
  criar,
  atualizar,
  excluir,
  listarHistorico,
  criarHistorico,
  excluirHistorico,
  enumsContrato,
} from './lancamentoTarefaService.js';
import { executarAcao } from './tarefaAcoesService.js';
import { avisosDeTarefa } from './tarefaAvisosService.js';
import { criarAnexo, criarComentario, excluirAnexo, listarComentarios, mudancasAnexos, mudancasComentarios, TIPOS_ANEXO } from './tarefaComentariosService.js';
import { guardaCriarTarefa, guardaEditarTarefa, guardaExcluirTarefa, guardaGerenciarTarefas } from './tarefaPermissoes.js';
import { MAX_RESPONSAVEIS, NOMES_ACOES } from './tarefaRegras.js';

const { TIPOS_BASE, PRIORIDADES, STATUS, EVENTOS_MANUAIS } = enumsContrato;

/** D-PROD-392 — chave da operação idempotente: UUID (o mesmo formato do id gerado no aparelho). */
const SCHEMA_OPERATION_ID = Object.freeze({ ...SCHEMA_ID_DO_APARELHO });
/** "HH:MM", 00:00 a 23:59. */
const SCHEMA_HORA_PREVISTA = Object.freeze({ type: ['string', 'null'], pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' });
const SCHEMA_PARAM_ID = Object.freeze({ type: 'string', minLength: 1, maxLength: 64 });

const CAMPOS_LANCAMENTO_CRIACAO = Object.freeze({
  empresa_id: { type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' },
  titulo: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  descricao: { type: ['string', 'null'], maxLength: 2000 },
  tipo: { type: 'string', enum: TIPOS_BASE },
  tipo_tarefa_id: { type: 'string', minLength: 1, maxLength: 64 },
  solicitante: { type: ['string', 'null'], maxLength: 255 },
  data_pedido: { type: ['string', 'null'], maxLength: 32 },
  prioridade: { type: 'string', enum: PRIORIDADES },
  status: { type: 'string', enum: STATUS },
  data_prevista: { type: ['string', 'null'], maxLength: 32 },
  hora_prevista: SCHEMA_HORA_PREVISTA,
  data_inicio: { type: ['string', 'null'], maxLength: 64 },
  data_conclusao: { type: ['string', 'null'], maxLength: 32 },
  area_id: { type: ['string', 'null'], maxLength: 64 },
  // Etapa 5 (D-PROD-412): o grupo do pasto. `lote_id` (app antigo, fila do aparelho) é o mesmo id do grupo.
  lote_id: { type: ['string', 'null'], maxLength: 64 },
  posicao_id: { type: ['string', 'null'], maxLength: 64 },
  ponto_suplementacao_id: { type: ['string', 'null'], maxLength: 64 },
  coordenadas: { type: ['object', 'null'] },
  responsavel_id: { type: ['string', 'null'], maxLength: 64 },
  responsavel: { type: ['string', 'null'], maxLength: 255 },
  // D-PROD-392: vários responsáveis (usuários do tenant; o nome vem do cadastro). `responsavel_id` (app antigo) vale
  // como [responsavel_id].
  responsaveis_ids: { type: 'array', maxItems: MAX_RESPONSAVEIS, items: { type: 'string', minLength: 1, maxLength: 64 } },
  responsavel_geral: { type: ['string', 'null'], maxLength: 255 },
  observacoes: { type: ['string', 'null'], maxLength: 2000 },
  observacoes_conclusao: { type: ['string', 'null'], maxLength: 2000 },
  fotos: { type: 'array', items: { type: 'string' } },
  anexos_urls: { type: 'array', items: { type: 'string' } },
});

const CAMPOS_HISTORICO_MAPA = Object.freeze({
  historico_evento: { type: 'string', enum: EVENTOS_MANUAIS },
  historico_descricao: { type: ['string', 'null'], maxLength: 2000 },
  historico_data_evento: { type: ['string', 'null'], maxLength: 64 },
});

const CAMPOS_LANCAMENTO_ATUALIZACAO = Object.freeze({
  ...Object.fromEntries(Object.entries(CAMPOS_LANCAMENTO_CRIACAO).filter(([campo]) => campo !== 'empresa_id')),
  ...CAMPOS_HISTORICO_MAPA,
  // D-PROD-335: fotos para SOMAR às que a tarefa já tem no servidor (a foto tirada sem internet que sobe depois).
  fotos_adicionar: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string', minLength: 1 } },
});

const CAMPOS_LANCAMENTO_CRIACAO_COM_HISTORICO = Object.freeze({
  ...CAMPOS_LANCAMENTO_CRIACAO,
  ...CAMPOS_HISTORICO_MAPA,
});

const CRIAR_LANCAMENTO_SCHEMA = {
  body: {
    type: 'object',
    // D-PROD-320: só o título é obrigatório; sem tipo, o servidor usa "SEM TIPO" (o administrador troca depois).
    required: ['empresa_id', 'titulo'],
    additionalProperties: false,
    // D-PROD-319: o id gerado no aparelho (UUID); repetir a criação devolve a mesma tarefa.
    properties: { ...CAMPOS_LANCAMENTO_CRIACAO_COM_HISTORICO, id: SCHEMA_ID_DO_APARELHO },
  },
};

const ATUALIZAR_LANCAMENTO_SCHEMA = {
  params: {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
  body: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    // D-PROD-344: a versão da tarefa que a pessoa viu; diferente da atual → 409, nada gravado (só na edição de campos).
    properties: { ...CAMPOS_LANCAMENTO_ATUALIZACAO, versao_esperada: SCHEMA_VERSAO_ESPERADA },
  },
};

const EXCLUIR_LANCAMENTO_SCHEMA = {
  params: {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
};

const CAMPOS_HISTORICO = Object.freeze({
  empresa_id: { type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' },
  tarefa_id: { type: 'string', minLength: 1, maxLength: 64 },
  titulo_tarefa: { type: ['string', 'null'], maxLength: 255 },
  evento: { type: 'string', enum: EVENTOS_MANUAIS },
  data_evento: { type: 'string', minLength: 1, maxLength: 64 },
  status: { type: ['string', 'null'], maxLength: 32 },
  responsavel: { type: ['string', 'null'], maxLength: 255 },
  descricao: { type: ['string', 'null'], maxLength: 2000 },
});

const CRIAR_HISTORICO_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'tarefa_id', 'evento', 'data_evento'],
    additionalProperties: false,
    properties: { ...CAMPOS_HISTORICO, id: SCHEMA_ID_DO_APARELHO },
  },
};

const EXCLUIR_HISTORICO_SCHEMA = {
  params: {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
};

const LISTAR_HISTORICO_SCHEMA = {
  querystring: {
    type: 'object',
    additionalProperties: false,
    properties: {
      limite: { type: 'integer', minimum: 1, maximum: 2000 },
    },
  },
};

const SCHEMA_ANEXO = Object.freeze({
  type: 'object',
  required: ['tipo', 'url'],
  additionalProperties: false,
  properties: {
    tipo: { type: 'string', enum: TIPOS_ANEXO },
    url: { type: 'string', minLength: 1, maxLength: 4 * 1024 * 1024 },
    nome: { type: ['string', 'null'], maxLength: 255 },
    // Sem máximo aqui: acima do limite o serviço responde TAREFA_ANEXO_LIMITE (mensagem clara para a pessoa).
    duracao_segundos: { type: ['integer', 'null'], minimum: 0 },
    tamanho_bytes: { type: ['integer', 'null'], minimum: 0 },
    mime: { type: ['string', 'null'], maxLength: 64 },
  },
});

/** D-PROD-392 — `POST /lancamentos-tarefa/:id/acoes`. */
const ACAO_SCHEMA = {
  params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: SCHEMA_PARAM_ID } },
  body: {
    type: 'object',
    required: ['operation_id', 'acao'],
    additionalProperties: false,
    properties: {
      operation_id: SCHEMA_OPERATION_ID,
      acao: { type: 'string', enum: NOMES_ACOES },
      data_evento: { type: ['string', 'null'], maxLength: 64 },
      motivo: { type: ['string', 'null'], maxLength: 2000 },
      observacao: { type: ['string', 'null'], maxLength: 2000 },
      fotos_adicionar: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1 } },
      versao_esperada: SCHEMA_VERSAO_ESPERADA,
    },
  },
};

/** D-PROD-392 — `POST /lancamentos-tarefa/:id/comentarios`. */
const CRIAR_COMENTARIO_SCHEMA = {
  params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: SCHEMA_PARAM_ID } },
  body: {
    type: 'object',
    required: ['operation_id'],
    additionalProperties: false,
    properties: {
      operation_id: SCHEMA_OPERATION_ID,
      id: SCHEMA_ID_DO_APARELHO,
      texto: { type: ['string', 'null'], maxLength: 2000 },
      // Acima de 3 o serviço responde TAREFA_ANEXO_LIMITE.
      anexos: { type: 'array', maxItems: 20, items: SCHEMA_ANEXO },
    },
  },
};

/** D-PROD-392 — `POST /lancamentos-tarefa/:id/anexos`. */
const CRIAR_ANEXO_SCHEMA = {
  params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: SCHEMA_PARAM_ID } },
  body: {
    type: 'object',
    required: ['operation_id', 'anexo'],
    additionalProperties: false,
    properties: { operation_id: SCHEMA_OPERATION_ID, anexo: SCHEMA_ANEXO },
  },
};

const PARAMS_TAREFA_SCHEMA = {
  params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: SCHEMA_PARAM_ID } },
};

const EXCLUIR_ANEXO_SCHEMA = {
  params: { type: 'object', required: ['id', 'anexoId'], additionalProperties: false, properties: { id: SCHEMA_PARAM_ID, anexoId: SCHEMA_PARAM_ID } },
};

/** @param {unknown} corpo @returns {Record<string, unknown>} */
const corpoValidado = (corpo) => /** @type {Record<string, unknown>} */ (corpo);

/**
 * D-PROD-327: as fotos vão dentro da tarefa (endereço `data:`), e o padrão do Fastify (1 MB) recusava a tarefa com
 * uma foto só. 4 MB fica abaixo do teto da função serverless (4,5 MB), como no upload (D-PROD-79); o app reduz cada
 * foto (~300 KB) antes de subir.
 */
const LIMITE_CORPO_TAREFA = 4 * 1024 * 1024;

/** @param {import('fastify').FastifyInstance} app */
export const registrarLancamentoTarefaRoutes = async (app) => {
  app.get('/lancamentos-tarefa', { onRequest: [app.autenticar] }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listar(request.contexto);
  });

  // D-PROD-345: o que mudou desde a última sincronização (mesma permissão da listagem).
  app.get('/lancamentos-tarefa/mudancas', { onRequest: [app.autenticar], schema: schemaMudancas() }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return mudancas(request.contexto, /** @type {any} */ (request.query ?? {}));
  });
  // D-PROD-557: dos ids que o aparelho guardou, quais não existem mais (saíram sem passar pelo histórico).
  app.post('/lancamentos-tarefa/mudancas/conferir', { onRequest: [app.autenticar], schema: schemaConferencia() }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    return conferirExistentes({ clienteId: auth.clienteId, modelo: 'lancamentoTarefa', ids: /** @type {any} */ (request.body ?? {}).ids });
  });

  // D-PROD-436: tarefas em que a pessoa foi incluída como responsável desde a última conferência do aparelho.
  app.get(
    '/lancamentos-tarefa/avisos',
    {
      onRequest: [app.autenticar],
      schema: { querystring: { type: 'object', additionalProperties: false, properties: { desde: { type: 'string', maxLength: 40 } } } },
    },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      return avisosDeTarefa(request.contexto, /** @type {any} */ (request.query ?? {}));
    }
  );

  app.post(
    '/lancamentos-tarefa',
    { onRequest: [app.autenticar], preHandler: [guardaCriarTarefa()], bodyLimit: LIMITE_CORPO_TAREFA, schema: CRIAR_LANCAMENTO_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const lancamento = await criar(request.contexto, corpoValidado(request.body));
      return reply.status(201).send(lancamento);
    }
  );

  app.patch(
    '/lancamentos-tarefa/:id',
    { onRequest: [app.autenticar], preHandler: [guardaEditarTarefa()], bodyLimit: LIMITE_CORPO_TAREFA, schema: ATUALIZAR_LANCAMENTO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id } = /** @type {{id: string}} */ (request.params);
      return atualizar(request.contexto, id, corpoValidado(request.body));
    }
  );

  app.delete(
    '/lancamentos-tarefa/:id',
    { onRequest: [app.autenticar], preHandler: [guardaExcluirTarefa()], schema: EXCLUIR_LANCAMENTO_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const { id } = /** @type {{id: string}} */ (request.params);
      await excluir(request.contexto, id);
      return reply.status(204).send();
    }
  );

  app.get(
    '/historicos-lancamento-tarefa',
    { onRequest: [app.autenticar], schema: LISTAR_HISTORICO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { limite } = /** @type {{limite?: number}} */ (request.query ?? {});
      return listarHistorico(request.contexto, { limite });
    }
  );

  app.post(
    '/historicos-lancamento-tarefa',
    { onRequest: [app.autenticar], schema: CRIAR_HISTORICO_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const historico = await criarHistorico(request.contexto, corpoValidado(request.body));
      return reply.status(201).send(historico);
    }
  );

  app.delete(
    '/historicos-lancamento-tarefa/:id',
    { onRequest: [app.autenticar], preHandler: [guardaGerenciarTarefas()], schema: EXCLUIR_HISTORICO_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const { id } = /** @type {{id: string}} */ (request.params);
      await excluirHistorico(request.contexto, id);
      return reply.status(204).send();
    }
  );

  // ── D-PROD-392: ações, comentários e anexos ──

  app.post(
    '/lancamentos-tarefa/:id/acoes',
    { onRequest: [app.autenticar], bodyLimit: LIMITE_CORPO_TAREFA, schema: ACAO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id } = /** @type {{id: string}} */ (request.params);
      return executarAcao(request.contexto, id, /** @type {any} */ (request.body));
    }
  );

  app.get('/lancamentos-tarefa/:id/comentarios', { onRequest: [app.autenticar], schema: PARAMS_TAREFA_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return listarComentarios(request.contexto, id);
  });

  app.post(
    '/lancamentos-tarefa/:id/comentarios',
    { onRequest: [app.autenticar], bodyLimit: LIMITE_CORPO_TAREFA, schema: CRIAR_COMENTARIO_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const { id } = /** @type {{id: string}} */ (request.params);
      return reply.status(201).send(await criarComentario(request.contexto, id, /** @type {any} */ (request.body)));
    }
  );

  app.post(
    '/lancamentos-tarefa/:id/anexos',
    { onRequest: [app.autenticar], bodyLimit: LIMITE_CORPO_TAREFA, schema: CRIAR_ANEXO_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const { id } = /** @type {{id: string}} */ (request.params);
      return reply.status(201).send(await criarAnexo(request.contexto, id, /** @type {any} */ (request.body)));
    }
  );

  app.delete(
    '/lancamentos-tarefa/:id/anexos/:anexoId',
    { onRequest: [app.autenticar], schema: EXCLUIR_ANEXO_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const { id, anexoId } = /** @type {{id: string, anexoId: string}} */ (request.params);
      await excluirAnexo(request.contexto, id, anexoId);
      return reply.status(204).send();
    }
  );

  // Sincronização incremental dos comentários e dos anexos (mesma permissão de ver: autenticado).
  app.get('/comentarios-tarefa/mudancas', { onRequest: [app.autenticar], schema: schemaMudancas() }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return mudancasComentarios(request.contexto, /** @type {any} */ (request.query ?? {}));
  });
  // D-PROD-557: dos ids que o aparelho guardou, quais não existem mais (saíram sem passar pelo histórico).
  app.post('/comentarios-tarefa/mudancas/conferir', { onRequest: [app.autenticar], schema: schemaConferencia() }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    return conferirExistentes({ clienteId: auth.clienteId, modelo: 'comentarioTarefa', ids: /** @type {any} */ (request.body ?? {}).ids });
  });

  app.get('/anexos-tarefa/mudancas', { onRequest: [app.autenticar], schema: schemaMudancas() }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return mudancasAnexos(request.contexto, /** @type {any} */ (request.query ?? {}));
  });
  // D-PROD-557: dos ids que o aparelho guardou, quais não existem mais (saíram sem passar pelo histórico).
  app.post('/anexos-tarefa/mudancas/conferir', { onRequest: [app.autenticar], schema: schemaConferencia() }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    return conferirExistentes({ clienteId: auth.clienteId, modelo: 'anexoTarefa', ids: /** @type {any} */ (request.body ?? {}).ids });
  });
};
