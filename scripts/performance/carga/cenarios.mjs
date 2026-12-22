/**
 * Regras puras da carga sintética (D-PROD-701): os cenários e a trava de ambiente. Sem banco, sem Prisma, sem arquivo.
 *
 * A trava é a do benchGuard (opt-in, só servidor local, nenhum alias apontando para outro lugar) com uma exigência a
 * mais: o nome do banco tem de ter "perf". A carga enche o banco e a medição cria usuário; um banco de teste comum, da
 * suíte, não serve.
 */

import { validarAmbienteBench } from '../benchGuard.mjs';

/**
 * `clientes`, `fazendas` (no total), `cabecas`, `usuarios` e `movimentacoes`. O "longo" é um cliente só com três anos de
 * histórico pesado por fazenda: as leituras são por cliente e fazenda, então é o volume POR FAZENDA que dói.
 */
export const CENARIOS = Object.freeze({
  pequeno: Object.freeze({ clientes: 1, fazendas: 3, cabecas: 5_000, usuarios: 10, movimentacoes: 10_000 }),
  medio: Object.freeze({ clientes: 10, fazendas: 50, cabecas: 100_000, usuarios: 200, movimentacoes: 500_000 }),
  longo: Object.freeze({ clientes: 1, fazendas: 5, cabecas: 50_000, usuarios: 100, movimentacoes: 500_000 }),
  grande: Object.freeze({ clientes: 100, fazendas: 500, cabecas: 1_000_000, usuarios: 2_000, movimentacoes: 5_000_000 }),
});

/** Os arquivos do gerador, na ordem. */
export const ARQUIVOS_SQL = Object.freeze([
  '00-preparo.sql',
  '01-cadastros.sql',
  '02-rebanho.sql',
  '03-estoque.sql',
  '04-financeiro.sql',
  '05-atividades.sql',
  '06-auditoria.sql',
]);

/**
 * @param {Record<string, string|undefined>} env
 * @returns {ReturnType<typeof validarAmbienteBench>}
 */
export const validarAmbienteCarga = (env) => {
  const r = validarAmbienteBench(env);
  if (!r.ok) return r;
  if (!/perf/i.test(r.banco)) return { ok: false, motivo: `banco "${r.banco}" não tem "perf" no nome.` };
  return r;
};

/** As variáveis do psql para um cenário; `null` se o nome não existe. @param {string|undefined} nome */
export const variaveisDoCenario = (nome) => {
  const c = Object.hasOwn(CENARIOS, nome ?? '') ? CENARIOS[/** @type {keyof typeof CENARIOS} */ (nome)] : null;
  if (!c) return null;
  return [`n_cli=${c.clientes}`, `n_emp=${c.fazendas}`, `n_cab=${c.cabecas}`, `n_usr=${c.usuarios}`, `n_mov=${c.movimentacoes}`];
};

/** Percentil pelo posto mais próximo. @param {number[]} valores @param {number} p */
export const percentil = (valores, p) => {
  if (!valores.length) return null;
  const o = [...valores].sort((a, b) => a - b);
  return o[Math.min(o.length - 1, Math.ceil((p / 100) * o.length) - 1)];
};

/** @param {number[]} valores */
export const mediana = (valores) => percentil(valores, 50);

/** Duas casas. @param {number|null} n */
export const r2 = (n) => (n === null || n === undefined ? null : Math.round(n * 100) / 100);
