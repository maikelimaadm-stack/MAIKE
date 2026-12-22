/**
 * Testes por propriedade das contas de dinheiro, estoque e rebanho (D-PROD-704): 1.000 sorteios por regra sobre as
 * funções reais, sem banco. O exemplo fixo prova o caso pensado; aqui a regra tem de valer para qualquer caso.
 * Onde a tela faz a mesma conta (rateio, parcelas, conversão), servidor e tela têm de dar o mesmo centavo.
 */
import { describe } from 'node:test';
import assert from 'node:assert/strict';

import { Dec, arredondar, dec, piso, somar } from '../src/modules/financeiro/decimalFinanceiro.js';
import { distribuirPercentuais, maioresRestos, ratearCabecalho } from '../src/modules/financeiro/operacaoFinanceiraPlano.js';
import { consumirCustoMedio, consumirPorLote, ordenarFefo, ordenarFifo } from '../src/modules/estoqueFisico/estoqueFisicoMotor.js';
import { efeitoComDespesas, ratearDespesas } from '../src/modules/estoqueEntradas/entradaEstoqueRegras.js';
import { converterQuantidade } from '../src/modules/produtos/produtoUnidadesConversao.js';
import { repartirProporcional } from '../src/modules/rebanhoLedger/proporcional.js';
import * as tela from '../../src/lib/rateioCabecalho.js';
import * as dd from '../../src/lib/dinheiroDecimal.js';
import { paraTodo } from './gerador.mjs';

const T = Date.UTC(2027, 0, 1);
const camadas = (g, { custo = 6, validade = false } = {}) => g.lista(1, 7, (i) => ({
  id: `l${i}`, quantidade_disponivel: g.chance(0.1) ? new Dec(0) : g.decimal(5000, 4), custo_unitario: g.chance(0.1) ? new Dec(0) : g.decimal(500, custo),
  data_documento: g.chance(0.2) ? null : new Date(T + g.int(0, 30) * 864e5), createdAt: new Date(T + g.int(0, 30) * 864e5),
  ...(validade ? { data_validade: g.chance(0.3) ? null : new Date(T + g.int(0, 60) * 864e5) } : {}),
}));
const valorDe = (ls) => somar(ls.map((l) => dec(l.quantidade_disponivel).times(l.custo_unitario)));
const MEIA = new Dec('0.00005');

describe('dinheiro: distribuição', () => {
  paraTodo('maioresRestos: soma exata, cada parte é piso ou piso+1, zero para peso zero, monotônica no peso', (g) => {
    const pesos = g.lista(1, 40, () => (g.chance(0.15) ? 0n : BigInt(g.int(1, 10 ** g.int(1, 9)))));
    const alvo = BigInt(g.int(0, 10 ** g.int(1, 9)));
    const base = pesos.reduce((a, b) => a + b, 0n);
    const r = maioresRestos(alvo, pesos);
    assert.equal(r.reduce((a, b) => a + b, 0n), base === 0n ? 0n : alvo);
    r.forEach((x, i) => {
      if (base === 0n) return assert.equal(x, 0n);
      const p = (alvo * pesos[i]) / base;
      assert.ok(x === p || x === p + 1n);
      if (pesos[i] === 0n) assert.equal(x, 0n);
      pesos.forEach((q, j) => { if (pesos[i] > q) assert.ok(x >= r[j], `peso maior recebeu menos: ${pesos[i]}→${x}, ${q}→${r[j]}`); });
      return undefined;
    });
  });
  paraTodo('ratearCabecalho servidor = tela (Decimal × BigInt), Σ = valor, desconto ≤ bruto da linha', (g) => {
    const casas = g.um([0, 2, 3]);
    const subs = g.lista(1, 30, () => new Dec(g.int(1, 9_999_999)).dividedBy(new Dec(10).pow(casas)));
    const bruto = somar(subs);
    const valor = piso(bruto.times(g.int(0, 100)).dividedBy(100), casas);
    const s = ratearCabecalho(valor, subs, casas);
    assert.ok(somar(s).eq(valor));
    s.forEach((x, i) => assert.ok(x.gte(0) && x.lte(subs[i])));
    const u = (x) => dd.paraUnidades(x.toFixed(casas), casas);
    assert.deepEqual(tela.maioresRestos(u(valor), subs.map(u)), s.map(u));
  });
  paraTodo('distribuirPercentuais: Σ = total com percentuais que somam 100 (0 a 6 casas)', (g) => {
    const casas = g.um([0, 2, 3]); const esc = g.int(0, 6); let resto = 100 * 10 ** esc; const n = g.int(1, 12); const ps = [];
    for (let i = 1; i < n; i += 1) { const p = g.int(0, Math.floor(resto / 2)); ps.push(p); resto -= p; } ps.push(resto);
    const total = new Dec(g.int(0, 99_999_999)).dividedBy(new Dec(10).pow(casas));
    assert.ok(somar(distribuirPercentuais(total, ps.map((p) => new Dec(p).dividedBy(new Dec(10).pow(esc))), casas)).eq(total));
  });
  paraTodo('parcelas (dividirComRestoNaUltima): soma exata, iguais menos a última, última ≥ as outras e sobra < n', (g) => {
    const casas = g.um([0, 2, 3]); const n = g.int(1, 120); const total = dd.deUnidades(BigInt(g.int(1, 999_999_999)), casas);
    const v = dd.dividirComRestoNaUltima(total, n, casas); const u = v.map((x) => dd.paraUnidades(x, casas));
    assert.equal(v.length, n); assert.equal(dd.comparar(dd.somar(v, casas), total), 0);
    u.slice(0, -1).forEach((x) => assert.equal(x, u[0])); assert.ok(u.at(-1) >= u[0] && u.at(-1) - u[0] < BigInt(n));
  });
  paraTodo('ratearDespesas (entrada): Σ partes = Σ despesas ao 4º decimal; custo × quantidade volta ao valor (meio 8º decimal por unidade)', (g) => {
    const linhas = g.lista(1, 20, () => ({ valor_total: g.chance(0.2) ? new Dec(0) : g.decimal(90000, 4), quantidade_estoque: g.decimal(9000, 4).plus('0.0001') }));
    const desp = g.lista(1, 6, () => ({ valor: g.decimal(9000, 4).plus('0.0001'), criterio: g.um(['VALOR', 'QUANTIDADE']) }));
    const partes = ratearDespesas(linhas, desp);
    assert.ok(somar(partes).eq(somar(desp.map((d) => d.valor))));
    partes.forEach((p, i) => {
      assert.ok(p.gte(0));
      const q = linhas[i].quantidade_estoque; const e = efeitoComDespesas({ quantidadeEstoque: q, custoKg: arredondar(linhas[i].valor_total.dividedBy(q), 8), valorTotal: linhas[i].valor_total }, p);
      assert.ok(e.custoKg.times(q).minus(e.valorMovimento).abs().lte(q.times('0.000000005')));
    });
  });
});

