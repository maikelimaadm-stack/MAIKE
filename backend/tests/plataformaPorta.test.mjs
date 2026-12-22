/**
 * D-PROD-730 — a porta da plataforma para o MAIKE, contra PostgreSQL real: acesso relido da sessão, gravação em uma
 * transação só, recibo contra repetição, histórico, numeração e leitura de cadastro com a permissão da tela de origem.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { TELAS } from '../src/shared/auth/autorizacaoTela.js';
import { CATALOGO } from '../src/catalogoSistema/catalogoSistema.js';
import { CADASTROS } from '../src/plataforma/porta/leituraCadastros.js';
import { portaMaike } from '../src/plataforma/porta/portaMaike.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { montarAbastecimento, prisma } from './patrimonioP1AbastecimentoCenario.mjs';

const MODULO = Object.freeze({ modulo: 'mak-studio', tela: 'studio:abc' });
const linha = (tela, acoes, extra = {}) => ({ tela_id: tela, ...Object.fromEntries(acoes.map((a) => [a, true])), ...extra });

let app;
let s;
let outro;
let admin;

/** Contexto como a sessão o monta. */
const contextoDe = (clienteId, usuarioId, login) => ({ requestId: `req-${randomUUID()}`, aparelhoId: null, auth: { clienteId, usuarioId, login } });
const pessoaCom = async (clienteId, permissao) => {
  const login = `p-${randomUUID().slice(0, 8)}`;
  const u = await prisma().usuario.create({ data: { cliente_id: clienteId, nome: `Pessoa ${login}`, login, senha_hash: 'x' } });
  if (permissao) await prisma().permissao.create({ data: { cliente_id: clienteId, user_email: login, user_nome: u.nome, ...permissao } });
  return { u, ctx: contextoDe(clienteId, u.id, login) };
};
const codigo = (c) => (e) => { assert.equal(e.code ?? e.codigo, c, e.message); return true; };
const trilha = (ctx) => prisma().auditLog.findMany({ where: { request_id: ctx.requestId } });
const recibos = (clienteId, operation_key) => prisma().operacaoIdempotente.findMany({ where: { cliente_id: clienteId, operation_key } });

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  s = await montarAbastecimento(app);
  outro = await montarAbastecimento(app);
  admin = await pessoaCom(s.c, { is_admin: true });
});
after(async () => {
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('acesso da pessoa', () => {
  test('administrador vê tudo; `null` nos grupos quer dizer todos', async () => {
    const a = await portaMaike.acesso(admin.ctx);
    assert.deepEqual(a.usuario, { id: admin.u.id, rotulo: admin.u.nome });
    assert.deepEqual(a.acoesDe(MODULO, ['visualizar', 'novo', 'aprovar']), ['visualizar', 'novo', 'aprovar']);
    assert.equal(a.gruposDe(MODULO), null);
    assert.equal(a.podeNaEmpresa(s.e1.id), true);
    assert.equal(a.podeNaEmpresa(outro.e1.id), false, 'fazenda de outro cliente');
  });

  test('módulo criado segue a linha própria: sem linha, sem módulo ou sem "visualizar", nada', async () => {
    const tentar = async (permissao) => {
      const a = await portaMaike.acesso((await pessoaCom(s.c, permissao)).ctx);
      return [a.acoesDe(MODULO, ['visualizar', 'novo', 'excluir']), a.gruposDe(MODULO)];
    };
    const grupos = { grupos: { valores: 'ver', motivo: 'editar', torto: 'tudo' } };
    assert.deepEqual(await tentar({ modulos_permitidos: ['mak-studio'], permissoes_telas: [linha('studio:abc', ['visualizar', 'novo'], grupos)] }), [['visualizar', 'novo'], { valores: 'ver', motivo: 'editar' }]);
    assert.deepEqual(await tentar({ modulos_permitidos: [], permissoes_telas: [linha('studio:abc', ['visualizar', 'novo'], grupos)] }), [[], {}]);
    assert.deepEqual(await tentar({ modulos_permitidos: ['mak-studio'], permissoes_telas: [linha('studio:abc', ['novo'], grupos)] }), [[], {}]);
    assert.deepEqual(await tentar({ modulos_permitidos: ['mak-studio'], permissoes_telas: [linha('studio:outro', ['visualizar', 'novo'], grupos)] }), [[], {}]);
    assert.deepEqual(await tentar(null), [[], {}]);
  });

  test('usuário inativo não passa, nem com linha de administrador', async () => {
    const { u, ctx } = await pessoaCom(s.c, { is_admin: true });
    await prisma().usuario.update({ where: { id: u.id }, data: { ativo: false } });
    await assert.rejects(portaMaike.acesso(ctx), codigo('ACAO_NAO_PERMITIDA'));
    await assert.rejects(portaMaike.emGravacao(ctx, async () => assert.fail('não era para entrar')), codigo('ACAO_NAO_PERMITIDA'));
  });

  test('o dia é o da fazenda, no instante pedido; sem fuso, recusa', async () => {
    await prisma().empresa.update({ where: { id: s.e1.id }, data: { fuso_horario: 'America/Cuiaba' } });
    await prisma().empresa.update({ where: { id: s.e2.id }, data: { fuso_horario: null } });
    const a = await portaMaike.acesso(admin.ctx);
    assert.equal(a.hoje(s.e1.id, '2027-03-02T03:30:00.000Z'), '2027-03-01');
    assert.equal(a.hoje(s.e1.id, '2027-03-02T04:30:00.000Z'), '2027-03-02');
    assert.throws(() => a.hoje(s.e2.id), codigo('EMPRESA_FUSO_NAO_CONFIGURADO'));
    assert.throws(() => a.hoje(outro.e1.id), codigo('EMPRESA_NOT_FOUND'));
  });
});

describe('leitura', () => {
  test('passou do tempo: diz para usar um período menor, e não que outra pessoa mudou os dados', async () => {
    const lenta = (code) => portaMaike.emLeitura({ clienteId: s.c }, s.e1.id, async () => { throw Object.assign(new Error('lento'), { code }); });
    await assert.rejects(lenta('P2028'), (e) => { assert.deepEqual([e.code, e.details.motivo], ['REQUEST_VALIDATION_FAILED', 'consulta_grande_demais']); return true; });
    await assert.rejects(lenta('P2034'), codigo('CONCURRENCY_CONFLICT'));
  });
});

describe('gravação', () => {
  const TIPO = 'teste.porta';
  const gravar = (ctx, op, conteudo, fazer) => portaMaike.emGravacao(ctx, async (g) => g.umaVezSo(TIPO, op, conteudo, () => fazer(g)));

  test('repetir devolve a mesma resposta sem fazer de novo, em qualquer ordem de chave; outro conteúdo é recusado', async () => {
    const op = randomUUID();
    let vezes = 0;
    const fazer = async (g) => { vezes += 1; await g.anotar({ acao: 'criar', entidade: 'studio:abc', id: 'r1', depois: { nome: 'a' } }); return { id: 'r1', numero: await g.proximoNumero('teste:a') }; };
    const primeira = await gravar(admin.ctx, op, { a: 1, b: { c: [1, 2], d: 'x' } }, fazer);
    const segunda = await gravar(admin.ctx, op, { b: { d: 'x', c: [1, 2], nada: undefined }, a: 1 }, fazer);
    assert.deepEqual([primeira.repetido, segunda.repetido, vezes], [false, true, 1]);
    assert.deepEqual(segunda.resposta, primeira.resposta);
    await assert.rejects(gravar(admin.ctx, op, { a: 1, b: { c: [2, 1], d: 'x' } }, fazer), codigo('IDEMPOTENCY_CONFLICT'));
    assert.equal(vezes, 1);
    const linhas = (await trilha(admin.ctx)).filter((l) => l.entidade === 'studio:abc');
    assert.deepEqual(linhas.map((l) => [l.cliente_id, l.usuario_id, l.acao, l.entidade_id, l.dados_novos]), [[s.c, admin.u.id, 'criar', 'r1', { nome: 'a' }]]);
  });

  test('dois envios ao mesmo tempo fazem uma vez só', async () => {
    const op = randomUUID();
    let vezes = 0;
    const r = await Promise.all([0, 1, 2].map(() => gravar(admin.ctx, op, { x: 1 }, async () => { vezes += 1; return { ok: vezes }; })));
    assert.equal(vezes, 1);
    assert.deepEqual(r.map((x) => x.resposta), [{ ok: 1 }, { ok: 1 }, { ok: 1 }]);
    assert.equal(r.filter((x) => !x.repetido).length, 1);
  });

  test('falhou no meio, nada fica: nem recibo, nem histórico, nem número gasto; a mesma chave serve depois', async () => {
    const op = randomUUID();
    const { ctx } = await pessoaCom(s.c, { is_admin: true });
    await assert.rejects(gravar(ctx, op, {}, async (g) => {
      assert.equal(await g.proximoNumero('teste:falha'), 1);
      await g.anotar({ acao: 'criar', entidade: 'studio:abc', id: 'r2' });
      throw portaMaike.recusa('situacao_nao_permite', 'não pode', null, { especie: 'conflito', detalhes: { situacao: 'aberto' } });
    }), (e) => { codigo('PLATAFORMA_CONFLITO')(e); assert.deepEqual(e.details, { situacao: 'aberto', motivo: 'situacao_nao_permite' }); return true; });
    assert.equal((await recibos(s.c, op)).length, 0);
    assert.equal((await trilha(ctx)).length, 0);
    assert.equal((await gravar(ctx, op, {}, (g) => g.proximoNumero('teste:falha'))).resposta, 1);
  });

  test('a permissão é relida dentro da transação', async () => {
    const { u, ctx } = await pessoaCom(s.c, { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [linha('sup-produtos', ['visualizar', 'novo'])] });
    const tentar = () => portaMaike.emGravacao(ctx, async (g) => g.acesso.exigir(['PRODUTOS', 'novo']));
    await tentar();
    await prisma().permissao.updateMany({ where: { cliente_id: s.c, user_email: u.login }, data: { permissoes_telas: [linha('sup-produtos', ['visualizar'])] } });
    await assert.rejects(tentar(), codigo('ACAO_NAO_PERMITIDA'));
  });

  test('chave e numeração são de cada cliente', async () => {
    const vizinho = await pessoaCom(outro.c, { is_admin: true });
    const op = randomUUID();
    const numero = (g) => g.proximoNumero('teste:isolado');
    assert.deepEqual([(await gravar(admin.ctx, op, {}, numero)).resposta, (await gravar(admin.ctx, randomUUID(), {}, numero)).resposta], [1, 2]);
    assert.deepEqual(await gravar(vizinho.ctx, op, { outro: true }, numero), { repetido: false, resposta: 1 });
  });

  test('números pedidos ao mesmo tempo não se repetem', async () => {
    const n = await Promise.all(Array.from({ length: 6 }, () => gravar(admin.ctx, randomUUID(), {}, (g) => g.proximoNumero('teste:junto'))));
    assert.deepEqual(n.map((x) => x.resposta).sort(), [1, 2, 3, 4, 5, 6]);
  });

  test('operation_id é obrigatório e tem tamanho', async () => {
    for (const op of [undefined, '', '  ', 'x'.repeat(129)]) await assert.rejects(gravar(admin.ctx, op, {}, async () => ({})), codigo('REQUEST_VALIDATION_FAILED'));
  });
});

describe('leitura de cadastro', () => {
  const ler = (ctx, ...a) => portaMaike.emGravacao(ctx, (g) => g.lerCadastro(...a));

  test('toda tela existe e os códigos que o catálogo do sistema já tem são os mesmos', () => {
    for (const [id, c] of Object.entries(CADASTROS)) assert.ok(Object.hasOwn(TELAS, c.tela), id);
    for (const c of CATALOGO.cadastros) assert.ok(Object.hasOwn(CADASTROS, c.id), c.id);
  });

  test('cada cadastro lê do banco, só do cliente e da fazenda pedidos', async () => {
    const p = prisma();
    const base = { cliente_id: s.c, empresa_id: s.e1.id };
    const marca = randomUUID().slice(0, 6);
    const setor = await p.setor.create({ data: { ...base, numero_setor: `S-${marca}`, nome: 'Sede' } });
    const ids = {
      empresa: s.e1.id, setor: setor.id,
      parceiro: (await p.fornecedor.create({ data: { ...base, numero_cadastro: `P-${marca}`, tipo_pessoa: 'Jurídica', nome: 'Oficina', telefone: '65999990000', email: 'a@b.c' } })).id,
      produto: s.diesel.id, local_estoque: s.local.id, bem_patrimonial: s.trator.id,
      area: (await p.areaPastagem.create({ data: { ...base, setor_id: setor.id, setor_nome: 'Sede', numero_area: `A-${marca}`, nome: 'Pasto', tamanho_hectares: '12.5' } })).id,
      ponto_mapa: (await p.pontoReferencia.create({ data: { ...base, numero_ponto: `PT-${marca}`, nome: 'Porteira', tipo: 'Porteira' } })).id,
      centro_custo: (await p.centroCusto.create({ data: { ...base, numero: `CC-${marca}`, nome: 'Frota' } })).id,
      centro_resultado: (await p.centroResultado.create({ data: { ...base, numero: `CR-${marca}`, nome: 'Gado' } })).id,
      categoria_financeira: (await p.naturezaFinanceira.create({ data: { ...base, numero: `N-${marca}`, tipo: 'DESPESA', nome: 'Peças' } })).id,
      usuario: admin.u.id,
    };
    assert.deepEqual(Object.keys(ids).sort(), Object.keys(CADASTROS).sort());
    const vizinho = await pessoaCom(outro.c, { is_admin: true });
    for (const [c, id] of Object.entries(ids)) {
      const r = await ler(admin.ctx, c, id, s.e1.id);
      assert.equal(r?.id, id, c);
      assert.ok(r.rotulo && r.ativo, c);
      assert.doesNotMatch(JSON.stringify(r), /65999990000|a@b\.c/);
      assert.equal(await ler(vizinho.ctx, c, id, outro.e1.id), null, `${c}: outro cliente`);
      assert.equal(await ler(admin.ctx, c, id, s.e2.id) === null, CADASTROS[c].empresa, `${c}: outra fazenda`);
    }
    assert.deepEqual((await ler(admin.ctx, 'area', ids.area, s.e1.id)).dados, { hectares: '12.5' });
    assert.deepEqual((await ler(admin.ctx, 'produto', ids.produto, s.e1.id)).dados, { unidade: 'L' });
    assert.deepEqual((await ler(admin.ctx, 'bem_patrimonial', ids.bem_patrimonial, s.e1.id)).listas, { combustiveis: [s.diesel.id, s.dieselKg.id].sort() });
  });

  test('sem a tela de origem o cadastro não existe; com `so_nome` vem só o nome, e a lista de conferência', async () => {
    const { ctx } = await pessoaCom(s.c, { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [linha('sup-produtos', ['visualizar'])] });
    assert.equal((await ler(ctx, 'produto', s.diesel.id, s.e1.id)).rotulo, 'Diesel S10 (L)');
    assert.equal(await ler(ctx, 'bem_patrimonial', s.trator.id, s.e1.id), null);
    const r = await ler(ctx, 'bem_patrimonial', s.trator.id, s.e1.id, { so_nome: true });
    assert.deepEqual([r.rotulo, r.dados, r.listas.combustiveis.length], [s.trator.nome, {}, 2]);
  });

  test('código fora da lista ou id que não é texto: não existe', async () => {
    assert.equal(await ler(admin.ctx, 'lote', 'x', s.e1.id), null);
    assert.equal(await ler(admin.ctx, 'constructor', 'x', s.e1.id), null);
    assert.equal(await ler(admin.ctx, 'produto', { not: 'x' }, s.e1.id), null);
    assert.equal(await ler(admin.ctx, 'produto', s.diesel.id, undefined), null);
  });
});
