/**
 * Duas pessoas editando o mesmo produto, setor, marca, local, unidade ou bebedouro: quem salva por último com a versão
 * velha recebe 409 e nada é gravado (antes apagava a edição da outra sem aviso). Sem versão (app antigo), grava como antes.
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
beforeEach(limparBanco);

const req = (metodo, url, token, payload) => app.inject({ method: metodo, url, headers: { authorization: `Bearer ${token}` }, ...(payload !== undefined ? { payload } : {}) });
const esperar = () => new Promise((r) => setTimeout(r, 5));
const conta = async () => {
  const c = await criarTenant();
  const { corpo } = await autenticarNoApp(app, c.credenciais);
  const empresa = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  return { ...c, token: corpo.token, empresa };
};
const criar = async (c, url, corpo) => {
  const r = await req('POST', url, c.token, corpo);
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
};

const CASOS = [
  ['/setores', (e) => ({ empresa_id: e, nome: 'RETIRO', tipo: 'Próprio' }), { nome: 'RETIRO 1', area_total: 12.5 }, { nome: 'RETIRO 2' }],
  ['/marcas', (e) => ({ empresa_id: e, nome: 'ALFA' }), { nome: 'ALFA 1' }, { nome: 'ALFA 2' }],
  ['/unidades-medida', () => ({ sigla: 'CX', descricao: 'CAIXA' }), { descricao: 'CAIXA 1' }, { descricao: 'CAIXA 2' }],
  ['/locais-estoque', () => ({ nome: 'GALPÃO' }), { nome: 'GALPÃO 1' }, { nome: 'GALPÃO 2' }],
  ['/bebedouros', (e) => ({ empresa_id: e, nome: 'B1', tipo: 'Australiano', capacidade_litros: 100 }), { nome: 'B1 A', capacidade_litros: 200 }, { nome: 'B1 B' }],
  ['/produtos', (e) => ({ empresa_id: e, nome_produto: 'SAL', unidade_medida: 'KG' }), { nome_produto: 'SAL 1', percentual_consumo_pv: 0.123456 }, { nome_produto: 'SAL 2' }],
];

describe('versão nos cadastros', () => {
  for (const [base, novo, a, b] of CASOS) {
    test(`${base}: a versão velha não apaga a edição de outra pessoa`, async () => {
      const c = await conta();
      const registro = await criar(c, base, novo(c.empresa.id));
      const url = `${base}/${registro.id}`;
      await esperar();
      const vista = await req('PATCH', url, c.token, { ...a, versao_esperada: registro.updated_date });
      assert.equal(vista.statusCode, 200, vista.body);
      await esperar();
      const repetida = await req('PATCH', url, c.token, { ...a, versao_esperada: registro.updated_date });
      assert.equal(repetida.statusCode, 200, `a mesma edição repetida (resposta perdida) não é conflito: ${repetida.body}`);
      const velha = await req('PATCH', url, c.token, { ...b, versao_esperada: registro.updated_date });
      assert.equal(velha.statusCode, 409, velha.body);
      assert.equal(velha.json().code, 'REGISTRO_VERSAO_CONFLITO');
      const nova = await req('PATCH', url, c.token, { ...b, versao_esperada: repetida.json().updated_date });
      assert.equal(nova.statusCode, 200, nova.body);
      const semVersao = await req('PATCH', url, c.token, a);
      assert.equal(semVersao.statusCode, 200, `app antigo, sem versão: ${semVersao.body}`);
    });
  }

  test('produto: o estoque que mudou no meio não é conflito; a edição do cadastro é', async () => {
    const c = await conta();
    const p = await criar(c, '/produtos', { empresa_id: c.empresa.id, nome_produto: 'MILHO', unidade_medida: 'KG' });
    await esperar();
    // O que o motor de estoque faz a cada movimento: muda o saldo e, com ele, o `updatedAt`.
    await prisma().produto.update({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: p.id } }, data: { estoque_atual: 10 } });
    const r = await req('PATCH', `/produtos/${p.id}`, c.token, { nome_produto: 'MILHO 1', versao_esperada: p.updated_date });
    assert.equal(r.statusCode, 200, r.body);
    const velha = await req('PATCH', `/produtos/${p.id}`, c.token, { nome_produto: 'MILHO 2', versao_esperada: p.updated_date });
    assert.equal(velha.statusCode, 409, velha.body);
  });
});
