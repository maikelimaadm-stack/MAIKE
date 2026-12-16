/**
 * D-PROD-590 — etiquetas QR e NFC. Sem banco: leitura do código, mapa igual ao catálogo, origem pública.
 * PostgreSQL real: a rota abre o item certo, com as operações permitidas, e nada fora do tenant, da empresa
 * ou da permissão. Ler não grava nada.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { CATALOGO } from '../src/catalogoSistema/catalogoSistema.js';
import {
  LEITURA_DOS_CADASTROS, codigoDaEtiqueta, enderecoDaEtiqueta, lerCodigo, montarLeituras, origemPublica,
} from '../src/modules/etiquetas/etiquetaService.js';

describe('sem banco', () => {
  test('lê o código curto e o endereço; recusa o resto', () => {
    assert.deepEqual(lerCodigo('MAK1:local_estoque:abc_1-2'), { cadastro: 'local_estoque', id: 'abc_1-2' });
    assert.deepEqual(lerCodigo('  https://app.exemplo.com/e/produto/x9 '), { cadastro: 'produto', id: 'x9' });
    assert.deepEqual(lerCodigo(enderecoDaEtiqueta('https://a.b', 'bem_patrimonial', 'z')), { cadastro: 'bem_patrimonial', id: 'z' });
    for (const ruim of ['', 'MAK1:produto', 'MAK1:produto:a:b', 'MAK2:produto:a', 'MAK1:Produto:a', 'MAK1:produto:../x',
      'https://a.b/e/produto', 'https://a.b/x/produto/a', 'https://a.b/e/produto/a/b', 'javascript:alert(1)', 'ftp://a.b/e/produto/a',
      'https://a.b/e/produto/%2E%2E%2Fx', 'MAK1:produto:' + 'a'.repeat(65), 'x'.repeat(600), null, 42]) {
      assert.throws(() => lerCodigo(ruim), (e) => e.code === 'REQUEST_VALIDATION_FAILED', String(ruim));
    }
    assert.equal(codigoDaEtiqueta('produto', 'a'), 'MAK1:produto:a');
  });

  test('todo cadastro do catálogo tem leitura, e o mapa confere com o Prisma', () => {
    assert.deepEqual(Object.keys(LEITURA_DOS_CADASTROS).sort(), CATALOGO.cadastros.map((c) => c.id).sort());
    assert.equal(montarLeituras().size, CATALOGO.cadastros.length);
    const semLeitura = { ...LEITURA_DOS_CADASTROS }; delete semLeitura.produto;
    assert.throws(() => montarLeituras(CATALOGO, semLeitura), /produto: sem leitura/);
    assert.throws(() => montarLeituras(CATALOGO, { ...LEITURA_DOS_CADASTROS, produto: { nome: 'nao_existe', apoio: null, por_empresa: true } }), /nao_existe/);
    assert.throws(() => montarLeituras(CATALOGO, { ...LEITURA_DOS_CADASTROS, local_estoque: { nome: 'nome', apoio: null, por_empresa: true } }), /empresa_id/);
    assert.throws(() => montarLeituras(CATALOGO, { ...LEITURA_DOS_CADASTROS, inventado: { nome: 'nome', apoio: null, por_empresa: false } }), /sem cadastro/);
  });

  test('origem pública: ETIQUETA_ORIGEM, senão a primeira do FRONTEND_ORIGINS', () => {
    assert.equal(origemPublica({ ETIQUETA_ORIGEM: 'https://app.mak.com/qualquer' }), 'https://app.mak.com');
    assert.equal(origemPublica({ FRONTEND_ORIGINS: 'https://a.com,https://b.com' }), 'https://a.com');
    assert.equal(origemPublica({ ETIQUETA_ORIGEM: 'javascript:x' }), null);
    assert.equal(origemPublica({ ETIQUETA_ORIGEM: 'https://u:s@a.com' }), null);
    assert.equal(origemPublica({}), null);
  });
});

describe('PostgreSQL', () => {
  /** @type {import('fastify').FastifyInstance} */
  let app;
  const prisma = () => getPrismaClient();
  before(async () => { app = await criarApp(); await app.ready(); });
  after(async () => { await app.close(); await encerrar(); });
  beforeEach(async () => { await limparBanco(); });

  let seq = 0;
  const cenario = async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const c = adm.cliente.id;
    const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
    const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
    const ureia = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: 'Ureia', unidade_principal_estoque: 'KG' } });
    const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
    const { corpo } = await autenticarNoApp(app, adm.credenciais);
    return { adm, c, e, e2, ureia, galpao, token: corpo.token };
  };
  const resolver = (token, query) => app.inject({ method: 'GET', url: '/etiquetas/resolver', query, headers: token ? { authorization: `Bearer ${token}` } : {} });

  test('o depósito abre em qualquer empresa da conta, com as operações dele', async () => {
    const x = await cenario();
    const antes = await prisma().auditLog.count();
    for (const empresa of [x.e.id, x.e2.id]) {
      const r = await resolver(x.token, { codigo: `MAK1:local_estoque:${x.galpao.id}`, empresa_id: empresa });
      assert.equal(r.statusCode, 200, r.body);
      const b = r.json();
      assert.deepEqual(b.cadastro.id, 'local_estoque');
      assert.equal(b.cadastro.modulo, 'estoque');
      assert.deepEqual(b.item, { id: x.galpao.id, nome: 'Galpão', apoio: x.galpao.numero_local, ativo: true });
      assert.equal(b.etiqueta.codigo, `MAK1:local_estoque:${x.galpao.id}`);
      assert.equal(b.etiqueta.endereco, `http://localhost:5173/e/local_estoque/${x.galpao.id}`);
      const ops = b.operacoes.map((o) => o.id);
      assert.ok(ops.includes('estoque.saldo.consultar') && ops.includes('estoque.saida.confirmar'), ops.join());
      assert.equal(b.operacoes.find((o) => o.id === 'estoque.saida.confirmar').campo_do_item, 'itens[].local_estoque_id');
    }
    assert.equal(await prisma().auditLog.count(), antes, 'ler não grava');
  });

  test('o produto só abre na empresa dele; pelo endereço também', async () => {
    const x = await cenario();
    const ok = await resolver(x.token, { codigo: `https://qualquer.site/e/produto/${x.ureia.id}`, empresa_id: x.e.id });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(ok.json().item.nome, 'Ureia');
    const outra = await resolver(x.token, { codigo: `MAK1:produto:${x.ureia.id}`, empresa_id: x.e2.id });
    assert.equal(outra.statusCode, 404);
    assert.equal(outra.json().code, 'ETIQUETA_NAO_ENCONTRADA');
  });

  test('item que não existe, de outro tenant ou cadastro desconhecido: 404 igual', async () => {
    const x = await cenario();
    const y = await cenario();
    for (const codigo of [`MAK1:local_estoque:naoexiste`, `MAK1:local_estoque:${y.galpao.id}`, `MAK1:inventado:${x.galpao.id}`]) {
      const r = await resolver(x.token, { codigo, empresa_id: x.e.id });
      assert.equal(r.statusCode, 404, codigo);
      assert.equal(r.json().code, 'ETIQUETA_NAO_ENCONTRADA');
    }
    const empresaAlheia = await resolver(x.token, { codigo: `MAK1:local_estoque:${x.galpao.id}`, empresa_id: y.e.id });
    assert.equal(empresaAlheia.statusCode, 404);
  });

  test('quem não lê o Estoque não descobre o item', async () => {
    const x = await cenario();
    const hash = (await prisma().usuario.findUnique({ where: { id: x.adm.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
    await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Op', modulos_permitidos: ['suporte-mapa'], permissoes_telas: [] } });
    const { corpo } = await autenticarNoApp(app, { login, senha: x.adm.credenciais.senha });
    const r = await resolver(corpo.token, { codigo: `MAK1:local_estoque:${x.galpao.id}`, empresa_id: x.e.id });
    assert.equal(r.statusCode, 404);
  });

  test('sem login 401; código ruim e chave extra 400', async () => {
    const x = await cenario();
    assert.equal((await resolver(null, { codigo: `MAK1:local_estoque:${x.galpao.id}`, empresa_id: x.e.id })).statusCode, 401);
    const ruim = await resolver(x.token, { codigo: 'MAK1:local_estoque:../a', empresa_id: x.e.id });
    assert.equal(ruim.statusCode, 400);
    assert.equal(ruim.json().code, 'REQUEST_VALIDATION_FAILED');
    assert.equal((await resolver(x.token, { codigo: `MAK1:local_estoque:${x.galpao.id}`, empresa_id: x.e.id, cliente_id: x.c })).statusCode, 400);
  });
});
