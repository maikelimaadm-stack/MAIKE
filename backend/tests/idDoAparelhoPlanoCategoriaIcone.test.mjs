/**
 * Id gerado no aparelho nos cadastros que ainda gravavam em dobro quando a resposta se perdia: plano de manutenção do
 * bem, categoria de manejo e ícone do mapa. O parceiro e o bem já o aceitavam no servidor (só a tela não o mandava):
 * entram na repetição e na outra conta.
 *
 * - a mesma criação repetida devolve o MESMO registro (uma linha só), também com as duas ao mesmo tempo;
 * - o mesmo id em outra conta: 409 ID_DO_APARELHO_EM_USO, sem nada da dona na resposta;
 * - criado e depois excluído: 409 ID_DO_APARELHO_EXCLUIDO, não recria (o ícone não se apaga: excluir é inativar);
 * - sem id (app antigo), o servidor gera, e duas criações iguais continuam sendo duas.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger, criarCurvaGanhoDeTeste } from './helpers.mjs';
import { comPapelNaoDono } from './papelNaoDono.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => /** @type {any} */ (getPrismaClient());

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

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: { authorization: `Bearer ${token}` }, ...(payload !== undefined ? { payload } : {}) });

let seq = 0;
/** Administrador com uma fazenda, um implemento e uma curva de ganho. */
const conta = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const cliente_id = adm.cliente.id;
  const empresa = await criarEmpresaNoLedger(prisma(), {
    data: { cliente_id, numero_empresa: 1, apelido: 'FAZ', nome: `Fazenda ${cliente_id}`, fuso_horario: 'America/Sao_Paulo' },
  });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  seq += 1;
  const familia = await prisma().familiaPatrimonial.create({ data: { cliente_id, codigo: `IMP_ID${seq}`, nome: `Implementos ${seq}`, natureza: 'IMPLEMENTO' } });
  const tipo = await prisma().tipoPatrimonial.create({ data: { cliente_id, familia_id: familia.id, codigo: `CARRETA_ID${seq}`, nome: 'Carreta' } });
  const bem = await prisma().bemPatrimonial.create({ data: { cliente_id, empresa_id: empresa.id, numero: `B-${seq}`, nome: 'Carreta 1', natureza: 'IMPLEMENTO', familia_id: familia.id, tipo_id: tipo.id } });
  const curva = await criarCurvaGanhoDeTeste(prisma(), { clienteId: cliente_id, empresaId: empresa.id });
  return { clienteId: cliente_id, token: corpo.token, empresaId: empresa.id, tipoId: tipo.id, bemId: bem.id, curvaId: curva.id };
};

const PLANO = { url: '/planos-manutencao-bem', modelo: 'planoManutencaoBem', corpo: (c) => ({ empresa_id: c.empresaId, bem_id: c.bemId, nome: 'TROCA DE ÓLEO', intervalo_dias: 180 }) };
const CATEGORIA = {
  url: '/categorias-manejo', modelo: 'categoriaManejo',
  corpo: (c) => ({ empresa_id: c.empresaId, nome: 'NOVILHA DO CAMPO', especie: 'Bovino', sexo: 'Fêmea', idade_minima_meses: 0, idade_maxima_meses: 8, curva_ganho_id: c.curvaId, ativo: true }),
};
const ICONE = { url: '/configuracao-icones', modelo: 'configuracaoIcone', corpo: () => ({ tipo_entidade: 'Ponto', categoria: 'PORTEIRA DO CAMPO', icone_url: 'data:image/png;base64,AAAA', ativo: true }) };
const PARCEIRO = { url: '/parceiros', modelo: 'fornecedor', corpo: (c) => ({ empresa_id: c.empresaId, tipo_pessoa: 'Física', nome: 'JOÃO DO CAMPO', papeis: ['fornecedor'] }) };
const BEM = { url: '/bens-patrimoniais', modelo: 'bemPatrimonial', corpo: (c) => ({ empresa_id: c.empresaId, natureza: 'IMPLEMENTO', tipo_id: c.tipoId, nome: 'CARRETA DO CAMPO' }) };
const TODOS = [PLANO, CATEGORIA, ICONE, PARCEIRO, BEM];

