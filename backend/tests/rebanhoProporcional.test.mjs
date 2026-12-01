/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — a regra do PROPORCIONAL (puro, sem banco).
 * Plano: docs/engineering/REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md, seção 2.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { compararOrigens, repartirProporcional } from '../src/modules/rebanhoLedger/proporcional.js';

const qtd = (r) => r.map((p) => p.quantidade);
const porId = (r) => Object.fromEntries(r.map((p) => [p.origem_id, p.quantidade]));
const codigoDe = (fn) => {
  try {
    fn();
  } catch (e) {
    return /** @type {any} */ (e).codigo;
  }
  return null;
};

/** Gerador com semente fixa (mulberry32): o mesmo sorteio em toda execução. */
const sorteador = (semente) => {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

describe('proporcional — o exemplo do plano', () => {
  test('100 da compra A, 50 da compra B e 1 nascimento; tirar 10 → 7 / 3 / 0', () => {
    const r = repartirProporcional([
      { origem_id: 'A', saldo: 100, data_entrada: '2026-01-10', numero_entrada: '1' },
      { origem_id: 'B', saldo: 50, data_entrada: '2026-02-10', numero_entrada: '2' },
      { origem_id: 'N', saldo: 1, data_entrada: '2026-03-10', numero_entrada: '3' },
    ], 10);
    assert.deepEqual(porId(r), { A: 7, B: 3, N: 0 });
    assert.deepEqual(r.map((p) => p.origem_id), ['A', 'B', 'N'], 'na ordem de desempate (mais antiga primeiro)');
    assert.deepEqual(r.map((p) => p.saldo), [100, 50, 1]);
  });

  test('a ordem de entrada não muda o resultado', () => {
    const r = repartirProporcional([
      { origem_id: 'N', saldo: 1, data_entrada: '2026-03-10' },
      { origem_id: 'B', saldo: 50, data_entrada: '2026-02-10' },
      { origem_id: 'A', saldo: 100, data_entrada: '2026-01-10' },
    ], 10);
    assert.deepEqual(porId(r), { A: 7, B: 3, N: 0 });
  });
});

describe('proporcional — casos-limite', () => {
  test('uma origem só: tira tudo dela', () => {
    assert.deepEqual(qtd(repartirProporcional([{ origem_id: 'A', saldo: 30 }], 7)), [7]);
  });

  test('Q = S: cada origem sai inteira', () => {
    assert.deepEqual(porId(repartirProporcional([{ origem_id: 'A', saldo: 3 }, { origem_id: 'B', saldo: 5 }, { origem_id: 'C', saldo: 1 }], 9)), { A: 3, B: 5, C: 1 });
  });

  test('saldo 1 em todas e Q = 1: a mais antiga', () => {
    const r = repartirProporcional([
      { origem_id: 'z', saldo: 1, data_entrada: '2026-05-01' },
      { origem_id: 'a', saldo: 1, data_entrada: '2026-04-01' },
      { origem_id: 'm', saldo: 1, data_entrada: '2026-06-01' },
    ], 1);
    assert.deepEqual(porId(r), { a: 1, z: 0, m: 0 });
  });

  test('todas iguais: o resto vai na ordem de desempate', () => {
    // 3 origens com 10; tirar 4 → cotas 1,33 cada; floors 1/1/1, resto 1 → a mais antiga.
    const r = repartirProporcional([
      { origem_id: 'c', saldo: 10, data_entrada: '2026-03-01' },
      { origem_id: 'b', saldo: 10, data_entrada: '2026-02-01' },
      { origem_id: 'a', saldo: 10, data_entrada: '2026-01-01' },
    ], 4);
    assert.deepEqual(porId(r), { a: 2, b: 1, c: 1 });
  });

  test('desempate: sem data vai por último', () => {
    const r = repartirProporcional([{ origem_id: 'a', saldo: 1, data_entrada: null }, { origem_id: 'b', saldo: 1, data_entrada: '2026-09-01' }], 1);
    assert.deepEqual(porId(r), { a: 0, b: 1 });
  });

  test('desempate: mesma data → numero_entrada como número quando só dígitos (9 antes de 10)', () => {
    const r = repartirProporcional([
      { origem_id: 'x', saldo: 1, data_entrada: '2026-01-01', numero_entrada: '10' },
      { origem_id: 'y', saldo: 1, data_entrada: '2026-01-01', numero_entrada: '9' },
    ], 1);
    assert.deepEqual(porId(r), { x: 0, y: 1 });
  });

  test('desempate: número antes de texto, texto pela ordem, sem número por último, depois o id', () => {
    const base = { saldo: 1, data_entrada: '2026-01-01' };
    const ordem = [
      { ...base, origem_id: 'k5', numero_entrada: 'ZZ' },
      { ...base, origem_id: 'k4', numero_entrada: null },
      { ...base, origem_id: 'k3', numero_entrada: 'AB' },
      { ...base, origem_id: 'k2', numero_entrada: '007' },
      { ...base, origem_id: 'k1', numero_entrada: 12 },
      { ...base, origem_id: 'k0', numero_entrada: null },
    ].sort(compararOrigens).map((o) => o.origem_id);
    assert.deepEqual(ordem, ['k2', 'k1', 'k3', 'k5', 'k0', 'k4']);
  });

  test('data em Date ou texto com hora vale o mesmo dia', () => {
    const r = repartirProporcional([
      { origem_id: 'b', saldo: 1, data_entrada: new Date('2026-01-01T00:00:00Z') },
      { origem_id: 'a', saldo: 1, data_entrada: '2026-01-01T15:00:00.000Z' },
    ], 1);
    assert.deepEqual(porId(r), { a: 1, b: 0 }, 'mesmo dia, sem número: decide o id');
  });

  test('origem com saldo 0 fica de fora', () => {
    const r = repartirProporcional([{ origem_id: 'a', saldo: 0 }, { origem_id: 'b', saldo: 4 }], 2);
    assert.deepEqual(r.map((p) => p.origem_id), ['b']);
    assert.deepEqual(qtd(r), [2]);
  });

  test('Q > S → PROPORCIONAL_SALDO_INSUFICIENTE', () => {
    assert.equal(codigoDe(() => repartirProporcional([{ origem_id: 'a', saldo: 3 }], 4)), 'PROPORCIONAL_SALDO_INSUFICIENTE');
    assert.equal(codigoDe(() => repartirProporcional([], 1)), 'PROPORCIONAL_SALDO_INSUFICIENTE');
  });

  test('Q ≤ 0 ou não inteiro → PROPORCIONAL_QUANTIDADE_INVALIDA', () => {
    for (const q of [0, -1, 1.5, Number.NaN, /** @type {any} */ ('3')]) {
      assert.equal(codigoDe(() => repartirProporcional([{ origem_id: 'a', saldo: 3 }], q)), 'PROPORCIONAL_QUANTIDADE_INVALIDA', String(q));
    }
  });

  test('saldo negativo/não inteiro → PROPORCIONAL_SALDO_INVALIDO; origem repetida → PROPORCIONAL_ORIGEM_REPETIDA', () => {
    assert.equal(codigoDe(() => repartirProporcional([{ origem_id: 'a', saldo: -1 }], 1)), 'PROPORCIONAL_SALDO_INVALIDO');
    assert.equal(codigoDe(() => repartirProporcional([{ origem_id: 'a', saldo: 1.5 }], 1)), 'PROPORCIONAL_SALDO_INVALIDO');
    assert.equal(codigoDe(() => repartirProporcional([{ origem_id: 'a', saldo: 1 }, { origem_id: 'a', saldo: 2 }], 1)), 'PROPORCIONAL_ORIGEM_REPETIDA');
  });

  test('números grandes ficam exatos (só inteiros)', () => {
    const r = repartirProporcional([{ origem_id: 'a', saldo: 999_999 }, { origem_id: 'b', saldo: 1 }, { origem_id: 'c', saldo: 333_333 }], 1_000_000);
    assert.equal(r.reduce((t, p) => t + p.quantidade, 0), 1_000_000);
    for (const p of r) assert.ok(p.quantidade <= p.saldo);
  });
});

describe('proporcional — 1000 casos sorteados (semente fixa)', () => {
  test('a soma fecha em Q, ninguém passa do próprio saldo, cada parte fica a menos de 1 da cota exata e o resultado é determinístico', () => {
    const rnd = sorteador(20261202);
    for (let caso = 0; caso < 1000; caso += 1) {
      const n = 1 + Math.floor(rnd() * 8);
      const origens = Array.from({ length: n }, (_, i) => ({
        origem_id: `o${caso}-${i}`,
        saldo: Math.floor(rnd() * 4) === 0 ? 0 : 1 + Math.floor(rnd() * 300),
        data_entrada: rnd() < 0.15 ? null : `2026-0${1 + Math.floor(rnd() * 9)}-1${Math.floor(rnd() * 9)}`,
        numero_entrada: rnd() < 0.1 ? null : String(1 + Math.floor(rnd() * 40)),
      }));
      const total = origens.reduce((t, o) => t + o.saldo, 0);
      if (!total) continue;
      const q = 1 + Math.floor(rnd() * total);
      const r = repartirProporcional(origens, q);
      assert.equal(r.reduce((t, p) => t + p.quantidade, 0), q, `caso ${caso}: soma`);
      for (const p of r) {
        assert.ok(p.quantidade >= 0 && p.quantidade <= p.saldo, `caso ${caso}: ${p.origem_id} passou do saldo`);
        // |parte − cota exata| < 1  ⇔  |parte × S − Q × s| < S
        assert.ok(Math.abs(p.quantidade * total - q * p.saldo) < total, `caso ${caso}: ${p.origem_id} longe da cota`);
      }
      assert.deepEqual(repartirProporcional([...origens].reverse(), q), r, `caso ${caso}: a ordem de entrada não muda nada`);
    }
  });
});
