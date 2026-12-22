/**
 * MAK IA — lançamento pelo chat (D-PROD-596): o "ensaio" de uma rota que grava.
 *
 * Duas peças instaladas na raiz do app ANTES das rotas:
 *  - `onRoute`: guarda o schema (corpo, consulta e parâmetros) de cada rota, para a IA receber o formato EXATO
 *    que a tela manda (`formatoDaRota`). Nada é copiado à mão: muda a rota, muda o formato.
 *  - `preHandler` de ensaio: quando a chamada interna traz o cabeçalho de ensaio com o segredo DESTE processo,
 *    a requisição passa pela autenticação, pela validação do schema e pela GUARDA da rota (D-PROD-597: a guarda
 *    pode depender do corpo, como a chave do Mapa Geral pelo `tipo`) e para antes do handler: nada é gravado.
 *    Serve para conferir o corpo que a IA montou, e a permissão, antes de mostrar o cartão. Só roda guardas
 *    conhecidas (`GUARDAS`, que só leem); rota com outro preHandler não aceita ensaio.
 *
 * O segredo nasce aleatório a cada processo e só existe na memória: quem está fora não consegue mandá-lo, e
 * mesmo que mandasse, o ensaio só PARA a requisição antes de gravar (nunca pula guarda para chegar ao handler).
 */

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';

export const CABECALHO_ENSAIO = 'x-mak-ia-ensaio';
const SEGREDO = randomBytes(32).toString('hex');

/** Só o servidor (chamada interna) conhece o segredo. */
export const segredoDoEnsaio = () => SEGREDO;

/** @type {Map<string, { body?: any, querystring?: any, params?: any }>} */
const FORMATOS = new Map();
/** preHandlers de cada rota (`METODO url`), para o ensaio rodar a guarda. */
const PRE_HANDLERS = new Map();

/** Todas as guardas nomeadas (funções folha de `GUARDAS`): as únicas que o ensaio aceita rodar. */
const GUARDAS_CONHECIDAS = (() => {
  const s = new Set();
  const visitar = (v) => {
    if (typeof v === 'function') s.add(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(visitar);
  };
  visitar(GUARDAS);
  return s;
})();

/** Uma guarda de fora de `GUARDAS` que também só lê e recusa: o ensaio pode rodá-la. @template {Function} T @param {T} guarda @returns {T} */
export const guardaQueSoLe = (guarda) => { GUARDAS_CONHECIDAS.add(guarda); return guarda; };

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
      const chave = `${String(m).toUpperCase()} ${rota.url}`;
      FORMATOS.set(chave, { body: schema.body, querystring: schema.querystring, params: schema.params });
      const pre = rota.preHandler;
      PRE_HANDLERS.set(chave, pre == null ? [] : Array.isArray(pre) ? [...pre] : [pre]);
    }
  });

  app.addHook('preHandler', async (request, reply) => {
    if (!ehEnsaio(request.headers[CABECALHO_ENSAIO])) return undefined;
    // Chegou até aqui: autenticado e com o corpo aceito pelo schema da rota. Roda a guarda (que só lê e lança
    // 403 se a pessoa não pode) e para antes do handler.
    const rota = /** @type {any} */ (request).routeOptions ?? {};
    const guardas = PRE_HANDLERS.get(`${String(request.method).toUpperCase()} ${rota.url}`);
    if (!guardas || !guardas.every((h) => GUARDAS_CONHECIDAS.has(h))) {
      reply.code(409).send({ error: 'Esta rota não aceita ensaio.' });
      return reply;
    }
    for (const guarda of guardas) await guarda(request, reply);
    reply.code(200).send({ ensaio: 'ok' });
    return reply;
  });
};
