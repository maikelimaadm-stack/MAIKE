/**
 * Rotas do MAK IA pelo WhatsApp (D-PROD-756). Desligadas sem `MAK_IA_WHATSAPP_MODO` (o aviso responde 404).
 *
 * O aviso da Meta é a única rota sem sessão: quem a autentica é a assinatura do corpo, conferida sobre os bytes que
 * chegaram. O simulador monta o mesmo aviso, assina e entra pela mesma porta.
 */
import { randomUUID } from 'node:crypto';

import { AppError } from '../../shared/errors/AppError.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { TELAS, porTela } from '../../shared/auth/autorizacaoTela.js';
import { exigirAdminTenant } from '../../shared/auth/exigirAdminTenant.js';
import { criarSimulador } from '../../../../compartilhado/interacoes/canais/simulador.js';
import { assinar, assinaturaConfere, responderDesafio } from '../../plataforma/porta/assinaturaMeta.js';
import { ESCOLHAS_DE_AVISO } from './avisosDoCanal.js';
import { configDoCanal, noPiloto } from './canaisConfig.js';
import { custosPorCanal } from './canalCustos.js';
import { receberAviso, tratarFila } from './canalFila.js';
import { continuarDepois } from './segundoPlano.js';
import { acharVinculo, desligarVinculo, escolherAvisos, meusVinculos, pedirCodigo } from './vinculoService.js';
import { redeSimulada } from './whatsappRede.js';

