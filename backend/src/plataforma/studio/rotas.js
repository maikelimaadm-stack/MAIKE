/**
 * Rotas do MAK Studio (D-PROD-740) — as definições: rascunho, versões e publicação.
 *
 *  GET   /studio/definicoes                 tudo o que existe, sem os documentos
 *  GET   /studio/definicoes/:id             a definição, o que mudaria ao publicar e as versões
 *  GET   /studio/definicoes/:id/comparar    o que mudou: `de` (sem ele, a última publicada) até `ate` (sem ele, o rascunho)
 *  POST  /studio/definicoes/simular         confere um documento ou alterações, sem guardar
 *  POST  /studio/definicoes                 cria (documento, ou tipo e nome, com alterações por cima)
 *  PATCH /studio/definicoes/:id             altera o rascunho pela lista fechada de alterações
 *  PUT   /studio/definicoes/:id/rascunho    troca o rascunho inteiro, ou volta a uma versão
 *  POST  /studio/definicoes/:id/publicar    para teste (versão nova) ou para todos (a versão testada)
 *  PUT   /studio/definicoes/:id/situacao    publicado, desativado ou arquivado
 *  PUT   /studio/definicoes/:id/acesso      empresas que recebem e quem testa
 *  GET   /studio/disponiveis                o que a pessoa usa numa empresa: é o que o aparelho baixa
 *
 * Toda gravação leva `operation_id` (repetir não faz de novo) e a `versao` que a pessoa viu (conflito em vez de
 * atropelo). Nasce desligado: quem não está na lista do servidor recebe a recusa antes de qualquer leitura.
 */
import { AMBIENTES } from '../../../../compartilhado/makStudio/index.js';
import { RecusaDoStudio, criarServicoDeDefinicoes } from '../../../../compartilhado/makStudio/servico/index.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const NUMERO = { type: 'integer', minimum: 1, maximum: 2147483647 };
const DOCUMENTO = { type: 'object' };
const ALTERACOES = { type: 'array', minItems: 1, maxItems: 200, items: { type: 'object', required: ['op'], properties: { op: { type: 'string', maxLength: 40 } } } };
const NASCER = { documento: DOCUMENTO, tipo: { type: 'string', minLength: 1, maxLength: 24 }, nome: { type: 'string', minLength: 1, maxLength: 80 }, alteracoes: ALTERACOES };
const GRAVA = { operation_id: { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' }, empresa_id: ID };
/** @param {string[]} required @param {Record<string, any>} properties */
const objeto = (required, properties) => ({ type: 'object', required, additionalProperties: false, properties });
const COM_ID = objeto(['id'], { id: ID });
/** Corpo de quem muda uma definição que já existe. @param {string[]} required @param {Record<string, any>} properties */
const mudanca = (required, properties) => ({ params: COM_ID, body: objeto(['operation_id', 'versao', ...required], { ...GRAVA, versao: NUMERO, ...properties }) });

/** @param {import('fastify').FastifyInstance} app @param {any} porta a porta do Studio (`porta/studio.js`) */
export const registrarRotasDoStudio = async (app, porta) => {
  const definicoes = criarServicoDeDefinicoes(porta.sistema);
  /** @param {any} [guarda] */
  const de = (guarda) => ({ onRequest: [app.autenticar], preHandler: [porta.exigirLigado, ...(guarda ? [guarda] : [])] });
  const [ver, configurar, publicar] = [porta.guardas.ver, porta.guardas.configurar, porta.guardas.publicar].map(de);
  /** @param {(request: any, reply: any) => Promise<any>} fn */
  const responder = (fn) => async (/** @type {any} */ request, /** @type {any} */ reply) => {
    try { return await fn(request, reply); } catch (e) {
      if (e instanceof RecusaDoStudio) throw porta.recusa(e.codigo, e.message, null, { especie: e.especie, detalhes: e.detalhes });
      throw e;
    }
  };

  app.get('/studio/definicoes', { ...ver, schema: { querystring: objeto([], {}) } }, responder(async (r) => ({ definicoes: await definicoes.listar(r.contexto) })));
  app.get('/studio/definicoes/:id', { ...ver, schema: { params: COM_ID, querystring: objeto([], {}) } }, responder((r) => definicoes.abrir(r.contexto, r.params.id)));
  app.get('/studio/definicoes/:id/comparar', { ...ver, schema: { params: COM_ID, querystring: objeto([], { de: NUMERO, ate: NUMERO }) } }, responder((r) => definicoes.comparar(r.contexto, { ...r.query, id: r.params.id })));
  app.post('/studio/definicoes/simular', { ...configurar, schema: { body: objeto([], { id: ID, ...NASCER }) } }, responder((r) => definicoes.simular(r.contexto, r.body)));

  app.post('/studio/definicoes', { ...configurar, schema: { body: objeto(['operation_id'], { ...GRAVA, ...NASCER }) } }, responder(async (r, reply) => {
    const feito = await definicoes.criar(r.contexto, r.body);
    return reply.code(feito.repetido ? 200 : 201).send(feito);
  }));
  app.patch('/studio/definicoes/:id', { ...configurar, schema: mudanca(['alteracoes'], { alteracoes: ALTERACOES }) }, responder((r) => definicoes.alterar(r.contexto, { ...r.body, id: r.params.id })));
  app.put('/studio/definicoes/:id/rascunho', { ...configurar, schema: mudanca([], { documento: DOCUMENTO, da_versao: NUMERO }) }, responder((r) => definicoes.trocarRascunho(r.contexto, { ...r.body, id: r.params.id })));
  app.post('/studio/definicoes/:id/publicar', { ...publicar, schema: mudanca(['para'], { para: { type: 'string', enum: ['teste', 'todos'] } }) }, responder((r) => definicoes.publicar(r.contexto, { ...r.body, id: r.params.id })));
  app.put('/studio/definicoes/:id/situacao', { ...publicar, schema: mudanca(['situacao'], { situacao: { type: 'string', enum: ['publicado', 'desativado', 'arquivado'] } }) }, responder((r) => definicoes.mudarSituacao(r.contexto, { ...r.body, id: r.params.id })));
  app.put('/studio/definicoes/:id/acesso', {
    ...publicar, schema: mudanca(['empresas', 'testadores'], { empresas: { type: ['array', 'null'], maxItems: 200, items: ID }, testadores: { type: 'array', maxItems: 200, items: ID } }),
  }, responder((r) => definicoes.definirAcesso(r.contexto, { ...r.body, id: r.params.id })));

  app.get('/studio/disponiveis', {
    ...de(), schema: { querystring: objeto(['empresa_id'], { empresa_id: ID, ambiente: { type: 'string', enum: [...AMBIENTES], default: 'real' } }) },
  }, responder(async (r) => ({ definicoes: await definicoes.disponiveis(r.contexto, r.query) })));
};
