/**
 * D-PROD-690 — os erros que aparecem no aparelho da pessoa chegam ao registro do servidor.
 *
 *  POST /erros-do-app   { versao, perfil, erros: [{ tipo, mensagem, origem, rota, vezes, em }] }  →  204
 *
 * Só login. Não grava no banco: cada erro vira UMA linha em `stderr`, no registro que a hospedagem já guarda e
 * agrupa. O corpo é fechado e curto, e tudo passa por `limparTexto` outra vez aqui, mesmo já tendo passado no
 * aparelho: nem e-mail, nem número longo, nem endereço com parâmetro entram no registro.
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';

export const TIPOS_DE_ERRO = Object.freeze(['tela', 'codigo', 'promessa', 'sincronizacao']);
export const MAX_ERROS_POR_ENVIO = 10;

const texto = (maxLength) => ({ type: 'string', maxLength });

const REGISTRAR = {
  body: {
    type: 'object',
    required: ['erros'],
    additionalProperties: false,
    properties: {
      versao: texto(64),
      perfil: { type: 'string', enum: ['web', 'windows', 'android', 'ios'] },
      erros: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_ERROS_POR_ENVIO,
        items: {
          type: 'object',
          required: ['tipo', 'mensagem'],
          additionalProperties: false,
          properties: {
            tipo: { type: 'string', enum: [...TIPOS_DE_ERRO] },
            mensagem: texto(300),
            origem: texto(400),
            rota: texto(120),
            vezes: { type: 'integer', minimum: 1, maximum: 100000 },
            em: texto(40),
          },
        },
      },
    },
  },
};

/**
 * Tira do texto o que pode ser dado de alguém (e-mail, número de 5 dígitos ou mais, parâmetros de endereço) e as
 * quebras de linha, que abririam uma linha falsa no registro.
 * @param {unknown} valor @param {number} max
 */
export const limparTexto = (valor, max) =>
  String(valor ?? '')
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/[^\s@]+@[^\s@]+/g, '[e-mail]')
    .replace(/[?#][^\s)]*/g, '')
    .replace(/\d(?:[\d.\-/]*\d){4,}/g, '[número]')
    .trim()
    .slice(0, max);

/**
 * @param {any} corpo
 * @param {{ clienteId: string, requestId?: string|null }} quem
 * @returns {Record<string, unknown>[]}
 */
export const linhasDoRegistro = (corpo, { clienteId, requestId = null }) =>
  corpo.erros.map((/** @type {any} */ e) => ({
    evento: 'erro_do_app',
    tipo: e.tipo,
    mensagem: limparTexto(e.mensagem, 300),
    origem: limparTexto(e.origem, 400) || null,
    rota: limparTexto(e.rota, 120) || null,
    vezes: e.vezes ?? 1,
    em: limparInstante(e.em),
    versao: limparVersao(corpo.versao),
    perfil: corpo.perfil ?? null,
    cliente_id: clienteId,
    request_id: requestId,
  }));

/** Só um instante de verdade; qualquer outra coisa vira nulo. @param {unknown} valor */
const limparInstante = (valor) => (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(valor) ? valor : null);
/** A versão publicada é o código do commit. @param {unknown} valor */
const limparVersao = (valor) => (typeof valor === 'string' && /^[\w.-]{1,64}$/.test(valor) ? valor : null);

/** @param {import('fastify').FastifyInstance} app */
export const registrarErroDoAppRoutes = async (app) => {
  app.post(
    '/erros-do-app',
    { onRequest: [app.autenticar], schema: REGISTRAR, bodyLimit: 16 * 1024, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const auth = exigirAuthContext(request.contexto.auth);
      for (const linha of linhasDoRegistro(request.body, { clienteId: auth.clienteId, requestId: request.contexto.requestId })) {
        // `stderr` de propósito: a hospedagem separa e agrupa como erro o que sai por aqui.
        console.error(JSON.stringify(linha));
      }
      return reply.code(204).send();
    },
  );
};
