/**
 * Etapa 3A (D-PROD-400) — o CÁLCULO da migração para o modelo pasto × categoria (puro, sem banco):
 * grupos, origens reconstruídas (junção já feita, nascimento, cancelados, adiamento dentro do dia), partes por
 * partida com Σ = delta e pesos por grupo em todo dia em que muda o peso ou o saldo.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { reconstruir, seriesDePesoPorGrupo, totaisPorDia, chaveOrigemNascimento } from '../src/modules/rebanhoLedger/rebanhoLedgerMigracaoCalculo.js';
import { chaveIdentidade } from '../src/modules/rebanhoLedger/rebanhoLedgerNucleo.js';
import { chaveDoGrupo } from '../src/modules/rebanhoLedger/rebanhoLedgerGrupo.js';

const BOI = 'Boi 25 a 36 meses';
const BEZ = 'Bezerro 0 a 12 meses';

/** Monta um instantâneo sintético com a mesma forma do que a transação lê. */
const fazenda = () => {
  let seq = 0;
  let relogio = Date.parse('2026-11-01T10:00:00.000Z');
  const id = (p) => `${p}${String((seq += 1)).padStart(4, '0')}`;
  const inst = { empresaId: 'emp', areas: [{ id: 'P1', nome: 'PASTO 1' }, { id: 'P2', nome: 'PASTO 2' }], posicoes: [], eventos: [], partidas: [], pesos: [], lotes: [], pontes: [], tarefas: [] };
  const api = {
    inst,
    lote: (numero, data) => {
      const l = { id: id('L'), numero_lote: String(numero), data_entrada: new Date(`${data}T00:00:00Z`), motivo_entrada: 'Compra', quantidade_entrada: 0, updatedAt: new Date(0) };
      inst.lotes.push(l);
      return l;
    },
    posicao: ({ area = 'P1', origem, categoria = BOI, sexo = 'Macho', sigla = null, nome = null, peso = null, linhagem = [] }) => {
      const p = {
        id: id('X'), area_id: area, lote_entrada_id: origem && !origem.includes(':') && origem !== 'nascimento' ? origem : null,
        chave_identidade: chaveIdentidade({ origem, categoria, sexo, categoria_manejo_id: null }), categoria, sexo, categoria_manejo_id: null, categoria_manejo_nome: null,
        identificador_sigla: sigla, identificador_nome: nome, identificador_cor: null, linhagem, peso_medio_kg: peso, quantidade_cabecas: 0, updatedAt: new Date(0),
      };
      inst.posicoes.push(p);
      return p;
    },
    /** fato com partidas [[posicao, delta], …] e pesos [[posicao, kg], …] */
    fato: (tipo, dia, partidas = [], { pesos = [], dados = {}, situacao = 'ativo', movimentacao_id = null } = {}) => {
      relogio += 1000;
      const ev = { id: id('E'), tipo, situacao, data_operacional: new Date(`${dia}T00:00:00Z`), registrado_em: new Date(relogio), movimentacao_id, dados, updatedAt: new Date(0) };
      inst.eventos.push(ev);
      for (const [p, delta] of partidas) inst.partidas.push({ id: id('Q'), evento_id: ev.id, posicao_id: p.id, data_operacional: ev.data_operacional, delta, ativa: situacao === 'ativo', origem_id: null, createdAt: new Date(relogio), updatedAt: new Date(0) });
      for (const [p, kg] of pesos) inst.pesos.push({ id: id('W'), evento_id: ev.id, posicao_id: p.id, data_operacional: ev.data_operacional, peso_medio_kg: kg, ativa: situacao === 'ativo', medido: true, createdAt: new Date(relogio), updatedAt: new Date(0) });
      return ev;
    },
  };
  return api;
};

