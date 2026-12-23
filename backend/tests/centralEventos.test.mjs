/**
 * MAK IA etapa 3 — central de eventos (D-PROD-588).
 *
 * Sem banco: o mapa sai do catálogo e reprova declaração errada; cursor; tipos pela permissão.
 * Com PostgreSQL real: uma entrada e a exclusão dela, lançadas pela rota de verdade, viram eventos na ordem,
 * só da empresa e do tenant da sessão, só para quem pode ler o Estoque, pelo cursor sem repetir nem pular,
 * respeitando o atraso de segurança e o filtro de tipos. Nada é gravado pela leitura.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { construirAuthContext } from '../src/shared/auth/authContext.js';
import { CATALOGO } from '../src/catalogoSistema/catalogoSistema.js';
import {
  FONTES, montarFontes, tiposPermitidos, descreverTipos, codificarCursor, decodificarCursor, lerEventos,
} from '../src/centralEventos/centralEventos.js';

describe('central de eventos — sem banco (D-PROD-588)', () => {
  test('cada evento declarado no catálogo vira um tipo, com a ação de auditoria da operação de origem', () => {
    const declarados = CATALOGO.modulos.flatMap((m) => (m.eventos ?? []).map((e) => e.id)).sort();
    assert.deepEqual(FONTES.map((f) => f.tipo).sort(), declarados);
    const entrada = FONTES.find((f) => f.tipo === 'estoque.entrada_confirmada');
    assert.deepEqual([entrada.entidade, entrada.acao, entrada.origem, entrada.modulo], ['EntradaEstoque', 'entrada_estoque.confirmar', 'estoque.entrada.confirmar', 'estoque']);
    assert.ok(descreverTipos().every((t) => !('leituras' in t)));
  });

  const catalogoCom = (mexer) => {
    const c = structuredClone({ modulos: CATALOGO.modulos });
    mexer(c.modulos[0]);
    return { modulos: c.modulos, operacoes: c.modulos.flatMap((m) => m.operacoes.map((op) => ({ ...op, modulo: m.id }))) };
  };
  const reprova = (mexer, trecho) => assert.throws(() => montarFontes(catalogoCom(mexer)), (e) => e instanceof Error && e.message.includes(trecho));

  test('declaração errada reprova a central inteira', () => {
    reprova((m) => { m.eventos[0].origem = 'nao.existe'; }, 'operação de origem inexistente');
    reprova((m) => { m.operacoes.find((o) => o.id === m.eventos[0].origem).emite = []; }, 'não declara que emite');
    reprova((m) => { m.operacoes.find((o) => o.id === m.eventos[0].origem).auditoria = ['a', 'b']; }, 'exatamente uma ação de auditoria');
    reprova((m) => { m.eventos[0].entidade = 'Inexistente'; }, 'sem cliente_id, id e empresa_id');
    reprova((m) => { m.eventos[0].entidade = 'Usuario'; }, 'sem cliente_id, id e empresa_id');
    reprova((m) => { m.operacoes = m.operacoes.map((o) => (o.tipo === 'leitura' ? { ...o, tipo: 'previa' } : o)); }, 'sem operação de leitura');
    reprova((m) => { m.eventos.push({ ...m.eventos[0], id: 'estoque.copia' }); m.operacoes.find((o) => o.id === m.eventos[0].origem).emite.push('estoque.copia'); }, 'mesma entidade e ação');
  });

  test('D-PROD-808: um tipo da entidade é um fato; o sem tipo e o campo que não existe reprovam', () => {
    const rebanho = CATALOGO.modulos.findIndex((m) => m.id === 'rebanho');
    const com = (mexer) => { const c = structuredClone({ modulos: CATALOGO.modulos }); mexer(c.modulos[rebanho]); return { modulos: c.modulos, operacoes: c.modulos.flatMap((m) => m.operacoes.map((op) => ({ ...op, modulo: m.id }))) }; };
    const erra = (mexer, trecho) => assert.throws(() => montarFontes(com(mexer)), (e) => e instanceof Error && e.message.includes(trecho));
    assert.equal(FONTES.filter((f) => f.entidade === 'EventoRebanho').length, 6);
    erra((m) => { delete m.eventos[0].onde; }, 'mesma entidade e ação');
    erra((m) => { delete m.eventos.at(-1).onde; }, 'mesma entidade e ação');
    erra((m) => { m.eventos[1].onde = { ...m.eventos[0].onde }; }, 'mesma entidade e ação');
    erra((m) => { m.eventos[0].onde.campo = 'nao_existe'; }, 'sem o campo de texto');
    erra((m) => { m.eventos[0].onde.campo = 'dados'; }, 'sem o campo de texto');
    erra((m) => { m.eventos[0].registro = { entidade: 'Inexistente', em: 'x' }; }, 'registro de entidade inexistente');
    const financeiro = CATALOGO.modulos.findIndex((m) => m.id === 'financeiro');
    const outro = structuredClone({ modulos: CATALOGO.modulos });
    outro.modulos[financeiro].eventos.find((e) => e.tambem).tambem = ['financeiro.nao_existe'];
    assert.throws(() => montarFontes({ modulos: outro.modulos, operacoes: outro.modulos.flatMap((m) => m.operacoes.map((op) => ({ ...op, modulo: m.id }))) }), /outra origem sem exatamente uma ação/);
  });

  test('cursor: ida e volta; texto estranho é 400', () => {
    const c = codificarCursor({ t: '2026-12-16T10:00:00.000Z', i: 'abc' });
    assert.deepEqual(decodificarCursor(c), { t: new Date('2026-12-16T10:00:00.000Z'), i: 'abc' });
    assert.equal(decodificarCursor(null), null);
    for (const ruim of ['xx', codificarCursor({ t: 'ontem', i: 'a' }), Buffer.from('{"t":"2026-01-01"}').toString('base64url'), 5]) {
      assert.throws(() => decodificarCursor(ruim), (e) => e.code === 'REQUEST_VALIDATION_FAILED');
    }
  });

  test('tipos pela permissão: quem lê o Estoque vê os do Estoque; sem nada, nenhum', () => {
    const tela = (id, visualizar) => ({ modulo_id: 'suporte-mapa', tela_id: id, visualizar, novo: false, salvar: false, editar: false, excluir: false });
    const aut = (linhas) => ({ ativo: true, adminReal: false, registro: { modulos_permitidos: ['suporte-mapa'], permissoes_telas: linhas } });
    const soEstoque = tiposPermitidos(/** @type {any} */ (aut([tela('sup-estoque', true)])));
    assert.ok(soEstoque.length > 0 && soEstoque.every((f) => f.modulo === 'estoque'));
    assert.equal(tiposPermitidos(/** @type {any} */ (aut([]))).length, 0);
  });
});

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
let seq = 0;

