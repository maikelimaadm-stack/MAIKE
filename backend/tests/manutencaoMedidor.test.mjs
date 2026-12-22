/**
 * D-PROD-702 — a leitura da manutenção na série do medidor do bem e a versão na correção (PostgreSQL real + HTTP).
 *
 * - a manutenção não aceita leitura menor que a de um dia anterior nem maior que a de um dia depois (cadastro,
 *   abastecimento ou outra manutenção); as do mesmo dia não barram; nada é gravado na recusa;
 * - o abastecimento passa a olhar a manutenção, com as mesmas regras de sempre, inclusive com data passada;
 * - na manutenção que durou dias a leitura não barra os lançamentos do meio;
 * - a leitura errada já gravada não prende a correção dos outros campos; a excluída sai da série;
 * - o medidor do bem: com leitura de manutenção o ajuste não desce dela, e o tipo não muda;
 * - outro tipo de medidor é outra série;
 * - duas pessoas corrigindo a mesma manutenção: a segunda recebe 409; sem a versão (app antigo), grava como antes.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { acoesAbastecimento, corpoAbastecimento, montarAbastecimento, opId, prisma } from './patrimonioP1AbastecimentoCenario.mjs';

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {ReturnType<typeof acoesAbastecimento>} */
let A;
before(async () => {
  app = await criarApp();
  await app.ready();
  A = acoesAbastecimento(app);
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(limparBanco);

const URL_M = '/manutencoes-bem';

/** O trator TP-02 (horímetro 1520,5 em 01/06/2027 no cadastro). */
const cenario = async () => {
  const s = await montarAbastecimento(app);
  const corpo = (extra = {}) => ({ empresa_id: s.e1.id, bem_id: s.trator.id, tipo: 'CORRETIVA', descricao: 'Troca do filtro', data: '2027-06-10', operation_id: opId(), ...extra });
  const lancar = (extra) => A.req('POST', URL_M, s.token, corpo(extra));
  const lancarOk = async (extra) => {
    const r = await lancar(extra);
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const corrigir = (id, campos) => A.req('PATCH', `${URL_M}/${id}`, s.token, campos);
  const abastecer = (extra) => A.confirmar(s.operador.token, corpoAbastecimento(s, { quantidade: '10', tanque_cheio: false, ...extra }));
  const total = () => prisma().manutencaoBem.count({ where: { cliente_id: s.c } });
  return { s, lancar, lancarOk, corrigir, abastecer, total };
};
/** @param {any} r @param {number} status @param {string} motivo */
const recusa = (r, status, motivo) => assert.deepEqual([r.statusCode, r.json().reason], [status, motivo], r.body);

describe('D-PROD-702 — a leitura da manutenção na série do medidor', () => {
  test('INT-06: menor que a de um dia anterior ou maior que a de um dia depois, recusa; no mesmo dia e com data passada coerente, aceita', async () => {
    const x = await cenario();
    recusa(await x.lancar({ leitura: '1500' }), 422, 'leitura_menor_que_anterior'); // cadastro: 1520,5
    assert.equal((await x.abastecer({ data_operacional: '2027-06-08', medidor_leitura: '1550' })).statusCode, 201);
    assert.equal((await x.abastecer({ data_operacional: '2027-06-12', medidor_leitura: '1580' })).statusCode, 201);
    recusa(await x.lancar({ leitura: '1549' }), 422, 'leitura_menor_que_anterior');
    recusa(await x.lancar({ leitura: '1581' }), 422, 'leitura_passa_posterior');
    assert.equal(await x.total(), 0, 'nada gravado');
    await x.lancarOk({ leitura: '1560' }); // data passada, entre os dois
    // Mesmo dia do abastecimento: não se sabe o que veio primeiro.
    await x.lancarOk({ data: '2027-06-12', leitura: '1579' });
    // Outra manutenção também conta.
    recusa(await x.lancar({ data: '2027-06-11', leitura: '1555' }), 422, 'leitura_menor_que_anterior');
    // Sem leitura, nada a conferir.
    await x.lancarOk({ data: '2027-06-11' });
  });

  test('INT-06: o abastecimento não aceita leitura menor que a da manutenção anterior nem maior que a de uma depois', async () => {
    const x = await cenario();
    const m = await x.lancarOk({ leitura: '1600', data: '2027-06-10' });
    const regressiva = await x.abastecer({ data_operacional: '2027-06-11', medidor_leitura: '1590' });
    recusa(regressiva, 422, 'leitura_regressiva');
    assert.equal(regressiva.json().details.origem_referencia, 'MANUTENCAO');
    recusa(await x.abastecer({ data_operacional: '2027-06-09', medidor_leitura: '1610' }), 422, 'leitura_acima_posterior');
    assert.equal((await x.abastecer({ data_operacional: '2027-06-09', medidor_leitura: '1590' })).statusCode, 201);

    // Excluída, a leitura sai da série.
    assert.equal((await A.req('DELETE', `${URL_M}/${m.id}`, x.s.token)).statusCode, 200);
    assert.equal((await x.abastecer({ data_operacional: '2027-06-11', medidor_leitura: '1595' })).statusCode, 201);
  });

  test('INT-06: na manutenção de vários dias a leitura não barra o que foi lançado no meio dela', async () => {
    const x = await cenario();
    const m = await x.lancarOk({ data: '2027-06-08' });
    assert.equal((await x.abastecer({ data_operacional: '2027-06-09', medidor_leitura: '1540' })).statusCode, 201);
    // A leitura do fim é maior que a do abastecimento do meio.
    const concluir = (leitura) => A.req('POST', `${URL_M}/${m.id}/concluir`, x.s.token, { data_conclusao: '2027-06-11', leitura });
    recusa(await concluir('1500'), 422, 'leitura_menor_que_anterior');
    const ok = await concluir('1545');
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal((await x.abastecer({ data_operacional: '2027-06-10', medidor_leitura: '1542' })).statusCode, 201);
    recusa(await x.abastecer({ data_operacional: '2027-06-12', medidor_leitura: '1544' }), 422, 'leitura_regressiva');
  });

  test('INT-06: a leitura errada já gravada não prende a correção do resto; corrigir a leitura ou a data confere de novo', async () => {
    const x = await cenario();
    const m = await x.lancarOk({ leitura: '1560' });
    await prisma().manutencaoBem.updateMany({ where: { cliente_id: x.s.c, id: m.id }, data: { leitura: 900 } });
    const texto = await x.corrigir(m.id, { descricao: 'Troca do filtro e do óleo', leitura: '900' });
    assert.equal(texto.statusCode, 200, texto.body);
    recusa(await x.corrigir(m.id, { leitura: '950' }), 422, 'leitura_menor_que_anterior');
    recusa(await x.corrigir(m.id, { data: '2027-06-09' }), 422, 'leitura_menor_que_anterior');
    const certa = await x.corrigir(m.id, { leitura: '1561' });
    assert.equal(certa.statusCode, 200, certa.body);
  });

  test('INT-06: o medidor do bem respeita a leitura da manutenção; trocado o tipo do medidor, a série é outra', async () => {
    const x = await cenario();
    await x.lancarOk({ leitura: '1600' });
    const bem = await x.s.bemAtual(x.s.trator);
    assert.equal(bem.medidor_operacional.leitura, '1600.0000');
    const patch = (medidor) => A.req('PATCH', `/bens-patrimoniais/${x.s.trator.id}`, x.s.token, { empresa_id: x.s.e1.id, versao: bem.versao, medidor });
    const abaixo = await patch({ tipo: 'HORIMETRO', leitura_atual: '1590', data_leitura: '2027-06-12' });
    assert.equal(abaixo.statusCode, 422, abaixo.body);
    assert.match(abaixo.json().message, /registrada por manutenção/);
    const tipo = await patch({ tipo: 'ODOMETRO', leitura_inicial: '10', data_leitura: '2027-06-12' });
    assert.equal(tipo.json().code, 'MEDIDOR_TIPO_IMUTAVEL', tipo.body);

    await prisma().bemPatrimonial.updateMany({
      where: { cliente_id: x.s.c, id: x.s.trator.id },
      data: { medidor_tipo: 'ODOMETRO', medidor_unidade: 'km', medidor_leitura_atual: 10, medidor_leitura_inicial: 10, medidor_data_leitura: new Date('2027-06-11T00:00:00.000Z') },
    });
    await x.lancarOk({ data: '2027-06-12', leitura: '20' });
  });
});

describe('D-PROD-702 — a versão na correção da manutenção', () => {
  test('INT-11: a segunda pessoa com a versão antiga recebe 409; a repetição da mesma correção não; sem versão grava', async () => {
    const x = await cenario();
    const m = await x.lancarOk({});
    const versao = m.updatedAt;
    const um = await x.corrigir(m.id, { descricao: 'Filtro de ar', versao_esperada: versao });
    assert.equal(um.statusCode, 200, um.body);
    const dois = await x.corrigir(m.id, { descricao: 'Filtro de óleo', versao_esperada: versao });
    assert.deepEqual([dois.statusCode, dois.json().code], [409, 'REGISTRO_VERSAO_CONFLITO'], dois.body);
    const repetida = await x.corrigir(m.id, { descricao: 'Filtro de ar', versao_esperada: versao });
    assert.equal(repetida.statusCode, 200, repetida.body);
    const antigo = await x.corrigir(m.id, { descricao: 'Filtro de óleo' });
    assert.equal(antigo.statusCode, 200, antigo.body);
    assert.equal(antigo.json().descricao, 'Filtro de óleo');
  });
});
