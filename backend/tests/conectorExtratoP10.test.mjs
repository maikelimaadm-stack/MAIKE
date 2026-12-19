/**
 * MAK IA P10 (D-PROD-633) — conector de extrato bancário (OFX/CSV), só leitura.
 * Cobre: contrato, autorização com validade e revogação, importação idempotente, lacunas por conector, moeda e data,
 * reconciliação sugerida (um par, duas parcelas iguais = revisar, sem par), nenhuma baixa de título.
 */
import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { montarTenant, acoes, docSem } from './gestaoP3Cenario.mjs';
import { CONECTOR, lerExtrato, conferirApelido } from '../src/modules/assistente/conectorExtrato.js';
import { getPrismaClient } from '../src/database/prismaClient.js';

const salvo = process.env.MAK_IA_CONECTORES_ENABLED;
/** @type {import('fastify').FastifyInstance} */
let app;
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
});
after(async () => {
  if (salvo === undefined) delete process.env.MAK_IA_CONECTORES_ENABLED;
  else process.env.MAK_IA_CONECTORES_ENABLED = salvo;
  await app.close();
  await encerrar();
});
afterEach(() => {
  if (salvo === undefined) delete process.env.MAK_IA_CONECTORES_ENABLED;
  else process.env.MAK_IA_CONECTORES_ENABLED = salvo;
});