describe('central de eventos — PostgreSQL (D-PROD-588)', () => {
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

  const cenario = async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const c = adm.cliente.id;
    const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
    const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
    const produto = (emp) => prisma().produto.create({ data: { cliente_id: c, empresa_id: emp, numero_produto: String(++seq + 1000), nome_produto: `Ureia ${seq}`, unidade_principal_estoque: 'KG' } });
    const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
    const ureia = await produto(e.id);
    const ureia2 = await produto(e2.id);
    const { corpo } = await autenticarNoApp(app, adm.credenciais);
    const motivos = (await chamar('GET', '/estoque/motivos-entrada', corpo.token)).json().items;
    const implantacao = motivos.find((m) => m.nome === 'Saldo de implantação').id;
    const contexto = { auth: construirAuthContext({ cliente_id: c, usuario_id: adm.usuario.id, login: adm.credenciais.login }), requestId: `t-${randomUUID()}` };
    const entrar = async (emp = e, prod = ureia) => {
      const r = await chamar('POST', '/estoque/entradas', corpo.token, {
        empresa_id: emp.id, operation_id: `op-${randomUUID()}`, motivo_id: implantacao, data_entrada: new Date().toISOString().slice(0, 10),
        itens: [{ produto_id: prod.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: '10', custo_unitario: '3' }],
      });
      assert.equal(r.statusCode, 201, r.body);
      return r.json();
    };
    return { adm, c, e, e2, ureia, ureia2, token: corpo.token, contexto, entrar, produto };
  };

  test('entrada e exclusão viram eventos em ordem, só da empresa pedida; a leitura não grava nada', async () => {
    const x = await cenario();
    const a = await x.entrar();
    await x.entrar(x.e2, x.ureia2);
    const ex = await chamar('POST', `/estoque/entradas/${a.id}/excluir`, x.token, { empresa_id: x.e.id, versao: a.versao, motivo: 'lançada errada', operation_id: `ex-${randomUUID()}` });
    assert.equal(ex.statusCode, 200, ex.body);
    const auditoria = await prisma().auditLog.count();

    const r = await lerEventos(x.contexto, { empresa_id: x.e.id, atraso_segundos: 0 });
    assert.deepEqual(r.eventos.map((v) => [v.tipo, v.entidade_id, v.empresa_id]), [
      ['estoque.entrada_confirmada', a.id, x.e.id],
      ['estoque.entrada_excluida', a.id, x.e.id],
    ]);
    assert.equal(r.eventos[0].usuario_id, x.adm.usuario.id);
    assert.equal(r.eventos[0].operacao, 'estoque.entrada.confirmar');
    assert.equal(r.completo, true);
    assert.equal(await prisma().auditLog.count(), auditoria, 'ler não grava');

    const outra = await lerEventos(x.contexto, { empresa_id: x.e2.id, atraso_segundos: 0 });
    assert.deepEqual(outra.eventos.map((v) => v.tipo), ['estoque.entrada_confirmada']);
    const so = await lerEventos(x.contexto, { empresa_id: x.e.id, atraso_segundos: 0, tipos: ['estoque.entrada_excluida'] });
    assert.deepEqual(so.eventos.map((v) => v.tipo), ['estoque.entrada_excluida']);
  });

  test('cursor: página a página, sem repetir nem pular; depois do fim, vazio e o mesmo cursor', async () => {
    const x = await cenario();
    const ids = [];
    for (let i = 0; i < 5; i += 1) ids.push((await x.entrar(x.e, await x.produto(x.e.id))).id);
    const vistos = [];
    let depois = null;
    for (let volta = 0; volta < 10; volta += 1) {
      const r = await lerEventos(x.contexto, { empresa_id: x.e.id, atraso_segundos: 0, limite: 2, depois });
      vistos.push(...r.eventos.map((v) => v.entidade_id));
      depois = r.proximo;
      if (r.completo) break;
    }
    assert.deepEqual(vistos, ids);
    const fim = await lerEventos(x.contexto, { empresa_id: x.e.id, atraso_segundos: 0, depois });
    assert.deepEqual([fim.eventos.length, fim.proximo], [0, depois]);
  });

  test('atraso de segurança: evento recente só aparece depois do atraso', async () => {
    const x = await cenario();
    await x.entrar();
    assert.equal((await lerEventos(x.contexto, { empresa_id: x.e.id })).eventos.length, 0, 'padrão 90 s');
    await prisma().auditLog.updateMany({ where: { cliente_id: x.c }, data: { createdAt: new Date(Date.now() - 5 * 60 * 1000) } });
    assert.equal((await lerEventos(x.contexto, { empresa_id: x.e.id })).eventos.length, 1);
  });

  test('outro tenant não vê; empresa de outro tenant é recusada; sem ler o Estoque, nenhum evento', async () => {
    const x = await cenario();
    const y = await cenario();
    await x.entrar();
    assert.equal((await lerEventos(y.contexto, { empresa_id: y.e.id, atraso_segundos: 0 })).eventos.length, 0);
    await assert.rejects(lerEventos(y.contexto, { empresa_id: x.e.id, atraso_segundos: 0 }));

    const hash = (await prisma().usuario.findUnique({ where: { id: x.adm.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    const u = await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
    await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Op', modulos_permitidos: ['suporte-mapa'], permissoes_telas: [] } });
    const semEstoque = { auth: construirAuthContext({ cliente_id: x.c, usuario_id: u.id, login }), requestId: 't-2' };
    assert.equal((await lerEventos(semEstoque, { empresa_id: x.e.id, atraso_segundos: 0 })).eventos.length, 0);
  });

  test('entrada errada no filtro é 400', async () => {
    const x = await cenario();
    for (const filtro of [{ limite: 0 }, { limite: 500 }, { tipos: ['nao.existe'] }, { tipos: 'estoque.entrada_confirmada' }, { depois: 'lixo' }, { atraso_segundos: -1 }]) {
      await assert.rejects(lerEventos(x.contexto, /** @type {any} */ ({ empresa_id: x.e.id, ...filtro })), (e) => e.code === 'REQUEST_VALIDATION_FAILED');
    }
  });
});
