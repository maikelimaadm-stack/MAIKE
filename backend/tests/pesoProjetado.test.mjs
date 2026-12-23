/**
 * D-PROD-198 — motor do peso projetado (puro, sem banco).
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ganhoNoPeriodo, diaQueAtinge, criarProjetor, gmdDoDia, somarDias } from '../src/modules/rebanhoLedger/pesoProjetado.js';

const curva = (gmd) => Object.fromEntries(['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'].map((m, i) => [`gmd_${m}`, Array.isArray(gmd) ? gmd[i] : gmd]));
const PASTO = curva(0.5);
const CONF = curva(1.5);
const MESES = curva([0.65, 0.65, 0.6, 0.5, 0.35, 0.25, 0.2, 0.2, 0.25, 0.4, 0.55, 0.65]);

describe('ganho no período', () => {
  test('soma o GMD de cada dia depois da base, mês a mês', () => {
    // 15/11 → 30/11: 15 dias × 0,55 = 8,25
    assert.equal(Number(ganhoNoPeriodo(MESES, '2026-11-15', '2026-11-30').toFixed(4)), 8.25);
    // 15/11 → 31/12: + 31 × 0,65 = 28,4
    assert.equal(Number(ganhoNoPeriodo(MESES, '2026-11-15', '2026-12-31').toFixed(4)), 28.4);
    // ano bissexto: fevereiro de 2028 tem 29 dias
    assert.equal(Number(ganhoNoPeriodo(PASTO, '2028-01-31', '2028-02-29').toFixed(4)), 14.5);
    assert.equal(ganhoNoPeriodo(PASTO, '2026-11-15', '2026-11-15'), 0);
    assert.equal(ganhoNoPeriodo(null, '2026-11-01', '2026-12-01'), 0);
    assert.equal(gmdDoDia(MESES, '2026-07-10'), 0.2);
  });

  test('dia em que atinge o objetivo', () => {
    assert.equal(diaQueAtinge(PASTO, '2026-01-01', 400, 410), '2026-01-21');
    assert.equal(diaQueAtinge(PASTO, '2026-01-01', 420, 410), '2026-01-01');
    assert.equal(diaQueAtinge(curva(0), '2026-01-01', 400, 410), null);
    assert.equal(diaQueAtinge(PASTO, '2026-01-01', 400, null), null);
  });
});

const ev = (id, tipo, dia, ordem, dados = {}) => [id, { id, tipo, dia, registrado_em: `2026-01-01T00:00:0${ordem}.000Z`, dados }];

describe('projetor', () => {
  test('pasto → confinamento: a base derivada usa o projetado da origem no dia da mudança', () => {
    // Posição P (BOI PASTO) pesou 400 kg em 01/03 com 10 cabeças. Em 31/03 as 10 mudam de
    // categoria para C (BOI CONFINAMENTO); o ledger grava em C o peso REGISTRADO de P (400).
    const eventos = new Map([
      ev('e1', 'PESAGEM', '2026-03-01', 1),
      ev('e0', 'ENTRADA', '2026-02-01', 0),
      ev('e2', 'MUDANCA_CATEGORIA', '2026-03-31', 2, { pesos_derivados: [{ destino_posicao_id: 'C', entradas: [{ q: 10, posicao_id: 'P', peso_informado: null }] }] }),
    ]);
    const projetor = criarProjetor({
      posicoes: new Map([['P', { categoria_manejo_id: 'pasto' }], ['C', { categoria_manejo_id: 'conf' }]]),
      categorias: new Map([['pasto', { curva: PASTO, peso_objetivo_kg: null }], ['conf', { curva: CONF, peso_objetivo_kg: 540 }]]),
      eventos,
      pesos: [
        { posicao_id: 'P', evento_id: 'e0', dia: '2026-02-01', peso: 380, medido: true },
        { posicao_id: 'P', evento_id: 'e1', dia: '2026-03-01', peso: 400, medido: true },
        { posicao_id: 'C', evento_id: 'e2', dia: '2026-03-31', peso: 400, medido: false },
      ],
      partidas: [
        { posicao_id: 'P', evento_id: 'e0', dia: '2026-02-01', delta: 10 },
        { posicao_id: 'P', evento_id: 'e2', dia: '2026-03-31', delta: -10 },
        { posicao_id: 'C', evento_id: 'e2', dia: '2026-03-31', delta: 10 },
      ],
    });
    const r = projetor.resumo('C', '2026-05-30');
    // 400 + 30 × 0,5 (pasto, 02/03..31/03) = 415; + 60 × 1,5 (confinamento, 01/04..30/05) = 505
    assert.equal(r.base.peso_kg, 415);
    assert.equal(r.base.peso_gravado_kg, 400);
    assert.equal(r.base.derivado, true);
    assert.equal(r.base.tipo, 'MUDANCA_CATEGORIA');
    assert.equal(r.peso_kg, 505);
    assert.equal(r.arroba, 16.83);
    assert.equal(r.gmd_hoje_kg, 1.5);
    assert.equal(r.peso_objetivo_kg, 540);
    assert.equal(r.falta_kg, 35);
    assert.equal(r.data_prevista_objetivo, somarDias('2026-05-30', 24)); // 35 ÷ 1,5 → 24 dias
    assert.equal(r.projecao_mensal.length, 12);
    assert.equal(r.projecao_mensal[0].dia, '2026-05-31');
    assert.equal(r.projecao_mensal[0].peso_kg, 506.5);
  });

  test('pesado × previsto: a última pesagem comparada com o projetado logo antes dela', () => {
    const projetor = criarProjetor({
      posicoes: new Map([['L', { categoria_manejo_id: 'g' }]]),
      categorias: new Map([['g', { curva: MESES, peso_objetivo_kg: null }]]),
      eventos: new Map([ev('a', 'ENTRADA', '2026-11-15', 0), ev('b', 'PESAGEM', '2027-02-10', 1)]),
      pesos: [
        { posicao_id: 'L', evento_id: 'a', dia: '2026-11-15', peso: 280, medido: true },
        { posicao_id: 'L', evento_id: 'b', dia: '2027-02-10', peso: 330, medido: true },
      ],
      partidas: [{ posicao_id: 'L', evento_id: 'a', dia: '2026-11-15', delta: 50 }],
    });
    const r = projetor.resumo('L', '2027-02-11');
    // previsto em 10/02: 280 + 15×0,55 + 31×0,65 + 31×0,65 + 10×0,65 = 335,05
    assert.equal(r.ultima_pesagem.previsto_kg, 335.05);
    assert.equal(r.ultima_pesagem.peso_kg, 330);
    assert.equal(r.ultima_pesagem.percentual_do_previsto, 98.49);
    // hoje: base é a pesagem (330) + 1 dia × 0,65
    assert.equal(r.base.tipo, 'PESAGEM');
    assert.equal(r.peso_kg, 330.65);
  });

  test('sem peso → indisponível; sem curva → projeta sem ganho e avisa', () => {
    const projetor = criarProjetor({
      posicoes: new Map([['A', { categoria_manejo_id: null }], ['B', { categoria_manejo_id: null }]]),
      categorias: new Map(),
      eventos: new Map([ev('x', 'ENTRADA', '2026-11-01', 0)]),
      pesos: [{ posicao_id: 'B', evento_id: 'x', dia: '2026-11-01', peso: 300, medido: true }],
      partidas: [],
    });
    assert.deepEqual(projetor.resumo('A', '2026-11-14'), { disponivel: false, motivo: 'sem_peso', sem_curva: true, peso_objetivo_kg: null });
    const b = projetor.resumo('B', '2026-11-14');
    assert.equal(b.peso_kg, 300);
    assert.equal(b.sem_curva, true);
  });

  test('origem com peso desconhecido: a base derivada cai para o peso gravado (nunca inventa)', () => {
    const projetor = criarProjetor({
      posicoes: new Map([['P', { categoria_manejo_id: 'g' }], ['D', { categoria_manejo_id: 'g' }]]),
      categorias: new Map([['g', { curva: PASTO, peso_objetivo_kg: null }]]),
      eventos: new Map([ev('t', 'TRANSFERENCIA', '2026-11-10', 0, { pesos_derivados: [{ destino_posicao_id: 'D', entradas: [{ q: 5, posicao_id: 'P', peso_informado: null }] }] })]),
      pesos: [{ posicao_id: 'D', evento_id: 't', dia: '2026-11-10', peso: 350, medido: false }],
      partidas: [],
    });
    const r = projetor.resumo('D', '2026-11-12');
    assert.equal(r.base.peso_kg, 350);
    assert.equal(r.base.derivado, false);
    assert.equal(r.peso_kg, 351);
  });

  test('revisão: nascimento com peso informado num destino que já tinha bezerros — recalcula com o projetado dos que já estavam (medido não impede)', () => {
    const BEZ = curva(0.8);
    const projetor = criarProjetor({
      posicoes: new Map([['N', { categoria_manejo_id: 'b' }]]),
      categorias: new Map([['b', { curva: BEZ, peso_objetivo_kg: null }]]),
      eventos: new Map([
        ev('n1', 'NASCIMENTO', '2027-01-01', 0, { pesos_derivados: [{ destino_posicao_id: 'N', entradas: [{ q: 10, posicao_id: null, peso_informado: 35 }] }] }),
        ev('n2', 'NASCIMENTO', '2027-03-02', 1, { pesos_derivados: [{ destino_posicao_id: 'N', entradas: [{ q: 10, posicao_id: null, peso_informado: 35 }] }] }),
      ]),
      pesos: [
        { posicao_id: 'N', evento_id: 'n1', dia: '2027-01-01', peso: 35, medido: true },
        { posicao_id: 'N', evento_id: 'n2', dia: '2027-03-02', peso: 35, medido: true },
      ],
      partidas: [
        { posicao_id: 'N', evento_id: 'n1', dia: '2027-01-01', delta: 10 },
        { posicao_id: 'N', evento_id: 'n2', dia: '2027-03-02', delta: 10 },
      ],
    });
    // os 10 primeiros: 35 + 60 dias × 0,8 = 83; com os 10 novos de 35 → (830 + 350) ÷ 20 = 59
    assert.equal(projetor.resumo('N', '2027-03-02').peso_kg, 59);
  });

  test('revisão: rodízio longo (120 transferências desde a pesagem) não trunca — sem limite de profundidade', () => {
    const n = 120;
    const posicoes = new Map();
    const eventos = new Map([ev('p0', 'PESAGEM', '2027-01-01', 0)]);
    const pesos = [{ posicao_id: 'P0', evento_id: 'p0', dia: '2027-01-01', peso: 300, medido: true }];
    const partidas = [{ posicao_id: 'P0', evento_id: 'p0', dia: '2027-01-01', delta: 5 }];
    posicoes.set('P0', { categoria_manejo_id: 'g' });
    for (let i = 1; i <= n; i += 1) {
      const dia = somarDias('2027-01-01', i);
      const id = `t${i}`;
      eventos.set(id, { id, tipo: 'TRANSFERENCIA', dia, registrado_em: `2027-01-01T00:00:00.${String(i).padStart(3, '0')}Z`, dados: { pesos_derivados: [{ destino_posicao_id: `P${i}`, entradas: [{ q: 5, posicao_id: `P${i - 1}`, peso_informado: null }] }] } });
      posicoes.set(`P${i}`, { categoria_manejo_id: 'g' });
      pesos.push({ posicao_id: `P${i}`, evento_id: id, dia, peso: 300, medido: false });
      partidas.push({ posicao_id: `P${i - 1}`, evento_id: id, dia, delta: -5 }, { posicao_id: `P${i}`, evento_id: id, dia, delta: 5 });
    }
    const projetor = criarProjetor({ posicoes, categorias: new Map([['g', { curva: PASTO, peso_objetivo_kg: null }]]), eventos, pesos, partidas });
    // 300 + 120 dias × 0,5 = 360, mesmo com 120 transferências encadeadas
    assert.equal(projetor.resumo(`P${n}`, somarDias('2027-01-01', n)).peso_kg, 360);
  });

  test('revisão: duas observações no MESMO fato — vale a última gravada (createdAt, id), como no núcleo, em qualquer ordem de leitura', () => {
    const base = {
      posicoes: new Map([['A', { categoria_manejo_id: 'g' }]]),
      categorias: new Map([['g', { curva: curva(0), peso_objetivo_kg: null }]]),
      eventos: new Map([ev('ab', 'SALDO_ABERTURA', '2027-01-01', 0)]),
      partidas: [],
    };
    const parcial = { posicao_id: 'A', evento_id: 'ab', dia: '2027-01-01', peso: 300, medido: false, criado_em: '2027-01-01T00:00:00.001Z', id: 'w1' };
    const ponderada = { posicao_id: 'A', evento_id: 'ab', dia: '2027-01-01', peso: 320, medido: false, criado_em: '2027-01-01T00:00:00.002Z', id: 'w2' };
    for (const pesos of [[parcial, ponderada], [ponderada, parcial]]) {
      assert.equal(criarProjetor({ ...base, pesos }).resumo('A', '2027-01-05').peso_kg, 320);
    }
  });

  test('revisão: data prevista sem atraso de ponto flutuante — coincide com o ganho do período', () => {
    const c = curva(0.7);
    const dia = diaQueAtinge(c, '2027-08-01', 400, 470); // 70 ÷ 0,7 = 100 dias
    assert.equal(dia, somarDias('2027-08-01', 100));
    assert.ok(400 + ganhoNoPeriodo(c, '2027-08-01', dia) >= 470 - 1e-9);
    assert.equal(diaQueAtinge(curva(0.2), '2027-07-01', 440, 450), somarDias('2027-07-01', 50));
  });

  test('revisão: sem "hoje" (fazenda sem fuso) → indisponível com motivo sem_fuso, sem falhar', () => {
    const projetor = criarProjetor({ posicoes: new Map([['A', { categoria_manejo_id: null }]]), categorias: new Map(), eventos: new Map(), pesos: [], partidas: [] });
    assert.deepEqual(projetor.resumo('A', null), { disponivel: false, motivo: 'sem_fuso', sem_curva: true, peso_objetivo_kg: null });
  });
});

describe('desde quando o gado está sem pesar (a posição é do pasto, a pesagem é do gado)', () => {
  /** Fatos na ordem: [tipo, dia, partidas {posição: delta}, entradas por destino?]. */
  const montar = (fatos) => {
    const eventos = new Map();
    const pesos = [];
    const partidas = [];
    const posicoes = new Map();
    fatos.forEach(([tipo, dia, deltas, destinos], i) => {
      const id = `f${i}`;
      const descritor = Object.entries(destinos ?? {}).map(([destino, entradas]) => ({ destino_posicao_id: destino, entradas }));
      eventos.set(id, { id, tipo, dia, registrado_em: `2026-01-01T00:00:0${i}.000Z`, dados: { pesos_derivados: descritor } });
      for (const [pos, delta] of Object.entries(deltas)) {
        posicoes.set(pos, { categoria_manejo_id: null });
        if (tipo !== 'PESAGEM') partidas.push({ posicao_id: pos, evento_id: id, dia, delta });
        if (tipo === 'PESAGEM' || destinos?.[pos]) pesos.push({ posicao_id: pos, evento_id: id, dia, peso: 400, medido: tipo === 'PESAGEM' });
      }
    });
    return criarProjetor({ posicoes, categorias: new Map(), eventos, pesos, partidas });
  };
  const compra = (q) => [{ q, posicao_id: null, peso_informado: 400 }];
  const de = (posicao_id, q) => [{ q, posicao_id, peso_informado: null }];

  test('pesado há 100 dias e mudado de pasto ontem: a data da pesagem vai junto', () => {
    const p = montar([
      ['ENTRADA', '2026-06-01', { A: 10 }, { A: compra(10) }],
      ['PESAGEM', '2026-09-14', { A: 0 }],
      ['TRANSFERENCIA', '2026-12-22', { A: -10, B: 10 }, { B: de('A', 10) }],
    ]);
    assert.deepEqual(p.semPesarDesde('B', '2026-12-23'), { dia: '2026-09-14', pesagem: true });
    assert.deepEqual(p.semPesarDesde('A', '2026-08-01'), { dia: '2026-06-01', pesagem: false }, 'sem pesagem vale a entrada');
  });

  test('a mesma posição usada de novo: a pesagem do gado que saiu não vale para o que chegou', () => {
    const p = montar([
      ['ENTRADA', '2026-06-01', { B: 10 }, { B: compra(10) }],
      ['PESAGEM', '2026-08-01', { B: 0 }],
      ['TRANSFERENCIA', '2026-10-01', { B: -10, C: 10 }, { C: de('B', 10) }],
      ['ENTRADA', '2026-12-22', { B: 5 }, { B: compra(5) }],
    ]);
    assert.deepEqual(p.semPesarDesde('B', '2026-12-23'), { dia: '2026-12-22', pesagem: false });
    assert.deepEqual(p.semPesarDesde('C', '2026-12-23'), { dia: '2026-08-01', pesagem: true });
  });

  test('grupos que se juntam: vale a data da maior parte', () => {
    const p = montar([
      ['ENTRADA', '2026-06-01', { A: 30 }, { A: compra(30) }],
      ['ENTRADA', '2026-07-01', { B: 20 }, { B: compra(20) }],
      ['PESAGEM', '2026-09-14', { A: 0 }],
      ['TRANSFERENCIA', '2026-10-01', { A: -5, B: 5 }, { B: de('A', 5) }],
      ['TRANSFERENCIA', '2026-10-02', { A: -25, D: 25 }, { D: de('A', 25) }],
      ['TRANSFERENCIA', '2026-10-03', { B: -24, D: 24 }, { D: de('B', 24) }],
    ]);
    assert.deepEqual(p.semPesarDesde('B', '2026-12-23'), { dia: '2026-07-01', pesagem: false });
    assert.deepEqual(p.semPesarDesde('D', '2026-12-23'), { dia: '2026-09-14', pesagem: true });
  });

  test('sem fato nenhum: nada', () => {
    assert.equal(montar([]).semPesarDesde('X', null), null);
  });
});
