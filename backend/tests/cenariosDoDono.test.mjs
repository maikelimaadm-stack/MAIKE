/**
 * D-PROD-704 — os cenários do dono que faltavam num fluxo ÚNICO, contra PostgreSQL real e só pela API (cada etapa já tem
 * o seu teste; aqui a prova é a sequência inteira, com o diagnóstico de integridade sem achados a cada passo):
 *
 *  C1. compra completa na Central: desconto por linha (percentual e valor), acréscimo por linha, desconto e acréscimo
 *      gerais, frete na nota e seguro fora dela, três parcelas → consumo de parte do estoque → baixa parcial → estorno →
 *      cancelar com estoque consumido (recusado) → excluir a saída → cancelar → lançar de novo → retificar → cancelar. A cada passo:
 *      parcelas = documento, e valor em estoque + valor que saiu = documento + despesas de fora.
 *  C4. rebanho: entrada de machos e de matrizes, nascimento, transferência, mudança de categoria, morte, abate e pesagem,
 *      com o saldo de cada pasto e categoria em cada dia; cancelar fora de ordem é recusado sem mudar nada; do último ao
 *      primeiro, cada cancelamento devolve o saldo de antes. (Venda de animais não existe como comando do rebanho.)
 *
 * Os números esperados são contas à mão ou uma tabela escrita aqui, nunca o que o sistema calculou.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { Dec } from '../src/modules/financeiro/decimalFinanceiro.js';
import { criarApp, limparBanco, encerrar, posicaoDaEntrada } from './helpers.mjs';
import { codigo, montarTenant, motivo, opId } from './gestaoP3Cenario.mjs';
import { compraComAjustes, doc, limpo, linhaEstoque, montarPecuaria, motivos, retificar, saida, usarApp } from './diagnosticoIntegridadeApoio.mjs';

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {ReturnType<typeof usarApp>} */
let A;
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  A = usarApp(app);
});
after(async () => {
  await app.close();
  await encerrar();
});

const somar = (lista) => lista.reduce((t, v) => t.plus(v ?? 0), new Dec(0));

