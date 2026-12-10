/**
 * O modelo de processo é só a atividade (decisão do proprietário): nome, vale para, descrição, ativo e as etapas
 * (tipo de atividade, dias depois da anterior, observação). Sem produto e sem dose. Contra PostgreSQL real e HTTP
 * autenticado (`app.inject`).
 *
 * - salvar (criar e editar) com `produtos` numa etapa (app antigo) → 2xx; o servidor ignora; a resposta não tem
 *   `produtos`; a tabela antiga dos produtos do modelo continua vazia;
 * - modelo antigo com linhas de produto (gravadas antes) abre sem mostrar produto e salva normal;
 * - outro cliente não lê nem edita o modelo.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();

before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

let seq = 0;

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const ureia = await prisma().produto.create({
    data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: 'Ureia', unidade_principal_estoque: 'KG' },
  });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const token = corpo.token;
  /** @param {string} method @param {string} url @param {unknown} [payload] */
  const req = (method, url, payload) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const g = await req('POST', '/grupos-atividade', { nome_grupo: 'Preparo de solo' });
  assert.equal(g.statusCode, 201, g.body);
  /** @param {string} nome @param {boolean} pede_produto */
  const tipo = async (nome, pede_produto) => {
    const r = await req('POST', '/tipos-atividade', { nome, grupo_atividade_id: g.json().id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const tipoAdubacao = await tipo('Adubação', true);
  const tipoGradagem = await tipo('Gradagem', false);
  return { c, ureia, req, tipoAdubacao, tipoGradagem };
};

/** Nenhuma etapa devolvida tem `produtos` (nem chave com produto ou dose). @param {any} modelo */
const semProdutoNaResposta = (modelo) => {
  for (const etapa of modelo.etapas) {
    assert.equal(Object.prototype.hasOwnProperty.call(etapa, 'produtos'), false, JSON.stringify(etapa));
    assert.equal(Object.keys(etapa).some((k) => k.includes('dose') || k.startsWith('produto')), false, JSON.stringify(etapa));
  }
};

const linhasDeProdutoDoModelo = () => prisma().modeloProcessoEtapaProduto.count();

describe('Modelo de processo sem produtos', () => {
  test('criar e editar com `produtos` numa etapa: 2xx, o servidor ignora e nada é gravado', async () => {
    const x = await cenario();
    const produtos = [{ produto_id: x.ureia.id, dose_por_ha: '2' }];
    const criado = await x.req('POST', '/modelos-processo', {
      nome: 'Reforma', vale_para: 'PASTAGEM',
      etapas: [{ tipo_atividade_id: x.tipoAdubacao.id, produtos }, { tipo_atividade_id: x.tipoGradagem.id, dias_apos_anterior: 5, produtos: [] }],
    });
    assert.equal(criado.statusCode, 201, criado.body);
    const modelo = criado.json();
    assert.deepEqual(modelo.etapas.map((e) => [e.ordem, e.tipo_atividade_nome, e.dias_apos_anterior]), [[1, 'ADUBAÇÃO', 0], [2, 'GRADAGEM', 5]]);
    semProdutoNaResposta(modelo);
    assert.equal(await linhasDeProdutoDoModelo(), 0);

    // Qualquer coisa em `produtos` é ignorada (até produto que não existe ou em etapa que não pede produto).
    const editado = await x.req('PATCH', `/modelos-processo/${modelo.id}`, {
      etapas: [
        { tipo_atividade_id: x.tipoGradagem.id, produtos: [{ produto_id: 'nao-existe', dose_por_ha: '0' }] },
        { tipo_atividade_id: x.tipoAdubacao.id, dias_apos_anterior: 3, observacao: 'com cuidado', produtos },
      ],
    });
    assert.equal(editado.statusCode, 200, editado.body);
    assert.deepEqual(editado.json().etapas.map((e) => [e.ordem, e.tipo_atividade_nome, e.dias_apos_anterior, e.observacao]), [
      [1, 'GRADAGEM', 0, null],
      [2, 'ADUBAÇÃO', 3, 'COM CUIDADO'],
    ]);
    semProdutoNaResposta(editado.json());
    assert.equal(await linhasDeProdutoDoModelo(), 0);

    // A lista também não devolve produto.
    const lista = await x.req('GET', '/modelos-processo');
    assert.equal(lista.statusCode, 200, lista.body);
    assert.equal(lista.json().length, 1);
    semProdutoNaResposta(lista.json()[0]);

    // `produtos` continua tendo de ser uma lista (até 50 itens): fora disso, 400.
    const naoLista = await x.req('PATCH', `/modelos-processo/${modelo.id}`, { etapas: [{ tipo_atividade_id: x.tipoGradagem.id, produtos: { produto_id: 'x' } }] });
    assert.equal(naoLista.statusCode, 400, naoLista.body);
    const demais = await x.req('PATCH', `/modelos-processo/${modelo.id}`, {
      etapas: [{ tipo_atividade_id: x.tipoGradagem.id, produtos: Array.from({ length: 51 }, () => ({})) }],
    });
    assert.equal(demais.statusCode, 400, demais.body);
  });

  test('modelo antigo com produto gravado na tabela antiga abre sem produto e salva normal', async () => {
    const x = await cenario();
    const criado = await x.req('POST', '/modelos-processo', {
      nome: 'Antigo', vale_para: 'PASTAGEM',
      etapas: [{ tipo_atividade_id: x.tipoAdubacao.id }, { tipo_atividade_id: x.tipoGradagem.id, dias_apos_anterior: 7 }],
    });
    assert.equal(criado.statusCode, 201, criado.body);
    const modelo = criado.json();
    // Como ficou um modelo gravado antes da mudança: uma linha de produto previsto na etapa 1.
    await prisma().modeloProcessoEtapaProduto.create({
      data: { cliente_id: x.c, modelo_processo_etapa_id: modelo.etapas[0].id, ordem: 1, produto_id: x.ureia.id, dose_por_ha: '2.5' },
    });
    assert.equal(await linhasDeProdutoDoModelo(), 1);

    const lista = await x.req('GET', '/modelos-processo');
    assert.equal(lista.statusCode, 200, lista.body);
    const aberto = lista.json().find((m) => m.id === modelo.id);
    assert.deepEqual(aberto.etapas.map((e) => [e.ordem, e.tipo_atividade_nome, e.dias_apos_anterior]), [[1, 'ADUBAÇÃO', 0], [2, 'GRADAGEM', 7]]);
    semProdutoNaResposta(aberto);

    // Salvar só o nome: passa; as etapas são regravadas sem produto (a linha antiga sai junto com a etapa velha).
    const renomeado = await x.req('PATCH', `/modelos-processo/${modelo.id}`, { nome: 'Antigo renomeado' });
    assert.equal(renomeado.statusCode, 200, renomeado.body);
    assert.equal(renomeado.json().nome, 'ANTIGO RENOMEADO');
    assert.deepEqual(renomeado.json().etapas.map((e) => [e.ordem, e.tipo_atividade_nome, e.dias_apos_anterior]), [[1, 'ADUBAÇÃO', 0], [2, 'GRADAGEM', 7]]);
    semProdutoNaResposta(renomeado.json());
    assert.equal(await linhasDeProdutoDoModelo(), 0);

    // Salvar com as etapas (o formulário manda a lista inteira): passa, e nada de produto é gravado.
    await prisma().modeloProcessoEtapaProduto.create({
      data: { cliente_id: x.c, modelo_processo_etapa_id: renomeado.json().etapas[0].id, ordem: 1, produto_id: x.ureia.id, dose_por_ha: '1' },
    });
    const comEtapas = await x.req('PATCH', `/modelos-processo/${modelo.id}`, {
      descricao: 'nova', etapas: [{ tipo_atividade_id: x.tipoAdubacao.id, produtos: [] }, { tipo_atividade_id: x.tipoGradagem.id, dias_apos_anterior: 10 }],
    });
    assert.equal(comEtapas.statusCode, 200, comEtapas.body);
    assert.equal(comEtapas.json().descricao, 'NOVA');
    semProdutoNaResposta(comEtapas.json());
    assert.equal(await linhasDeProdutoDoModelo(), 0);

    // O produto que estava na tabela antiga pode ser excluído do cadastro (o modelo não segura mais).
    const del = await x.req('DELETE', `/produtos/${x.ureia.id}`);
    assert.equal(del.statusCode, 204, del.body);
  });

  test('isolamento: outro cliente não lê nem edita o modelo', async () => {
    const a = await cenario();
    const b = await cenario();
    const criado = await a.req('POST', '/modelos-processo', {
      nome: 'Só do A', vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: a.tipoAdubacao.id, produtos: [{ produto_id: a.ureia.id, dose_por_ha: '2' }] }],
    });
    assert.equal(criado.statusCode, 201, criado.body);
    const id = criado.json().id;

    const listaB = await b.req('GET', '/modelos-processo');
    assert.equal(listaB.statusCode, 200, listaB.body);
    assert.deepEqual(listaB.json(), []);
    const editB = await b.req('PATCH', `/modelos-processo/${id}`, { nome: 'Invadido' });
    assert.equal(editB.statusCode, 404, editB.body);
    const delB = await b.req('DELETE', `/modelos-processo/${id}`);
    assert.equal(delB.statusCode, 404, delB.body);

    const listaA = await a.req('GET', '/modelos-processo');
    assert.deepEqual(listaA.json().map((m) => m.nome), ['SÓ DO A']);
    assert.equal(await linhasDeProdutoDoModelo(), 0);
  });
});
