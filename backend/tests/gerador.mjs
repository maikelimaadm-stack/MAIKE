/**
 * Sorteio com semente para os testes por propriedade (D-PROD-704). Sem biblioteca: mulberry32, igual em toda máquina.
 *
 * Cada caso tem semente própria, e a falha diz qual é. Para repetir só ele:
 *   SEMENTE=<n> CASOS=1 node --test backend/tests/<arquivo>.test.mjs
 * Para procurar mais fundo: CASOS=20000.
 */
import { test } from 'node:test';

import { Dec } from '../src/modules/financeiro/decimalFinanceiro.js';

const SEMENTE = Number(process.env.SEMENTE ?? 20261221);
const CASOS = Number(process.env.CASOS ?? 1000);

/** @param {number} semente */
export const gerador = (semente) => {
  let a = semente >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(f() * (max - min + 1));
  return {
    int,
    chance: (p) => f() < p,
    um: (lista) => lista[int(0, lista.length - 1)],
    lista: (min, max, item) => Array.from({ length: int(min, max) }, (_, i) => item(i)),
    decimal: (max, casas) => new Dec(int(0, Math.min(max * 10 ** casas, 2 ** 40))).dividedBy(new Dec(10).pow(casas)),
  };
};

const comSemente = (semente, erro) => {
  erro.message = `[SEMENTE=${semente} CASOS=1] ${erro.message}`;
  return erro;
};

/**
 * Um teste que repete `corpo` com sorteios diferentes.
 * @param {string} nome @param {(g: ReturnType<typeof gerador>) => void} corpo
 */
export const paraTodo = (nome, corpo) =>
  test(nome, () => {
    for (let k = 0; k < CASOS; k += 1) {
      const semente = SEMENTE + k;
      try {
        corpo(gerador(semente));
      } catch (erro) {
        throw comSemente(semente, erro);
      }
    }
  });

/**
 * Como `paraTodo`, para corpo assíncrono (com banco): poucos casos por padrão.
 * @param {string} nome @param {number} casos @param {(g: ReturnType<typeof gerador>, semente: number) => Promise<void>} corpo
 */
export const paraAlguns = (nome, casos, corpo) =>
  test(nome, async () => {
    for (let k = 0; k < (process.env.CASOS ? CASOS : casos); k += 1) {
      const semente = SEMENTE + k;
      try {
        await corpo(gerador(semente), semente);
      } catch (erro) {
        throw comSemente(semente, erro);
      }
    }
  });