/** Partes de uma partida e Σ por origem num grupo, a partir da reconstrução. */
const partesDe = (rec, partidaId) => rec.partes.filter((p) => p.partida_id === partidaId);
const saldoPorOrigem = (rec, partidas, { area, chave } = {}) => {
  const ativa = new Map(partidas.map((x) => [x.id, x.ativa]));
  const m = {};
  for (const p of rec.partes) {
    if (!ativa.get(p.partida_id)) continue;
    if (area && p.area_id !== area) continue;
    if (chave && p.chave_grupo !== chave) continue;
    m[p.origem_id] = (m[p.origem_id] ?? 0) + p.delta;
    if (m[p.origem_id] === 0) delete m[p.origem_id];
  }
  return m;
};
const exigirSomas = (rec, inst) => {
  for (const x of inst.partidas) assert.equal(partesDe(rec, x.id).reduce((t, p) => t + p.delta, 0), x.delta, `Σ partes = delta da partida ${x.id}`);
};

describe('migração — cálculo puro', () => {
  test('grupos: entradas diferentes na mesma categoria e pasto viram um grupo; mesma sigla junta; sigla ≠ nome separa; sem sigla usa o nome', () => {
    const f = fazenda();
    const a = f.lote(1, '2026-10-01');
    const b = f.lote(2, '2026-10-02');
    const c = f.lote(3, '2026-10-03');
    const d = f.lote(4, '2026-10-04');
    const pa = f.posicao({ origem: a.id, sigla: 'ab' });
    const pb = f.posicao({ origem: b.id, sigla: ' AB ' });
    const pc = f.posicao({ origem: c.id, nome: 'ab' });
    const pd = f.posicao({ origem: d.id });
    f.fato('ENTRADA', '2026-10-05', [[pa, 10], [pb, 5], [pc, 3], [pd, 2]]);
    const rec = reconstruir(f.inst);
    assert.deepEqual(rec.diferencas, []);
    assert.equal(rec.grupos.length, 2, 'AB (sigla, sigla e nome) e sem identificador');
    const comAB = rec.grupos.find((g) => JSON.parse(g.chave)[4] === 'AB');
    assert.deepEqual(comAB.posicoes_antigas.sort(), [pa.id, pb.id, pc.id].sort());
    assert.equal(comAB.molde.identificador_desde, '2026-10-05');
    assert.deepEqual(saldoPorOrigem(rec, f.inst.partidas, { chave: comAB.chave }), { [a.id]: 10, [b.id]: 5, [c.id]: 3 });
    exigirSomas(rec, f.inst);
  });

  test('junção já feita entre entradas A e B, depois morte e transferência: origens reconstruídas pela linhagem e repartidas pelo proporcional', () => {
    const f = fazenda();
    const a = f.lote(1, '2026-10-01');
    const b = f.lote(2, '2026-10-02');
    const pa = f.posicao({ origem: a.id, sigla: 'A' });
    const pb = f.posicao({ origem: b.id, sigla: 'B' });
    const qa = f.posicao({ origem: a.id, sigla: 'A', area: 'P2' });
    f.fato('ENTRADA', '2026-10-01', [[pa, 10]]);
    f.fato('ENTRADA', '2026-10-02', [[pb, 10]]);
    const j = f.fato('JUNCAO', '2026-10-03', [[pb, -10], [pa, 10]], { dados: { principal_posicao_id: pa.id, origem_posicao_ids: [pb.id] } });
    pa.linhagem = [{ classe: 'entrada', lote_id: a.id }, { classe: 'contribuicao_juncao', evento_id: j.id, posicao_id: pb.id, lote_id: b.id, quantidade: 10 }];
    const morte = f.fato('MORTE', '2026-10-04', [[pa, -5]]);
    const t = f.fato('TRANSFERENCIA', '2026-10-05', [[pa, -4], [qa, 4]], { dados: { itens: [{ origem_posicao_id: pa.id, destino_posicao_id: qa.id, quantidade: 4 }] } });
    const rec = reconstruir(f.inst);
    assert.deepEqual(rec.diferencas, []);
    // A partida +10 da junção em A recebe a origem de B.
    const mais = f.inst.partidas.find((x) => x.evento_id === j.id && x.delta === 10);
    assert.deepEqual(partesDe(rec, mais.id).map((p) => [p.origem_id, p.delta]), [[b.id, 10]]);
    // Morte de 5 sobre 10 A + 10 B: 2,5/2,5 → o resto vai para a entrada mais antiga (A): 3 A + 2 B.
    const pm = f.inst.partidas.find((x) => x.evento_id === morte.id);
    assert.deepEqual(partesDe(rec, pm.id).map((p) => [p.origem_id, p.delta]), [[a.id, -3], [b.id, -2]]);
    // Transferência de 4 sobre 7 A + 8 B: 1,71/2,29… → 2 A + 2 B; o destino leva as mesmas origens.
    const saida = f.inst.partidas.find((x) => x.evento_id === t.id && x.delta < 0);
    const chegada = f.inst.partidas.find((x) => x.evento_id === t.id && x.delta > 0);
    assert.deepEqual(partesDe(rec, saida.id).map((p) => [p.origem_id, p.delta]), [[a.id, -2], [b.id, -2]]);
    assert.deepEqual(partesDe(rec, chegada.id).map((p) => [p.origem_id, p.delta]), [[a.id, 2], [b.id, 2]]);
    const chaveA = chaveDoGrupo(pa);
    assert.deepEqual(saldoPorOrigem(rec, f.inst.partidas, { area: 'P1', chave: chaveA }), { [a.id]: 5, [b.id]: 6 });
    assert.deepEqual(saldoPorOrigem(rec, f.inst.partidas, { area: 'P2' }), { [a.id]: 2, [b.id]: 2 });
    exigirSomas(rec, f.inst);
  });

  test('nascimento: uma origem por evento (ativo ou cancelado) e posição; filhotes transferidos levam a origem', () => {
    const f = fazenda();
    const pn = f.posicao({ origem: 'nascimento', categoria: BEZ });
    const destino = f.posicao({ origem: 'nascimento', categoria: BEZ, area: 'P2' });
    const n1 = f.fato('NASCIMENTO', '2026-10-01', [[pn, 6]]);
    const n2 = f.fato('NASCIMENTO', '2026-10-02', [[pn, 4]]);
    const nc = f.fato('NASCIMENTO', '2026-10-02', [[pn, 3]], { situacao: 'cancelado' });
    const t = f.fato('TRANSFERENCIA', '2026-10-03', [[pn, -5], [destino, 5]], { dados: { itens: [{ origem_posicao_id: pn.id, destino_posicao_id: destino.id, quantidade: 5 }] } });
    const rec = reconstruir(f.inst);
    assert.deepEqual(rec.diferencas, []);
    assert.deepEqual(rec.origensNascimento.map((o) => [o.evento_id, o.quantidade]).sort(), [[n1.id, 6], [n2.id, 4], [nc.id, 3]].sort());
    const o1 = chaveOrigemNascimento(n1.id, pn.id);
    const o2 = chaveOrigemNascimento(n2.id, pn.id);
    const cheg = f.inst.partidas.find((x) => x.evento_id === t.id && x.delta > 0);
    assert.deepEqual(partesDe(rec, cheg.id).map((p) => [p.origem_id, p.delta]), [[o1, 3], [o2, 2]], '6/4 de 10, tirar 5 → 3/2');
    const cancelada = f.inst.partidas.find((x) => x.evento_id === nc.id);
    assert.deepEqual(partesDe(rec, cancelada.id).map((p) => p.origem_id), [chaveOrigemNascimento(nc.id, pn.id)]);
    exigirSomas(rec, f.inst);
  });

  test('mudança de categoria pela ponte; transferência ida e volta; transferência cancelada repartida "como se" valesse', () => {
    const f = fazenda();
    const a = f.lote(1, '2026-10-01');
    const b = f.lote(2, '2026-10-02');
    const pa = f.posicao({ origem: a.id, categoria: BEZ });
    const pb = f.posicao({ origem: b.id, categoria: BEZ });
    const pa2 = f.posicao({ origem: a.id, categoria: BOI });
    const qa = f.posicao({ origem: a.id, categoria: BEZ, area: 'P2' });
    f.fato('ENTRADA', '2026-10-01', [[pa, 10], [pb, 10]]);
    const mov = { id: 'M1', dados: { linhas: [{ partes: [{ de_posicao_id: pa.id, para_posicao_id: pa2.id, quantidade: 4 }] }] }, updatedAt: new Date(0) };
    f.inst.pontes.push(mov);
    const mc = f.fato('MUDANCA_CATEGORIA', '2026-10-02', [[pa, -4], [pa2, 4]], { movimentacao_id: 'M1' });
    f.fato('TRANSFERENCIA', '2026-10-03', [[pa, -6], [qa, 6]], { dados: { itens: [{ origem_posicao_id: pa.id, destino_posicao_id: qa.id, quantidade: 6 }] } });
    f.fato('TRANSFERENCIA', '2026-10-04', [[qa, -6], [pa, 6]], { dados: { itens: [{ origem_posicao_id: qa.id, destino_posicao_id: pa.id, quantidade: 6 }] } });
    const cancel = f.fato('TRANSFERENCIA', '2026-10-05', [[pb, -7], [f.posicao({ origem: b.id, categoria: BEZ, area: 'P2' }), 7]], { situacao: 'cancelado', dados: { itens: [] } });
    const rec = reconstruir(f.inst);
    assert.deepEqual(rec.diferencas, []);
    assert.ok(rec.avisos.some((x) => x.tipo === 'MIGRACAO_PAREAMENTO_CANCELADO'), 'cancelado sem itens: aviso, não diferença');
    const cheg = f.inst.partidas.find((x) => x.evento_id === mc.id && x.delta > 0);
    assert.deepEqual(partesDe(rec, cheg.id).map((p) => [p.origem_id, p.delta]), [[a.id, 4]]);
    const grupoBez = chaveDoGrupo(pa);
    assert.deepEqual(saldoPorOrigem(rec, f.inst.partidas, { area: 'P1', chave: grupoBez }), { [a.id]: 6, [b.id]: 10 });
    assert.deepEqual(saldoPorOrigem(rec, f.inst.partidas, { area: 'P2' }), {});
    for (const x of f.inst.partidas.filter((y) => y.evento_id === cancel.id)) assert.equal(partesDe(rec, x.id).reduce((t, p) => t + p.delta, 0), x.delta);
    exigirSomas(rec, f.inst);
  });

  test('adiamento dentro do dia: o fato registrado antes que depende de outro do mesmo dia espera; ciclo sem progresso → MIGRACAO_ORDEM_DO_DIA', () => {
    const f = fazenda();
    const a = f.lote(1, '2026-10-01');
    const pa = f.posicao({ origem: a.id });
    const qa = f.posicao({ origem: a.id, area: 'P2' });
    f.fato('ENTRADA', '2026-10-01', [[pa, 10]]);
    // Registrado ANTES: tira 5 de P2 no dia 02, que só recebe no fato seguinte do mesmo dia.
    f.fato('MORTE', '2026-10-02', [[qa, -5]]);
    f.fato('TRANSFERENCIA', '2026-10-02', [[pa, -8], [qa, 8]], { dados: { itens: [{ origem_posicao_id: pa.id, destino_posicao_id: qa.id, quantidade: 8 }] } });
    const rec = reconstruir(f.inst);
    assert.deepEqual(rec.diferencas, []);
    assert.deepEqual(saldoPorOrigem(rec, f.inst.partidas, { area: 'P2' }), { [a.id]: 3 });

    const g = fazenda();
    const l = g.lote(1, '2026-10-01');
    const x = g.posicao({ origem: l.id });
    const y = g.posicao({ origem: l.id, area: 'P2' });
    g.fato('TRANSFERENCIA', '2026-10-02', [[x, -5], [y, 5]], { dados: { itens: [{ origem_posicao_id: x.id, destino_posicao_id: y.id, quantidade: 5 }] } });
    g.fato('TRANSFERENCIA', '2026-10-02', [[y, -5], [x, 5]], { dados: { itens: [{ origem_posicao_id: y.id, destino_posicao_id: x.id, quantidade: 5 }] } });
    const r2 = reconstruir(g.inst);
    assert.ok(r2.diferencas.some((d) => d.tipo === 'MIGRACAO_ORDEM_DO_DIA'));
    exigirSomas(r2, g.inst);
  });

  test('peso: 10@200 + 10@400 = 300; morte de 5 da primeira (sem pesagem) → 333,3333; peso desconhecido contamina; grava só quando muda', () => {
    const f = fazenda();
    const a = f.lote(1, '2026-10-01');
    const b = f.lote(2, '2026-10-01');
    const c = f.lote(3, '2026-10-01');
    const pa = f.posicao({ origem: a.id });
    const pb = f.posicao({ origem: b.id });
    const e1 = f.fato('ENTRADA', '2026-10-01', [[pa, 10], [pb, 10]], { pesos: [[pa, 200], [pb, 400]] });
    const m = f.fato('MORTE', '2026-10-02', [[pa, -5]]);
    f.fato('PESAGEM', '2026-10-03', [], { pesos: [[pb, 400]] });
    const pc = f.posicao({ origem: c.id });
    const e3 = f.fato('ENTRADA', '2026-10-04', [[pc, 1]]);
    const rec = reconstruir(f.inst);
    assert.deepEqual(rec.diferencas, []);
    assert.deepEqual(rec.pesos.map((w) => [w.dia, w.peso_medio_kg, w.evento_id]), [['2026-10-01', 300, e1.id], ['2026-10-02', 333.3333, m.id], ['2026-10-04', null, e3.id]]);
    assert.equal(rec.pesosDesativados.length, 3);
    const serie = [...seriesDePesoPorGrupo({ ...f.inst }).values()][0];
    assert.deepEqual(serie.map((s) => [s.dia, s.total, s.peso]), [['2026-10-01', 20, 300], ['2026-10-02', 15, 333.3333], ['2026-10-03', 15, 333.3333], ['2026-10-04', 16, null]]);
  });

  test('peso só na coluna (anterior à série) vale como observação-base no dia da primeira partida', () => {
    const f = fazenda();
    const a = f.lote(1, '2026-10-01');
    const pa = f.posicao({ origem: a.id, peso: 250 });
    f.fato('SALDO_ABERTURA', '2026-10-01', [[pa, 10]]);
    const rec = reconstruir(f.inst);
    assert.deepEqual(rec.pesos.map((w) => [w.dia, w.peso_medio_kg]), [['2026-10-01', 250]]);
  });

  test('totais por dia por pasto e categoria; cálculo determinístico; pareamento impossível → MIGRACAO_PAREAMENTO; marcador sem cadastro → diferença', () => {
    const f = fazenda();
    const a = f.lote(1, '2026-10-01');
    const pa = f.posicao({ origem: a.id });
    const qa = f.posicao({ origem: a.id, area: 'P2' });
    f.fato('ENTRADA', '2026-10-01', [[pa, 10]]);
    f.fato('TRANSFERENCIA', '2026-10-02', [[pa, -3], [qa, 3]], { dados: { itens: [{ origem_posicao_id: pa.id, destino_posicao_id: qa.id, quantidade: 2 }] } });
    const t = totaisPorDia(f.inst.posicoes, f.inst.partidas);
    assert.deepEqual(t.get('2026-10-02').por_area, { P1: 7, P2: 3 });
    const r1 = reconstruir(f.inst);
    assert.deepEqual(JSON.stringify(r1), JSON.stringify(reconstruir(f.inst)), 'mesma entrada → mesmo cálculo');
    assert.ok(r1.diferencas.some((d) => d.tipo === 'MIGRACAO_PAREAMENTO'));
    exigirSomas(r1, f.inst);

    const g = fazenda();
    g.posicao({ origem: 'legado:nao-existe' });
    assert.ok(reconstruir(g.inst).diferencas.some((d) => d.tipo === 'MIGRACAO_ORIGEM_SEM_CADASTRO'));
  });
});
