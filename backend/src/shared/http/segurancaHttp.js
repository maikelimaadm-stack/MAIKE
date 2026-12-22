/**
 * Endurecimento HTTP da API: bloqueio de robôs, cabeçalhos de segurança e
 * limite de taxa (gratuito, em memória).
 *
 * ─── Limite de taxa na Vercel (serverless) ─────────────────────────────────
 * O estado do `@fastify/rate-limit` vive na memória da instância. Na Vercel
 * cada instância tem o seu contador e instâncias são recicladas: o limite é um
 * freio contra rajada e força bruta preguiçosa, NÃO uma garantia global.
 * Limite global exato exigiria um armazenamento compartilhado (Redis), que não
 * é gratuito aqui. A defesa de fundo da senha é o custo do scrypt + a época de
 * sessão; o bloqueio persistido por conta existe só no MAIKE Admin.
 *
 * ─── Lançamentos pecuários ─────────────────────────────────────────────────
 * O limite geral é POR SESSÃO (hash do Bearer) e alto: uma fazenda inteira
 * atrás do mesmo IP (4G/Wi-Fi compartilhado) e a sincronização offline em lote
 * não podem ser barradas. Só login/troca de senha têm limite estrito.
 */

import { createHash } from 'node:crypto';
import fastifyRateLimit from '@fastify/rate-limit';

import { AppError } from '../errors/AppError.js';
import { deveBloquearRobo } from './bloqueioRobos.js';

const inteiroEnv = (nome, padrao) => {
  const n = Number.parseInt(process.env[nome] ?? '', 10);
  return Number.isInteger(n) && n > 0 ? n : padrao;
};

/** Rotas que recebem o limite estrito (por IP). Chave: `METODO caminho`. */
export const ROTAS_ESTRITAS = Object.freeze({
  'POST /auth/login': { max: 10, timeWindow: '1 minute' },
  'POST /auth/troca-senha-inicial': { max: 10, timeWindow: '1 minute' },
  // D-PROD-730: confere login e senha do dono, como o login.
  'POST /conta/organizacao/restaurar': { max: 10, timeWindow: '1 minute' },
  // D-PROD-534: confere a senha atual; o mesmo teto da troca inicial.
  'POST /auth/alterar-senha': { max: 10, timeWindow: '1 minute' },
});

/** O MAIKE Admin já limita por conta própria; aqui entra o IP, antes do scrypt. */
const LIMITE_ADMIN = { max: 20, timeWindow: '1 minute' };

const caminhoDe = (request) => String(request.url ?? '').split('?')[0].replace(/\/+$/, '') || '/';

/** Sessão (hash do Bearer) quando houver; senão o IP. Nunca guarda o token. */
const chaveDaRequisicao = (request) => {
  const auth = request.headers?.authorization;
  if (typeof auth === 'string' && auth.length > 20) {
    return `t:${createHash('sha256').update(auth).digest('hex').slice(0, 24)}`;
  }
  return `ip:${request.ip}`;
};

/**
 * Cabeçalhos de segurança de toda resposta (equivalente enxuto do helmet).
 * Vão em `onRequest` (e não `onSend`) para valerem também no fluxo SSE do
 * assistente, que usa `reply.hijack()`.
 * @param {import('fastify').FastifyInstance} app
 */
export const registrarCabecalhosDeSeguranca = (app) => {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cross-Origin-Resource-Policy', 'same-site');
    reply.header('X-Robots-Tag', 'noindex, nofollow, noai, noimageai');
    reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    reply.header('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
    // Resposta da API é por sessão: nada de cache compartilhado. Rotas que
    // precisam de outro valor sobrescrevem com `reply.header` mais adiante.
    if (caminhoDe(request) !== '/health') reply.header('Cache-Control', 'no-store');
  });
};

/**
 * @param {import('fastify').FastifyInstance} app
 */
export const registrarBloqueioDeRobos = (app) => {
  app.addHook('onRequest', async (request) => {
    if (deveBloquearRobo(request)) {
      throw new AppError('ROBOT_BLOCKED', 'acesso automatizado não permitido');
    }
  });
};

/** Rotas do assistente (IA paga): limite estrito por sessão, sem desligar a rota. */
const LIMITE_ASSISTENTE = { max: 10, timeWindow: '1 minute' };
/** Teto por IP nas rotas de login (além do limite por IP+login). */
const LIMITE_LOGIN_IP = { max: 30, timeWindow: '1 minute' };

const loginInformado = (request) =>
  typeof request.body?.login === 'string' ? request.body.login.trim().toLowerCase().slice(0, 120) : '';

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ ativo: boolean, maxGlobal?: number }} opcoes
 */
export const registrarLimiteDeTaxa = async (app, { ativo, maxGlobal }) => {
  if (!ativo) return;
  const globalSessao = maxGlobal ?? inteiroEnv('RATE_LIMIT_SESSAO_POR_MINUTO', 600);
  const globalIp = inteiroEnv('RATE_LIMIT_IP_POR_MINUTO', 300);

  // O onRoute de cá PRECISA vir antes do plugin: o plugin lê `config.rateLimit`
  // no próprio onRoute, e os hooks rodam na ordem de registro.
  app.addHook('onRoute', (rota) => {
    const metodos = Array.isArray(rota.method) ? rota.method : [rota.method];
    for (const metodo of metodos) {
      const chave = `${metodo} ${rota.url}`;
      if (ROTAS_ESTRITAS[chave] || (metodo === 'POST' && rota.url.startsWith('/admin-maike/'))) {
        // Teto por IP no próprio plugin; o par IP+login entra em `preValidation`
        // (o corpo só existe depois do parse, e `onRequest` roda antes dele).
        rota.config = { ...(rota.config ?? {}), rateLimit: { ...LIMITE_LOGIN_IP, keyGenerator: (r) => `login-ip:${chave}:${r.ip}` } };
        const regra = ROTAS_ESTRITAS[chave] ?? LIMITE_ADMIN;
        const porLogin = app.createRateLimit({
          ...regra,
          keyGenerator: (r) => `login:${chave}:${r.ip}:${createHash('sha256').update(loginInformado(r)).digest('hex').slice(0, 12)}`,
        });
        const guarda = async (request) => {
          const r = await porLogin(request);
          if ('isExceeded' in r && r.isExceeded) throw erroDeLimite(r.ttl);
        };
        const atuais = rota.preValidation ? [].concat(rota.preValidation) : [];
        rota.preValidation = [guarda, ...atuais];
      } else if (rota.url.startsWith('/assistente/') && metodo === 'POST') {
        rota.config = { ...(rota.config ?? {}), rateLimit: { ...LIMITE_ASSISTENTE, keyGenerator: chaveDaRequisicao } };
      }
    }
  });

  await app.register(fastifyRateLimit, {
    global: true,
    hook: 'onRequest',
    timeWindow: '1 minute',
    max: (request) => (chaveDaRequisicao(request).startsWith('t:') ? globalSessao : globalIp),
    keyGenerator: chaveDaRequisicao,
    // Health check e preflight nunca são barrados.
    allowList: (request) => request.method === 'OPTIONS' || caminhoDe(request) === '/health',
    errorResponseBuilder: (_request, contexto) => erroDeLimite(contexto.ttl),
  });
};

const erroDeLimite = (ttlMs) =>
  new AppError('RATE_LIMITED', 'muitas requisições; aguarde e tente de novo', {
    details: { retry_after_segundos: Math.ceil(ttlMs / 1000) },
  });
