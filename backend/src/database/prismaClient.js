/**
 * Porta única para o Prisma.
 *
 * Ninguém instancia `PrismaClient` fora daqui. O cliente é criado sob demanda e
 * reaproveitado — abrir uma conexão por módulo esgota o pool do PostgreSQL, que
 * é o defeito clássico dessa camada.
 *
 * D-PROD-607 — ensaio desfeito: `emEnsaioDesfeito(fn)` roda `fn` dentro de UMA
 * transação que sempre volta atrás no fim. Enquanto ela roda, quem pede o
 * cliente nesta porta (no mesmo contexto assíncrono) usa essa transação, e o
 * `$transaction` de quem está dentro vira só "continue nela". Serve para o chat
 * do MAK IA rodar a rota REAL de um lançamento (guarda, validador e gravação) e
 * saber se ela passa, sem gravar nada. Fora do ensaio o cliente é o de sempre.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

import { PrismaClient } from '@prisma/client';

import { env } from '../config/env.js';

/**
 * D-PROD-748: os campos a mais dos cadastros podem ser restritos a algumas pessoas. A coluna não sai em consulta nenhuma
 * que não a peça pelo nome, e só `plataforma/porta/camposExtras.js` pede: estoque, financeiro e listas nem a veem.
 */
const SEM_OS_EXTRAS = Object.freeze({
  produto: { extras: true }, bemPatrimonial: { extras: true }, fornecedor: { extras: true }, setor: { extras: true }, localEstoque: { extras: true },
  entradaAnimais: { extras: true }, apontamentoAtividade: { extras: true }, abastecimentoBem: { extras: true },
});

/** @type {PrismaClient | null} */
let clientePrisma = null;
/** @type {any} */
let porta = null;

/** @type {AsyncLocalStorage<{ tx: any }>} */
const ensaio = new AsyncLocalStorage();

/** Dentro do ensaio, o `$transaction` de quem chama só continua na transação do ensaio (que volta atrás). */
const transacaoDoEnsaio = (/** @type {any} */ dentro) => async (/** @type {any} */ arg) => {
  if (typeof arg === 'function') return arg(dentro);
  const resultados = [];
  for (const p of Array.isArray(arg) ? arg : []) resultados.push(await p);
  return resultados;
};

/** @param {PrismaClient} real */
const criarPorta = (real) => {
  /** @type {any} */
  const p = new Proxy(real, {
    get(alvo, prop) {
      const tx = ensaio.getStore()?.tx;
      if (tx) {
        if (prop === '$transaction') return transacaoDoEnsaio(p);
        if (prop === '$connect' || prop === '$disconnect') return async () => {};
        const v = Reflect.get(tx, prop, tx);
        return typeof v === 'function' ? v.bind(tx) : v;
      }
      const v = Reflect.get(alvo, prop, alvo);
      return typeof v === 'function' ? v.bind(alvo) : v;
    },
  });
  return p;
};

/** @returns {PrismaClient} */
export const getPrismaClient = () => {
  if (porta) return porta;

  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL ausente: o backend não sobe sem banco configurado.');
  }

  clientePrisma = /** @type {any} */ (new PrismaClient({
    datasources: { db: { url: env.databaseUrl } },
    log: env.nodeEnv === 'development' ? ['error', 'warn'] : ['error'],
    omit: SEM_OS_EXTRAS,
  }));
  porta = criarPorta(clientePrisma);

  return porta;
};

class Desfeito extends Error {
  /** @param {unknown} valor */
  constructor(valor) {
    super('ensaio desfeito');
    this.valor = valor;
  }
}

/** Está dentro de um ensaio desfeito? */
export const emEnsaio = () => Boolean(ensaio.getStore());

/**
 * Roda `fn` numa transação que SEMPRE volta atrás e devolve o que `fn` devolveu (ou lança o erro dela).
 * Nada do que `fn` gravar pelo Prisma fica no banco.
 * @template T
 * @param {() => Promise<T>} fn
 * @param {{ maxWait?: number, timeout?: number }} [prazos]
 * @returns {Promise<T>}
 */
export const emEnsaioDesfeito = async (fn, prazos = {}) => {
  if (ensaio.getStore()) throw new Error('ensaio dentro de ensaio');
  getPrismaClient();
  const real = /** @type {PrismaClient} */ (clientePrisma);
  try {
    await real.$transaction(async (tx) => {
      const valor = await ensaio.run({ tx }, fn);
      throw new Desfeito(valor);
    }, { maxWait: prazos.maxWait ?? 5000, timeout: prazos.timeout ?? 30000 });
  } catch (e) {
    if (e instanceof Desfeito) return /** @type {T} */ (e.valor);
    throw e;
  }
  throw new Error('ensaio não voltou atrás');
};

export const closePrismaClient = async () => {
  if (!clientePrisma) return;
  const cliente = clientePrisma;
  clientePrisma = null;
  porta = null;
  await cliente.$disconnect();
};
