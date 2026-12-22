/**
 * D-PROD-700 — ao excluir a conta, as cópias do nome e do login em outros registros, na auditoria e nos recibos viram
 * "Usuário removido"; o xará, o funcionário, o nome do próprio registro, a outra organização e os números ficam.
 * PostgreSQL real descartável, HTTP autenticado, dados sintéticos. (A exclusão em si: `excluirConta.test.mjs`.)
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { caminhosComNome } from '../src/modules/conta/copiasDoNome.js';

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

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

/** Fazenda com administrador (com permissões) e uma conta comum SEM nenhuma permissão. */
const fazenda = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tokAdm = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const cred = { login: `peao-${adm.cliente.codigo}`, senha: 'senha-do-peao-1' };
  const criado = await req('POST', '/usuarios', tokAdm, { nome: 'Peão da Silva', ...cred });
  assert.equal(criado.statusCode, 201, criado.body);
  const tokPeao = (await autenticarNoApp(app, cred)).corpo.token;
  return { adm, tokAdm, peao: { id: criado.json().id, credenciais: cred }, tokPeao, c: adm.cliente.id };
};

describe('Exclusão de conta — cópias do nome e do login', () => {
  let seq = 0;
  const REMOVIDO = 'Usuário removido';

  test('caminhos: o id ao lado decide; sem id, o texto igual nas chaves de quem fez; o resto não é tocado', () => {
    const procurados = { ids: new Set(['u1']), textos: new Set(['Ana', 'ana.login']) };
    const caminhos = (json) => caminhosComNome(json, procurados).map((c) => c.join('.')).sort();
    assert.deepEqual(caminhos({ usuario_responsavel: 'ana.login', produto_nome: 'Ana', observacao: 'Ana', quantidade: 3 }), ['usuario_responsavel']);
    // id de outra conta com o mesmo nome: fica; id da pessoa com um nome antigo: sai
    assert.deepEqual(caminhos({ a: { usuario_id: 'u2', usuario_nome: 'Ana' }, b: { usuario_id: 'u1', usuario_nome: 'Nome Antigo' } }), ['b.usuario_nome']);
    assert.deepEqual(caminhos({ itens: [{ criado_por: { id: 'u1', nome: 'Ana' } }, { criado_por: { id: 'u2', nome: 'Ana' } }] }), ['itens.0.criado_por.nome']);
    assert.deepEqual(caminhos({ responsaveis: [{ usuario_id: 'u1', nome: 'Ana' }, { usuario_id: 'u2', nome: 'Beto' }] }), ['responsaveis.0.nome']);
    // o funcionário não é a conta; o `nome` do plano é do plano, mesmo com o `usuario_id` ao lado
    assert.deepEqual(caminhos({ operador: { id: 'f1', nome: 'Ana' }, operador_nome: 'Ana' }), []);
    assert.deepEqual(caminhos({ usuario_id: 'u1', nome: 'Ana' }), []);
    assert.deepEqual(caminhos({ evento: 'Responsável incluído', descricao: 'Ana' }), ['descricao']);
    assert.deepEqual(caminhos({ evento: 'Comentário', descricao: 'Ana' }), []);
    for (const vazio of [null, undefined, 'Ana', 3, [], {}]) assert.deepEqual(caminhosComNome(vazio, procurados), []);
  });

  /** Registros de quem sai, com o nome de hoje, o nome antigo e o login. */
  const registrosDaPessoa = async (f) => {
    const p = prisma();
    const c = f.c;
    const { login } = f.peao.credenciais;
    const e = await criarEmpresaNoLedger(p, { data: { cliente_id: c, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
    const base = { cliente_id: c, empresa_id: e.id };
    const setor = await p.setor.create({ data: { ...base, numero_setor: '1', nome: 'Setor 1' } });
    const pasto = await p.areaPastagem.create({ data: { ...base, setor_id: setor.id, setor_nome: setor.nome, numero_area: '4', nome: 'PASTO 4', tamanho_hectares: 10 } });
    const produto = await p.produto.create({ data: { ...base, numero_produto: '1', nome_produto: 'Sal', unidade_principal_estoque: 'KG' } });
    const mov = (extra) => p.movimentacaoEstoque.create({ data: { ...base, produto_id: produto.id, produto_nome: 'Sal', numero_movimentacao: String(++seq), tipo_movimentacao: 'Entrada', unidade_medida: 'KG', quantidade: 10, data_movimentacao: new Date('2027-01-10'), ...extra } });
    const medicao = (extra) => p.medicaoForragem.create({ data: { ...base, area_id: pasto.id, data_medicao: new Date('2027-01-10'), metodo: 'REGUA', altura_media_cm: 20, qtd_leituras: 1, ...extra } });
    const audit = (extra) => p.auditLog.create({ data: { cliente_id: c, usuario_id: f.peao.id, acao: 'create', entidade: 'Teste', entidade_id: 'x', request_id: 'r', ...extra } });
    return { p, c, login, e, base, pasto, produto, mov, medicao, audit };
  };

  test('colunas, auditoria e recibos perdem o nome; a linha, o ator, a ação e os números ficam', async () => {
    const f = await fazenda();
    // o nome já foi outro: a cópia antiga também identifica a pessoa
    assert.equal((await req('PATCH', `/usuarios/${f.peao.id}`, f.tokAdm, { nome: 'Peão Rebatizado' })).statusCode, 200);
    const x = await registrosDaPessoa(f);
    const m = await x.mov({ usuario_responsavel: x.login });
    const mAdm = await x.mov({ usuario_responsavel: f.adm.credenciais.login });
    const med = await x.medicao({ registrado_por_nome: 'Peão da Silva' });
    const medTexto = await x.medicao({ registrado_por_nome: 'Peão Rebatizado' });
    await x.audit({ entidade: 'MedicaoForragem', entidade_id: med.id, dados_novos: { registrado_por_nome: 'Peão da Silva', altura_cm: 12.5 } });
    const a1 = await x.audit({ entidade: 'MovimentacaoEstoque', entidade_id: m.id, acao: 'update', dados_anteriores: { usuario_responsavel: x.login, quantidade: '10.0000' }, dados_novos: { usuario_responsavel: x.login, quantidade: '12.5000', responsaveis: [{ usuario_id: f.peao.id, nome: 'Peão da Silva' }] } });
    // um número que o JavaScript arredondaria: a troca é feita pelo banco e ele não muda
    await prisma().$executeRaw`UPDATE "AuditLog" SET dados_novos = jsonb_set(dados_novos, '{exato}', '12345678901234567.890') WHERE id = ${a1.id}`;
    const recibo = await x.p.operacaoIdempotente.create({
      data: { cliente_id: x.c, operation_key: 'k1', tipo_operacao: 'teste', fingerprint: 'f', status: 'concluida', response_json: { movimentacao: { usuario_responsavel: x.login, valor: '1.50' }, criado_por: { id: f.peao.id, nome: 'Peão Rebatizado' } } },
    });
    const mapa = await x.p.movimentacaoMapa.create({ data: { ...x.base, dados: { situacao: 'cancelado', cancelamento: { por_login: x.login, motivo: 'erro' } } } });
    // D-PROD-703: o login feito entre as duas contagens também deixa linha; aqui só contam as dos registros.
    const contar = async () => [await x.p.auditLog.count({ where: { cliente_id: x.c, acao: { not: 'excluir_conta' }, entidade: { not: 'SessaoUsuario' } } }), await x.p.movimentacaoEstoque.count({ where: { cliente_id: x.c } }), await x.p.operacaoIdempotente.count({ where: { cliente_id: x.c } })];
    const antes = await contar();

    const tok = (await autenticarNoApp(app, f.peao.credenciais)).corpo.token;
    const r = await req('POST', '/conta/excluir', tok, { confirmar: 'EXCLUIR' });
    assert.equal(r.statusCode, 200, r.body);

    assert.deepEqual(await contar(), antes, 'nenhuma linha some');
    assert.equal((await x.p.movimentacaoEstoque.findUnique({ where: { id: m.id } })).usuario_responsavel, REMOVIDO);
    assert.equal(Number((await x.p.movimentacaoEstoque.findUnique({ where: { id: m.id } })).quantidade), 10);
    assert.equal((await x.p.movimentacaoEstoque.findUnique({ where: { id: mAdm.id } })).usuario_responsavel, f.adm.credenciais.login, 'o de outra pessoa fica');
    for (const id of [med.id, medTexto.id]) assert.equal((await x.p.medicaoForragem.findUnique({ where: { id } })).registrado_por_nome, REMOVIDO);
    const ev = await x.p.auditLog.findUnique({ where: { id: a1.id } });
    assert.deepEqual([ev.usuario_id, ev.acao, ev.entidade, ev.entidade_id], [f.peao.id, 'update', 'MovimentacaoEstoque', m.id]);
    assert.deepEqual(ev.dados_anteriores, { usuario_responsavel: REMOVIDO, quantidade: '10.0000' });
    assert.deepEqual(ev.dados_novos.responsaveis, [{ usuario_id: f.peao.id, nome: REMOVIDO }]);
    assert.equal(ev.dados_novos.quantidade, '12.5000');
    const [{ exato }] = await prisma().$queryRaw`SELECT dados_novos ->> 'exato' AS exato FROM "AuditLog" WHERE id = ${a1.id}`;
    assert.equal(exato, '12345678901234567.890');
    assert.deepEqual((await x.p.operacaoIdempotente.findUnique({ where: { id: recibo.id } })).response_json, { movimentacao: { usuario_responsavel: REMOVIDO, valor: '1.50' }, criado_por: { id: f.peao.id, nome: REMOVIDO } });
    assert.deepEqual((await x.p.movimentacaoMapa.findUnique({ where: { id: mapa.id } })).dados.cancelamento, { por_login: REMOVIDO, motivo: 'erro' });

    // nada da organização guarda mais o nome (nem o antigo) ou o login, na auditoria e nos recibos
    const [{ n }] = await prisma().$queryRaw`SELECT
      (SELECT COUNT(*) FROM "AuditLog" WHERE cliente_id = ${x.c} AND (concat(dados_anteriores::text, dados_novos::text) LIKE '%Peão%' OR concat(dados_anteriores::text, dados_novos::text) LIKE ${`%${x.login}%`}))::int
      + (SELECT COUNT(*) FROM "OperacaoIdempotente" WHERE cliente_id = ${x.c} AND (response_json::text LIKE '%Peão%' OR response_json::text LIKE ${`%${x.login}%`}))::int AS n`;
    assert.equal(n, 0);
  });

  test('xará ativo: a cópia sem id fica (não se sabe de quem é); a que tem o id de quem saiu é trocada; outra conta não é tocada', async () => {
    const f = await fazenda();
    const outra = await fazenda();
    assert.equal((await req('POST', '/usuarios', f.tokAdm, { nome: 'Peão da Silva', login: `xara-${f.adm.cliente.codigo}`, senha: 'senha-do-xara-1' })).statusCode, 201);
    const x = await registrosDaPessoa(f);
    const y = await registrosDaPessoa(outra);
    const semId = await x.medicao({ registrado_por_nome: 'Peão da Silva' });
    const comLogin = await x.mov({ usuario_responsavel: x.login });
    const criada = await x.medicao({ registrado_por_nome: 'Peão da Silva' });
    await x.audit({ entidade: 'MedicaoForragem', entidade_id: criada.id });
    const alheia = await y.medicao({ registrado_por_nome: 'Peão da Silva' });
    const auditAlheio = await y.audit({ dados_novos: { usuario_nome: 'Peão da Silva', usuario_id: outra.peao.id } });

    assert.equal((await req('POST', '/conta/excluir', f.tokPeao, { confirmar: 'EXCLUIR' })).statusCode, 200);
    const nomeDa = async (id) => (await x.p.medicaoForragem.findUnique({ where: { id } })).registrado_por_nome;
    assert.equal(await nomeDa(semId.id), 'Peão da Silva');
    assert.equal(await nomeDa(criada.id), REMOVIDO);
    assert.equal((await x.p.movimentacaoEstoque.findUnique({ where: { id: comLogin.id } })).usuario_responsavel, REMOVIDO, 'o login é só dele');
    assert.equal(await nomeDa(alheia.id), 'Peão da Silva', 'outra organização');
    assert.equal((await x.p.auditLog.findUnique({ where: { id: auditAlheio.id } })).dados_novos.usuario_nome, 'Peão da Silva');
  });

  test('excluir a organização troca as cópias de todas as contas numa passada só, em mais de um lote', async () => {
    const f = await fazenda();
    const x = await registrosDaPessoa(f);
    await prisma().auditLog.createMany({
      data: Array.from({ length: 1101 }, (_, i) => ({ cliente_id: x.c, usuario_id: f.peao.id, acao: 'update', entidade: 'MovimentacaoEstoque', entidade_id: `m${i}`, request_id: 'r', dados_novos: { usuario_responsavel: i % 2 ? x.login : f.adm.credenciais.login, n: i } })),
    });
    const nome = (await prisma().cliente.findUnique({ where: { id: f.c } })).nome;
    const r = await req('POST', '/conta/organizacao/excluir', f.tokAdm, { nome_organizacao: nome });
    assert.equal(r.statusCode, 200, r.body);
    const linhas = await prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'MovimentacaoEstoque' }, select: { dados_novos: true } });
    assert.equal(linhas.length, 1101);
    assert.ok(linhas.every((l) => l.dados_novos.usuario_responsavel === REMOVIDO));
  });
});