describe('estoque: consumo', () => {
  paraTodo('custo médio: conserva quantidade, uma fatia por camada, FIFO só esgota em ordem, valor = kg × médio, e o valor do poço só anda o arredondamento', (g) => {
    const ls = camadas(g); const disp = somar(ls.map((l) => l.quantidade_disponivel));
    const kg = g.chance(0.15) ? disp : g.decimal(9000, 4);
    if (!kg.gt(0)) return;
    const r = consumirCustoMedio(ls, kg);
    assert.equal(r.suficiente, disp.gte(kg));
    assert.ok(somar(r.fatias.map((f) => f.quantidade)).eq(r.suficiente ? kg : disp));
    assert.equal(new Set(r.fatias.map((f) => f.lote_id)).size, r.fatias.length);
    r.fatias.forEach((f, i) => { assert.ok(f.quantidade.gt(0) && f.quantidade.lte(f.anterior)); if (i < r.fatias.length - 1) assert.ok(f.quantidade.eq(f.anterior)); assert.ok(f.custo_unitario.eq(r.custoMedioAntes)); });
    const ordem = ordenarFifo(ls.filter((l) => l.quantidade_disponivel.gt(0))).map((l) => l.id);
    assert.deepEqual(r.fatias.map((f) => f.lote_id), ordem.slice(0, r.fatias.length));
    if (!r.suficiente) return;
    assert.ok(r.valorTotal.eq(arredondar(kg.times(r.custoMedioAntes), 4)));
    // conservação do valor: saída + restante reavaliado = poço, a menos do arredondamento em 4 casas
    const resta = disp.minus(kg); const depois = r.valorTotal.plus(resta.times(r.custoMedioDepois));
    const tol = disp.times(MEIA).plus(MEIA);
    assert.ok(depois.minus(r.valorPoco).abs().lte(tol), `sumiu ${depois.minus(r.valorPoco).toString()} (tolerância ${tol.toString()})`);
    const custos = ls.filter((l) => l.quantidade_disponivel.gt(0)).map((l) => l.custo_unitario);
    assert.ok(r.custoMedioAntes.gte(arredondar(custos.reduce((a, b) => (a.lt(b) ? a : b)), 4)) && r.custoMedioAntes.lte(arredondar(custos.reduce((a, b) => (a.gt(b) ? a : b)), 4)));
  });
  paraTodo('sequência de saídas a médio: quantidade nunca negativa e valor total conservado até esgotar', (g) => {
    let ls = camadas(g); const v0 = valorDe(ls); let saiu = new Dec(0); let tol = new Dec('0.0001');
    for (let k = 0; k < 12; k += 1) {
      const disp = somar(ls.map((l) => l.quantidade_disponivel)); if (!disp.gt(0)) break;
      const kg = k === 11 ? disp : arredondar(disp.times(g.int(1, 60)).dividedBy(100), 4); if (!kg.gt(0)) break;
      const r = consumirCustoMedio(ls, kg); assert.ok(r.suficiente); saiu = saiu.plus(r.valorTotal); tol = tol.plus(disp.times(MEIA)).plus(MEIA);
      const f = new Map(r.fatias.map((x) => [x.lote_id, x.quantidade]));
      ls = ls.map((l) => ({ ...l, quantidade_disponivel: l.quantidade_disponivel.minus(f.get(l.id) ?? 0), custo_unitario: r.camadasRestantes.includes(l.id) ? r.custoMedioDepois : l.custo_unitario }));
      ls.forEach((l) => assert.ok(l.quantidade_disponivel.gte(0)));
    }
    assert.ok(saiu.plus(valorDe(ls)).minus(v0).abs().lte(tol));
  });
  paraTodo('com lote (FEFO): vence antes sai antes, sem validade por último, valor = Σ fatia × custo da camada, nada reavaliado; FEFO refeito como escolha manual dá igual', (g) => {
    const ls = camadas(g, { validade: true, custo: 4 }); const disp = somar(ls.map((l) => l.quantidade_disponivel)); const kg = arredondar(disp.times(g.int(1, 100)).dividedBy(100), 4);
    if (!kg.gt(0)) return;
    const r = consumirPorLote(ls, kg); const porId = new Map(ls.map((l) => [l.id, l]));
    assert.ok(r.suficiente && somar(r.fatias.map((f) => f.quantidade)).eq(kg));
    const v = ordenarFefo(ls).map((l) => l.data_validade?.getTime() ?? Infinity); v.forEach((x, i) => i && assert.ok(x >= v[i - 1]));
    assert.deepEqual(r.fatias.map((f) => f.lote_id), ordenarFefo(ls.filter((l) => l.quantidade_disponivel.gt(0))).slice(0, r.fatias.length).map((l) => l.id));
    assert.ok(r.valorTotal.eq(arredondar(somar(r.fatias.map((f) => f.quantidade.times(porId.get(f.lote_id).custo_unitario))), 4)));
    assert.deepEqual(r.camadasRestantes, []);
    const m = consumirPorLote(ls, kg, r.fatias.map((f) => ({ estoque_lote_nota_id: f.lote_id, quantidade: f.quantidade })));
    assert.ok(m.valorTotal.eq(r.valorTotal));
    assert.throws(() => consumirPorLote(ls, kg, [{ estoque_lote_nota_id: r.fatias[0].lote_id, quantidade: r.fatias[0].quantidade.plus('0.0001').lte(porId.get(r.fatias[0].lote_id).quantidade_disponivel) ? r.fatias[0].quantidade.plus('0.0001') : r.fatias[0].quantidade.minus('0.0001') }]));
  });
  paraTodo('conversão de unidade: servidor = tela, 4 casas, HALF_UP, monotônica', (g) => {
    const c = { sigla: 'X', operacao: g.um(['MULTIPLICA', 'DIVIDE']), fator: g.decimal(2000, 6).plus('0.000001').toFixed(6) };
    const q = g.decimal(100000, 4).plus('0.0001'); const s = converterQuantidade(q, c);
    const t = c.operacao === 'DIVIDE' ? dd.dividirArredondar(q.toFixed(4), c.fator, 4) : dd.multiplicarArredondar(q.toFixed(4), c.fator, 4);
    assert.equal(dd.comparar(t, s.toFixed(4)), 0); assert.ok(converterQuantidade(q.plus('0.0001'), c).gte(s));
  });
});

describe('rebanho', () => {
  paraTodo('repartirProporcional: Σ = pedido, nunca acima do saldo, tirar tudo zera', (g) => {
    const o = g.lista(1, 12, (i) => ({ origem_id: `o${i}`, saldo: g.int(0, 900), data_entrada: g.chance(0.2) ? null : `2027-01-${String(g.int(1, 28)).padStart(2, '0')}`, numero_entrada: String(g.int(1, 99)) }));
    const S = o.reduce((t, x) => t + x.saldo, 0); if (!S) return; const q = g.chance(0.1) ? S : g.int(1, S);
    const r = repartirProporcional(o, q); assert.equal(r.reduce((t, x) => t + x.quantidade, 0), q);
    r.forEach((x) => assert.ok(x.quantidade >= 0 && x.quantidade <= x.saldo)); if (q === S) r.forEach((x) => assert.equal(x.quantidade, x.saldo));
    assert.throws(() => repartirProporcional(o, S + 1));
  });
});