const ROTA_DO_AVISO = '/canais/whatsapp/aviso';
/** Um aviso da Meta traz até mil itens e nunca a mídia. */
const LIMITE_DO_AVISO = 3 * 1024 * 1024;
const naoEncontrada = () => new AppError('CANAL_DESLIGADO', 'rota não encontrada');
const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const SIMULAR_SCHEMA = {
  body: {
    type: 'object', required: ['mensagens'], additionalProperties: false,
    properties: {
      mensagens: {
        type: 'array', minItems: 1, maxItems: 8,
        items: {
          type: 'object', additionalProperties: false,
          properties: {
            texto: { type: 'string', minLength: 1, maxLength: 4096 },
            botao: { type: 'string', minLength: 1, maxLength: 256 },
            arquivo: { type: 'object', required: ['conteudo', 'mime'], additionalProperties: false, properties: { conteudo: { type: 'string', minLength: 4, maxLength: 4_300_000 }, mime: { type: 'string', pattern: '^(image|application|text|audio)/[a-z0-9.+-]{1,80}$' }, nome: { type: 'string', maxLength: 200 } } },
          },
        },
      },
    },
  },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarCanalRoutes = async (app) => {
  // Só nesta rota o corpo chega cru: a assinatura é dos bytes, não do que se entende deles.
  await app.register(async (publica) => {
    publica.removeContentTypeParser('application/json');
    publica.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: LIMITE_DO_AVISO }, (_req, corpo, pronto) => pronto(null, corpo));
    const taxa = { config: { rateLimit: { max: 3000, timeWindow: '1 minute' } } };

    publica.get(ROTA_DO_AVISO, taxa, async (request, reply) => {
      const desafio = responderDesafio(/** @type {any} */ (request.query), configDoCanal()?.senhaDoDesafio);
      if (desafio === null) throw naoEncontrada();
      return reply.type('text/plain').send(desafio);
    });

    publica.post(ROTA_DO_AVISO, { ...taxa, bodyLimit: LIMITE_DO_AVISO }, async (request, reply) => {
      const config = configDoCanal();
      if (!config) throw naoEncontrada();
      if (!assinaturaConfere({ corpo: request.body, assinatura: request.headers['x-hub-signature-256'], segredo: config.segredo })) throw new AppError('CANAL_ASSINATURA_INVALIDA', 'assinatura inválida');
      let aviso;
      try { aviso = JSON.parse(/** @type {Buffer} */ (request.body).toString('utf8')); } catch { throw new AppError('REQUEST_VALIDATION_FAILED', 'corpo inválido'); }
      const { guardadas } = await receberAviso(aviso, { requestId: request.contexto.requestId, log: request.log });
      if ((guardadas || aviso?.object === 'continuar') && config.modo !== 'simulado') continuarDepois(tratarFila(app).then((r) => chamarDeNovo(config, r)), request.log);
      return reply.send({ recebido: true });
    });
  });

  const usarChat = porTela(TELAS.MAK_IA_CHAT, 'visualizar');
  const daPessoa = { onRequest: [app.autenticar], preHandler: [usarChat] };
  app.get('/conta/whatsapp', { onRequest: [app.autenticar] }, async (request) => meusVinculos(request.contexto));
  app.post('/conta/whatsapp/codigo', { ...daPessoa, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request) => pedirCodigo(request.contexto));
  app.delete('/conta/whatsapp/:id', { onRequest: [app.autenticar], schema: { params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } } } }, async (request) => desligarVinculo(request.contexto, /** @type {any} */ (request.params).id));
  app.put('/conta/whatsapp/:id/avisos', { ...daPessoa, schema: { params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } }, body: { type: 'object', required: ['avisos'], additionalProperties: false, properties: { avisos: { type: 'string', enum: [...ESCOLHAS_DE_AVISO] } } } } }, async (request) => escolherAvisos(request.contexto, /** @type {any} */ (request.params).id, /** @type {any} */ (request.body).avisos));
  app.get('/canais/custos', { onRequest: [app.autenticar], schema: { querystring: { type: 'object', additionalProperties: false, properties: { dias: { type: 'integer', minimum: 1, maximum: 90, default: 30 } } } } }, async (request) => custosPorCanal(request.contexto, /** @type {any} */ (request.query).dias));

  /** Conversar como se fosse pelo WhatsApp: só no modo simulado, para quem administra e está no piloto. */
  app.post('/canais/whatsapp/simular', { ...daPessoa, bodyLimit: 4_400_000, schema: SIMULAR_SCHEMA }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    await exigirAdminTenant(request.contexto);
    const config = configDoCanal();
    if (!config || config.modo !== 'simulado' || !noPiloto(config, auth.usuarioId)) throw new AppError('ASSISTENTE_NAO_CONFIGURADO', 'o simulador do WhatsApp não está ligado');
    const usuario = `simulado.${auth.usuarioId}`;
    const inicio = Math.floor(Date.now() / 1000);
    const sim = criarSimulador({ conta: config.conta, usuario, telefone: null, nome: 'Simulador', inicio });
    const avisos = /** @type {any} */ (request.body).mensagens.map((/** @type {any} */ m) => {
      const o = { id: `wamid.simulado-${randomUUID()}`, segundos: 0 };
      if (m.botao) return sim.botao(m.botao, m.texto ?? 'Botão', o);
      if (!m.arquivo) return sim.texto(m.texto ?? '', o);
      const id = `simulada-${randomUUID()}`;
      redeSimulada.midias.set(id, Buffer.from(m.arquivo.conteudo, 'base64'));
      setTimeout(() => redeSimulada.midias.delete(id), 10 * 60_000).unref();
      const forma = m.arquivo.mime.startsWith('image/') ? sim.foto : m.arquivo.mime.startsWith('audio/') ? sim.audio : sim.pdf;
      return forma({ id, mime: m.arquivo.mime, nome: m.arquivo.nome, legenda: m.texto }, o);
    });
    const corpo = Buffer.from(JSON.stringify(sim.juntar(...avisos)));
    const antes = new Set(redeSimulada.saidas.map((s) => s.id));
    const r = await app.inject({ method: 'POST', url: ROTA_DO_AVISO, payload: corpo, headers: { 'content-type': 'application/json', 'x-hub-signature-256': assinar(corpo, config.segredo) } });
    if (r.statusCode !== 200) throw new AppError('ASSISTENTE_INDISPONIVEL', 'o simulador não conseguiu entregar a mensagem');
    const vinculo = await acharVinculo('whatsapp', config.conta, [`usuario:${usuario}`]);
    if (vinculo) await tratarFila(app, { vinculoId: vinculo.id });
    return { ligado: Boolean(vinculo), respostas: redeSimulada.saidas.filter((s) => !antes.has(s.id) && s.corpo.recipient === usuario).map((s) => paraMostrar(s.corpo)) };
  });
};

/** A resposta como a pessoa a veria: o texto e os botões, com o código que o toque devolve. @param {any} c */
const paraMostrar = (c) => {
  if (c.type === 'text') return { texto: c.text.body, botoes: [] };
  if (c.type === 'template') return { texto: `(modelo ${c.template.name}) ${c.template.components[0].parameters.map((/** @type {any} */ p) => p.text).join(' · ')}`, botoes: [] };
  const a = c.interactive.action;
  return { texto: c.interactive.body.text, botoes: a.buttons ? a.buttons.map((/** @type {any} */ b) => ({ codigo: b.reply.id, titulo: b.reply.title })) : a.sections[0].rows.map((/** @type {any} */ l) => ({ codigo: l.id, titulo: l.title })) };
};

/** Sobrou fila e acabou o tempo desta função: chama outra. Sem o endereço configurado, o agendador pega em até 5 minutos. */
const chamarDeNovo = async (/** @type {import('./canaisConfig.js').ConfigDoCanal} */ config, /** @type {any} */ r) => {
  if (!r.falta || !config.endereco) return;
  const corpo = Buffer.from('{"object":"continuar"}');
  await fetch(`${config.endereco}${ROTA_DO_AVISO}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000), headers: { 'content-type': 'application/json', 'x-hub-signature-256': assinar(corpo, config.segredo) }, body: corpo }).catch(() => {});
};
