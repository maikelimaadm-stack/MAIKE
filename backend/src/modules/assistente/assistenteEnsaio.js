/**
 * MAK IA — lançamento pelo chat (D-PROD-596): o "ensaio" de uma rota que grava.
 *
 * Duas peças instaladas na raiz do app ANTES das rotas:
 *  - `onRoute`: guarda o schema (corpo, consulta e parâmetros) de cada rota, para a IA receber o formato EXATO
 *    que a tela manda (`formatoDaRota`). Nada é copiado à mão: muda a rota, muda o formato.
 *  - `preHandler` de ensaio: quando a chamada interna traz o cabeçalho de ensaio com o segredo DESTE processo,
 *    a requisição para logo depois da autenticação e da validação do schema da rota, antes da guarda e do
 *    handler: nada é gravado. Serve para conferir o corpo que a IA montou antes de mostrar o cartão.
 *
 * O segredo nasce aleatório a cada processo e só existe na memória: quem está fora não consegue mandá-lo, e
 * mesmo que mandasse, o ensaio só PARA a requisição antes de gravar (nunca pula guarda para chegar ao handler).
 */

import { randomBytes, timingSafeEqual } from 'node:crypto';

export const CABECALHO_ENSAIO = 'x-mak-ia-ensaio';
const SEGREDO = randomBytes(32).toString('hex');

/** Só o servidor (chamada interna) conhece o segredo. */
export const segredoDoEnsaio = () => SEGREDO;

/** @type {Map<string, { body?: any, querystring?: any, params?: any }>} */
const FORMATOS = new Map();

/** @param {string} metodo @param {string} url */
export const formatoDaRota = (metodo, url) => FORMATOS.get(`${metodo.toUpperCase()} ${url}`) ?? null;

/** @param {unknown} valor */
const ehEnsaio = (valor) => {
  if (typeof valor !== 'string' || valor.length !== SEGREDO.length) return false;
  return timingSafeEqual(Buffer.from(valor), Buffer.from(SEGREDO));
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarEnsaioDeLancamento = (app) => {
  app.addHook('onRoute', (rota) => {
    const metodos = Array.isArray(rota.method) ? rota.method : [rota.method];
    const schema = /** @type {any} */ (rota.schema) ?? {};
    for (const m of metodos) {
      if (m === 'HEAD' || m === 'OPTIONS') continue;
      FORMATOS.set(`${String(m).toUpperCase()} ${rota.url}`, { body: schema.body, querystring: schema.querystring, params: schema.params });
    }
  });

  app.addHook('preHandler', async (request, reply) => {
    if (!ehEnsaio(request.headers[CABECALHO_ENSAIO])) return undefined;
    // Chegou até aqui: autenticado e com o corpo aceito pelo schema da rota. Para antes da guarda e do handler.
    reply.code(200).send({ ensaio: 'ok' });
    return reply;
  });
};