const req = (x, url, payload) => app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${x.token}` }, payload });
const autorizar = (x, autorizar = true, dias = 30) => req(x, '/assistente/conectores/extrato/autorizacao', { empresa_id: x.e1.id, autorizar, dias });
const importar = (x, formato, conteudo, conta = 'Banco da fazenda') => req(x, '/assistente/conectores/extrato/importar', { empresa_id: x.e1.id, conta, formato, conteudo });

const OFX = (trns, moeda = 'BRL') =>
  `OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>${moeda}<BANKTRANLIST>\n` +
  trns.map((t) => `<STMTTRN><TRNTYPE>${t.v < 0 ? 'DEBIT' : 'CREDIT'}<DTPOSTED>${t.d}<TRNAMT>${t.v}<FITID>${t.id}<MEMO>${t.m ?? 'PAGTO'}</STMTTRN>`).join('\n') +
  '\n</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>';

describe('MAK IA P10 — conector de extrato, só leitura (D-PROD-633)', () => {
  test('contrato: só leitura, sem efeitos, BRL', () => {
    assert.deepEqual([...CONECTOR.escopo], ['leitura']);
    assert.deepEqual([...CONECTOR.efeitos], []);
    assert.equal(CONECTOR.unidades.valor, 'BRL');
  });

  test('desligado: 503; sem autorização: 403; revogada: 403', async () => {
    const x = await montarTenant(app);
    assert.equal((await importar(x, 'csv', 'data;valor\n10/06/2027;-10,00')).statusCode, 503);
    process.env.MAK_IA_CONECTORES_ENABLED = 'true';
    let r = await importar(x, 'csv', 'data;valor\n10/06/2027;-10,00');
    assert.equal(r.statusCode, 403);
    assert.match(r.body, /ASSISTENTE_CONECTOR_SEM_AUTORIZACAO/);
    assert.equal((await autorizar(x)).statusCode, 200);
    assert.equal((await importar(x, 'csv', 'data;valor\n10/06/2027;-10,00')).statusCode, 200);
    await autorizar(x, false);
    r = await importar(x, 'csv', 'data;valor\n11/06/2027;-11,00');
    assert.equal(r.statusCode, 403, 'revogar para a ingestão');
  });

  test('apelido da conta não aceita número de conta', () => {
    assert.throws(() => conferirApelido('ag 1234 cc 98765-4'));
    assert.equal(conferirApelido('BB fazenda'), 'BB fazenda');
  });

  test('leitura e lacunas: data inválida, valor ilegível, repetido no arquivo, moeda diferente', () => {
    const csv = lerExtrato('csv', 'Data;Histórico;Valor\n10/06/2027;Diesel;-1.234,56\n31/02/2027;X;-1,00\n12/06/2027;Y;abc\n10/06/2027;Diesel;-1.234,56');
    assert.equal(csv.lancamentos.length, 2, 'linhas iguais em posições diferentes contam como dois lançamentos');
    assert.deepEqual(csv.lancamentos[0].valor, -1234.56);
    assert.deepEqual(csv.lacunas.map((l) => l.motivo).sort(), ['data_invalida', 'valor_invalido']);
    const ofx = lerExtrato('ofx', OFX([{ d: '20270610', v: -50, id: 'A1' }, { d: '20270610', v: -50, id: 'A1' }]));
    assert.equal(ofx.lancamentos.length, 1);
    assert.equal(ofx.lacunas[0].motivo, 'repetido_no_arquivo');
    const usd = lerExtrato('ofx', OFX([{ d: '20270610', v: -50, id: 'B1' }], 'USD'));
    assert.equal(usd.lancamentos.length, 0);
    assert.equal(usd.lacunas[0].motivo, 'moeda_USD');
  });

  test('importação idempotente: o mesmo OFX de novo não repete', async () => {
    const x = await montarTenant(app);
    process.env.MAK_IA_CONECTORES_ENABLED = 'true';
    await autorizar(x);
    const arquivo = OFX([{ d: '20270610', v: -80.5, id: 'F1' }, { d: '20270611', v: 200, id: 'F2' }]);
    let r = (await importar(x, 'ofx', arquivo)).json();
    assert.equal(r.importados, 2);
    assert.deepEqual(r.efeitos, []);
    r = (await importar(x, 'ofx', arquivo)).json();
    assert.equal(r.importados, 0);
    assert.equal(r.repetidos, 2);
    r = (await importar(x, 'ofx', arquivo, 'Outra conta')).json();
    assert.equal(r.importados, 2, 'outra conta é outro extrato');
  });

  test('reconciliação só sugere: um par, duas parcelas iguais = revisar, sem par; nenhum título baixado', async () => {
    const x = await montarTenant(app);
    process.env.MAK_IA_CONECTORES_ENABLED = 'true';
    await autorizar(x);
    const a = acoes(app);
    await a.criarConfirmar(x.token, docSem(x.e1, { valor_bruto: '300.00', rateios: [{ natureza_id: x.e1.desp.id, valor: '300.00' }], parcelas: [{ vencimento: '2027-06-10', valor: '300.00' }] }));
    await a.criarConfirmar(x.token, docSem(x.e1, { valor_bruto: '450.00', rateios: [{ natureza_id: x.e1.desp.id, valor: '450.00' }], parcelas: [{ vencimento: '2027-06-12', valor: '450.00' }] }));
    await a.criarConfirmar(x.token, docSem(x.e1, { valor_bruto: '450.00', rateios: [{ natureza_id: x.e1.desp.id, valor: '450.00' }], parcelas: [{ vencimento: '2027-06-13', valor: '450.00' }] }));
    const antes = await getPrismaClient().tituloFinanceiro.findMany({ where: { cliente_id: x.c }, select: { id: true, status: true, valor_liquidado: true } });
    const r = await importar(x, 'csv', 'data;descricao;valor\n11/06/2027;Boleto;-300,00\n12/06/2027;Boleto;-450,00\n12/06/2027;Recebido;450,00\n20/06/2027;Tarifa;-12,90');
    assert.equal(r.statusCode, 200, r.body);
    const s = r.json().sugestoes;
    assert.equal(s[0].estado, 'sugerido');
    assert.ok(s[0].titulo_id);
    assert.equal(s[1].estado, 'revisar', 'duas parcelas iguais pedem revisão');
    assert.equal(s[1].candidatos.length, 2);
    assert.equal(s[2].estado, 'sem_par', 'crédito não casa com título a pagar');
    assert.equal(s[3].estado, 'sem_par');
    const depois = await getPrismaClient().tituloFinanceiro.findMany({ where: { cliente_id: x.c }, select: { id: true, status: true, valor_liquidado: true } });
    assert.deepEqual(depois, antes, 'nenhum título mudou');
    assert.equal(await getPrismaClient().liquidacaoFinanceira.count({ where: { cliente_id: x.c } }), 0, 'nenhuma baixa');
  });

  test('empresa de outro tenant recusada', async () => {
    const x = await montarTenant(app);
    const y = await montarTenant(app);
    process.env.MAK_IA_CONECTORES_ENABLED = 'true';
    const r = await req(x, '/assistente/conectores/extrato/autorizacao', { empresa_id: y.e1.id, autorizar: true });
    assert.ok(r.statusCode >= 400 && r.statusCode < 500);
  });
});