const linhas = (modelo, clienteId) => prisma()[modelo].count({ where: { cliente_id: clienteId } });

describe('id do aparelho no plano, na categoria de manejo e no ícone', () => {
  test('a mesma criação repetida devolve o mesmo registro, uma linha só', async () => {
    const c = await conta();
    for (const { url, modelo, corpo } of TODOS) {
      const id = randomUUID();
      const antes = await linhas(modelo, c.clienteId);
      const r1 = await req('POST', url, c.token, { ...corpo(c), id });
      assert.equal(r1.statusCode, 201, `${url}: ${r1.body}`);
      assert.equal(r1.json().id, id, `${url}: grava com o id do aparelho`);
      const r2 = await req('POST', url, c.token, { ...corpo(c), id });
      assert.equal(r2.statusCode, 201, `${url} repetida: ${r2.body}`);
      assert.deepEqual(r2.json(), r1.json(), `${url}: devolve o mesmo registro`);
      assert.equal(await linhas(modelo, c.clienteId), antes + 1, `${url}: uma linha só`);
    }
  });

  test('o mesmo id em outra conta: recusa sem revelar nada da dona', async () => {
    const a = await conta();
    const b = await conta();
    for (const { url, modelo, corpo } of TODOS) {
      const id = randomUUID();
      assert.equal((await req('POST', url, a.token, { ...corpo(a), id })).statusCode, 201, url);
      const antesB = await linhas(modelo, b.clienteId);
      const r = await req('POST', url, b.token, { ...corpo(b), id });
      assert.equal(r.statusCode, 409, `${url}: ${r.body}`);
      assert.equal(r.json().code, 'ID_DO_APARELHO_EM_USO', url);
      assert.doesNotMatch(r.body, new RegExp(`${a.empresaId}|${a.clienteId}|DO CAMPO|ÓLEO`), `${url}: nada da outra conta vaza`);
      assert.equal(await linhas(modelo, b.clienteId), antesB, `${url}: nada gravado na outra conta`);
    }
  });

  test('criado e depois excluído: não recria', async () => {
    const c = await conta();
    for (const { url, corpo } of [PLANO, CATEGORIA]) {
      const id = randomUUID();
      assert.equal((await req('POST', url, c.token, { ...corpo(c), id })).statusCode, 201, url);
      const ex = await req('DELETE', `${url}/${id}`, c.token);
      assert.ok(ex.statusCode < 300, `${url} exclusão: ${ex.body}`);
      const r = await req('POST', url, c.token, { ...corpo(c), id });
      assert.equal(r.statusCode, 409, `${url}: ${r.body}`);
      assert.equal(r.json().code, 'ID_DO_APARELHO_EXCLUIDO', url);
      const lista = (await req('GET', `${url}?empresa_id=${c.empresaId}`, c.token)).json();
      assert.equal(lista.filter((x) => x.id === id).length, 0, `${url}: segue excluído`);
    }
  });

  test('sem id (app antigo), o servidor gera, e duas criações são duas', async () => {
    const c = await conta();
    for (const { url, corpo } of [PLANO, CATEGORIA, ICONE]) {
      const r1 = await req('POST', url, c.token, corpo(c));
      const r2 = await req('POST', url, c.token, corpo(c));
      assert.deepEqual([r1.statusCode, r2.statusCode], [201, 201], `${url}: ${r1.body} ${r2.body}`);
      assert.notEqual(r1.json().id, r2.json().id, url);
    }
  });

  test('duas ao mesmo tempo com o mesmo id, como em produção: uma linha só', async () => {
    const c = await conta();
    await comPapelNaoDono(async () => {
      for (const { url, modelo, corpo } of [PLANO, CATEGORIA, ICONE]) {
        const id = randomUUID();
        const antes = await linhas(modelo, c.clienteId);
        const rs = await Promise.all([1, 2].map(() => req('POST', url, c.token, { ...corpo(c), id })));
        for (const r of rs) {
          assert.equal(r.statusCode, 201, `${url}: ${r.body}`);
          assert.equal(r.json().id, id, url);
        }
        assert.equal(await linhas(modelo, c.clienteId), antes + 1, `${url}: uma linha só`);
      }
    });
  });
});