test('C1 — compra completa: desconto, acréscimo, frete na nota e fora, parcelas, consumo, baixa parcial, estorno, retificação e cancelamento', async () => {
  const s = await montarTenant(app);
  const e = s.e1;
  const m = await motivos(s);
  const daFazenda = (rota) => A.ok(A.req('GET', `${rota}?empresa_id=${e.id}`, s.token));

  /** Parcelas em vigor = documento, e em estoque + saiu = documento + fora. @param {{ documento: string, fora: string, saiu?: string, pago?: string }} esperado */
  const conferir = async (id, passo, { documento, fora, saiu = '0', pago = '0' }) => {
    const d = await A.detalhe(s.token, id, e.id);
    assert.equal(d.valor_total, documento, `${passo}: valor do documento`);
    const vivos = d.titulos.filter((t) => t.status !== 'CANCELADO');
    assert.equal(somar(vivos.map((t) => t.valor)).toFixed(2), documento, `${passo}: parcelas = documento`);
    assert.equal(somar(vivos.map((t) => t.saldo)).toFixed(2), new Dec(documento).minus(pago).toFixed(2), `${passo}: em aberto = documento − pago`);
    const { items: itens } = await daFazenda('/estoque/saldo');
    const movimentos = (await daFazenda('/estoque/movimentos')).items;
    const quantoSaiu = somar(movimentos.filter((x) => x.tipo === 'Saída' && x.status === 'Ativa' && !x.estorno).map((x) => x.valor_total));
    assert.equal(quantoSaiu.toFixed(2), new Dec(saiu).toFixed(2), `${passo}: valor que saiu`);
    // O custo médio tem 4 casas: o valor em estoque pode diferir em 0,00005 por kg.
    const folga = somar(itens.map((i) => i.quantidade)).times('0.00005').plus('0.0001');
    const total = somar(itens.map((i) => i.valor)).plus(quantoSaiu);
    const alvo = new Dec(documento).plus(fora);
    assert.ok(total.minus(alvo).abs().lte(folga), `${passo}: em estoque + saiu = ${total}, esperado ${alvo}`);
    await limpo(s, passo);
    return d;
  };

  // Sal 100 × 20 − 10% = 1.800; milho 250 × 4,50 − 25 = 1.100; ração 40 sacos × 90 + 5% = 3.780. Subtotal 6.680.
  // Desconto geral 5% = 334; acréscimo geral 54 → 6.400; frete na nota 320 → documento 6.720; seguro de fora 150 → custo 6.870.
  const itens = [
    { produto: e.sal, quantidade: '100', valor_unitario: '20', desconto: { tipo: 'PERCENTUAL', percentual: '10' } },
    { produto: e.milho, quantidade: '250', valor_unitario: '4.5', desconto: { tipo: 'VALOR', valor: '25.00' } },
    { produto: e.racao, local: s.local2, unidade: 'SACO', quantidade: '40', valor_unitario: '90', acrescimo: { tipo: 'PERCENTUAL', percentual: '5' } },
  ];
  const nota = (extra = {}) => ({
    ...compraComAjustes(e, s.local, itens, {
      documento_referencia: 'NF-1001', desconto_percentual: '5', valor_acrescimo: '54.00', condicao: 'PARCELADO',
      despesas: [
        { tipo: 'FRETE', valor: '320.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' },
        { tipo: 'SEGURO', valor: '150.00', criterio: 'VALOR', cobranca: 'FORA_DO_DOCUMENTO', fornecedor_id: e.prest.id, documento_numero: 'AP-77' },
      ],
      parcelas: ['2027-07-10', '2027-08-10', '2027-09-10'].map((vencimento) => ({ vencimento, valor: '2240.00' })), ...extra,
    }),
  });
  const compra = await A.criarConfirmar(s.token, nota());
  const valores = { documento: '6720.00', fora: '150.00' };
  const d = await conferir(compra.id, 'compra confirmada', valores);
  assert.deepEqual(
    [d.resumo_valores.descontos_itens, d.resumo_valores.acrescimos_itens, d.resumo_valores.desconto_geral, d.resumo_valores.acrescimo_geral, d.resumo_valores.custo_total_aquisicao],
    ['225.00', '180.00', '334.00', '54.00', '6870.00'],
  );

  // O sal: 1.800 − 90 (5%) + 14,55 (a parte dele nos 54) = 1.724,55; + 86,23 do frete e 40,42 do seguro = 1.851,20. Metade sai.
  assert.equal(d.itens[0].custo_total, '1851.20');
  const saiu = '925.60';
  const perda = await saida(s, m, e, [linhaEstoque(e.sal, s.local, 'KG', '50')]);
  await conferir(compra.id, 'metade do sal consumida', { ...valores, saiu });

  await A.ok(A.liquidarReq(s.token, d.titulos[0].id, e.id, { valor: '1000.50' }), 201);
  const paga = await conferir(compra.id, 'primeira parcela paga em parte', { ...valores, saiu, pago: '1000.50' });
  assert.deepEqual(paga.titulos.map((t) => [t.status, t.saldo]), [['PARCIAL', '1239.50'], ['ABERTO', '2240.00'], ['ABERTO', '2240.00']]);

  const comBaixa = await A.cancelarReq(s.token, compra.id, e.id);
  assert.deepEqual([comBaixa.statusCode, codigo(comBaixa)], [409, 'OPERACAO_COM_LIQUIDACOES'], comBaixa.body);
  await A.ok(A.estornarReq(s.token, paga.titulos[0].liquidacoes[0].id, e.id), 201);
  await conferir(compra.id, 'pagamento estornado', { ...valores, saiu });

  const consumida = await A.cancelarReq(s.token, compra.id, e.id);
  assert.deepEqual([consumida.statusCode, codigo(consumida)], [409, 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR'], consumida.body);
  await conferir(compra.id, 'cancelamento recusado: parte do estoque já saiu', { ...valores, saiu });

  await doc(s, 'saidas', e, perda, 'excluir', { motivo: 'não foi perda' });
  const atual = await conferir(compra.id, 'saída excluída', valores);

  // A nota certa: 5 kg de sal a menos e o seguro de 240. 95 × 20 − 10% = 1.710 → subtotal 6.590; − 5% (329,50) + 54 + 320 = 6.634,50.
  const certa = nota({ parcelas: ['2027-07-10', '2027-08-10', '2027-09-10'].map((vencimento) => ({ vencimento, valor: '2211.50' })) });
  certa.itens[0].quantidade = '95';
  certa.despesas[1].valor = '240.00';
  // Lançamento que já teve pagamento não é corrigido no lugar, mesmo com o pagamento estornado: cancela e lança de novo.
  const jaPaga = await A.req('POST', `/operacoes-financeiras/${compra.id}/retificar`, s.token, { ...certa, versao: atual.versao, operation_id: opId(), motivo: 'nota errada' });
  assert.deepEqual([jaPaga.statusCode, codigo(jaPaga), motivo(jaPaga)], [409, 'OPERACAO_RETIFICACAO_BLOQUEADA', 'tem_liquidacao'], jaPaga.body);

  /** Sem parcela em vigor e sem nada em estoque. */
  const zerado = async (id, passo) => {
    const cancelada = await A.ok(A.cancelarReq(s.token, id, e.id));
    assert.deepEqual([cancelada.status, [...new Set(cancelada.titulos.map((x) => x.status))]], ['CANCELADO', ['CANCELADO']], passo);
    assert.deepEqual((await daFazenda('/estoque/saldo')).items, [], `${passo}: nada em estoque`);
    await limpo(s, passo);
  };
  await zerado(compra.id, 'compra cancelada');

  // Com a descrição própria: idêntica em menos de 10 minutos, o diagnóstico avisa que pode ser em dobro (TRV-007).
  const outraVez = await A.criarConfirmar(s.token, nota({ descricao: 'LANÇADA DE NOVO' }));
  await conferir(outraVez.id, 'a mesma nota lançada de novo', valores);
  const corrigida = await retificar(s, outraVez, certa);
  assert.equal(corrigida.retificacao.modo, 'SUBSTITUICAO');
  await conferir(corrigida.id, 'compra retificada', { documento: '6634.50', fora: '240.00' });
  const errada = await A.detalhe(s.token, outraVez.id, e.id);
  assert.deepEqual(errada.titulos.filter((x) => x.status !== 'CANCELADO'), [], 'as parcelas da nota errada saíram');
  await zerado(corrigida.id, 'compra retificada e cancelada');
});

const GARROTE = 'Garrote 13 a 24 meses';
const BOI = 'Boi 25 a 36 meses';
const VACA = 'Vaca + 36 meses';
const BEZERRO = 'Bezerro 0 a 12 meses';

test('C4 — rebanho: entrada, nascimento, transferência, pesagem, categoria, morte e abate, com o saldo por data; cancelamento só do último para o primeiro', async () => {
  const s = await montarPecuaria();
  const { pastoA, pastoB } = s;
  /** O que cada lançamento em vigor fez, escrito à mão: dia e cabeças por pasto e categoria. @type {Array<{ passo: string, dia: string, A?: Record<string, number>, B?: Record<string, number>, mov?: any }>} */
  const feitos = [];
  const DIAS = ['2027-05-09', '2027-05-10', '2027-05-11', '2027-05-15', '2027-05-18', '2027-05-21', '2027-05-24', '2027-05-27', '2027-05-30', '2027-06-15'];
  const ler = (filtro) => A.ok(A.req('GET', `/rebanho/saldos?empresa_id=${s.e1.id}&${filtro}`, s.token));
  /** Todo pasto, categoria e dia = a soma do que foi feito até o dia. */
  const conferir = async (passo) => {
    const totais = { A: [], B: [] };
    for (const dia of DIAS) {
      const esperado = { A: {}, B: {} };
      for (const f of feitos.filter((x) => x.dia <= dia)) for (const p of ['A', 'B']) for (const [c, n] of Object.entries(f[p] ?? {})) esperado[p][c] = (esperado[p][c] ?? 0) + n;
      const lido = { A: {}, B: {} };
      for (const x of (await ler(`data=${dia}`)).posicoes) {
        const p = x.area_id === pastoA.id ? 'A' : 'B';
        lido[p][x.categoria] = (lido[p][x.categoria] ?? 0) + x.saldo;
      }
      for (const p of ['A', 'B']) {
        esperado[p] = Object.fromEntries(Object.entries(esperado[p]).filter(([, n]) => n !== 0));
        totais[p].push(Object.values(esperado[p]).reduce((a, b) => a + b, 0));
      }
      assert.deepEqual(lido, esperado, `${passo}: saldo em ${dia}`);
    }
    const nasDatas = async (area) => (await ler(`datas=${DIAS.join(',')}${area ? `&area_id=${area.id}` : ''}`)).totais;
    const linha = (lista) => DIAS.map((data, i) => ({ data, total: lista[i] }));
    assert.deepEqual(await nasDatas(pastoA), linha(totais.A), `${passo}: pasto A por data`);
    assert.deepEqual(await nasDatas(pastoB), linha(totais.B), `${passo}: pasto B por data`);
    assert.deepEqual(await nasDatas(null), linha(totais.A.map((n, i) => n + totais.B[i])), `${passo}: fazenda por data`);
    await limpo(s, passo);
  };
  const lancar = async (passo, dia, efeito, chamada) => {
    const r = await chamada(dia);
    feitos.push({ passo, dia, ...efeito, mov: r.movimentacao });
    await conferir(passo);
    return r;
  };
  const semPreco = { preco_forma: null, preco_valor: null, valor_frete: null };

  const garrotes = await lancar('entrada de garrotes', '2027-05-10', { A: { [GARROTE]: 40 } }, (dia) => s.comprar({ ...semPreco, data_entrada: dia }));
  await lancar('entrada de vacas', '2027-05-11', { A: { [VACA]: 20 } }, (dia) =>
    s.comprar({ ...semPreco, data_entrada: dia, linhas: [{ categoria: VACA, sexo: 'Fêmea', cabecas: 20, peso_medio_kg: 450 }] }));
  await lancar('nascimento', '2027-05-15', { A: { [BEZERRO]: 6 } }, (dia) =>
    s.mapa('manejo-rebanho', 'Nascimento', pastoA, dia, { linhas: [{ sexo: 'Macho', categoria_mae: VACA, quantidade: 6, peso_medio_kg: 35 }] }));
  const grupoA = await posicaoDaEntrada(s.c, garrotes.id, pastoA.id);
  await lancar('transferência', '2027-05-18', { A: { [GARROTE]: -15 }, B: { [GARROTE]: 15 } }, (dia) => s.transferir(grupoA, 15, dia));
  const grupoB = await posicaoDaEntrada(s.c, garrotes.id, pastoB.id);
  await lancar('pesagem', '2027-05-21', {}, (dia) => s.mapa('manejo-rebanho', 'Pesagem', pastoB, dia, { linhas: [{ lote_id: grupoB.id, peso_medio_kg: 330 }] }));
  await lancar('mudança de categoria', '2027-05-24', { B: { [GARROTE]: -10, [BOI]: 10 } }, (dia) =>
    s.mapa('manejo-rebanho', 'Mudança de Categoria', pastoB, dia, { linhas: [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 10 }] }));
  await lancar('morte', '2027-05-27', { A: { [BEZERRO]: -1 } }, (dia) =>
    s.mapa('baixa-rebanho', 'Morte', pastoA, dia, { linhas: [{ categoria: BEZERRO, quantidade: 1, causa_morte: 'Doença' }] }));
  await lancar('abate', '2027-05-30', { B: { [BOI]: -4 } }, (dia) =>
    s.mapa('baixa-rebanho', 'Abate', pastoB, dia, { linhas: [{ categoria: BOI, quantidade: 4, destino: 'Consumo Próprio' }] }));

  // Fora de ordem: cada um destes tem um fato depois que usa as cabeças (ou o peso) dele.
  const RECUSAS = {
    nascimento: 'CANCELAMENTO_SALDO_HISTORICO_NEGATIVO', transferência: 'CANCELAMENTO_SALDO_HISTORICO_NEGATIVO',
    pesagem: 'REBANHO_PESO_DEPENDENCIA_CAUSAL', 'mudança de categoria': 'CANCELAMENTO_SALDO_HISTORICO_NEGATIVO',
  };
  for (const [passo, recusa] of Object.entries(RECUSAS)) {
    const r = await s.desfazer(feitos.find((f) => f.passo === passo).mov, 'cancelamento');
    assert.deepEqual([r.statusCode, codigo(r)], [409, recusa], `${passo}: ${r.body}`);
  }
  await conferir('cancelamentos fora de ordem recusados');

  while (feitos[feitos.length - 1].mov) {
    const f = feitos[feitos.length - 1];
    const r = await s.desfazer(f.mov, 'cancelamento');
    assert.ok([200, 201].includes(r.statusCode), r.body);
    feitos.pop();
    await conferir(`${f.passo} cancelado(a)`);
  }
});
