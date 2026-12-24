/**
 * D-PROD-817 — os comentários num registro e as visões guardadas pelas rotas reais, contra PostgreSQL: quem pode, o que não muda,
 * o isolamento entre clientes e entre empresas (no serviço e no próprio banco), o aviso a quem foi marcado, e o banco que ainda
 * não tem as tabelas. As gravações correm também com um papel que não é dono das tabelas, como em produção.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, encerrar, garantirEmpresaDeTeste, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';
import { comPapelNaoDono } from './papelNaoDono.mjs';

let app; let A; let B; let chamar; let modulo; let ana; let semAcesso; let configura; let outraEmpresa;
const DOCUMENTO = {
  formato: 1, tipo: 'modulo', nome: 'Encomenda', categoria: 'outros', titulo: ['c_cliente'], grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
  campos: [{ id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente' }, { id: 'c_valor', tipo: 'monetario', rotulo: 'Valor', grupo_acesso: 'g_valores' }],
};
const FILTRO = { campo: 'c_valor', op: 'mai', v1: '100', v2: '', valores: null };
const TABELAS = ['RegistroStudioComentario', 'VisaoStudio'];
const onde = (o = {}) => ({ modulo_id: modulo.id, empresa_id: A.empresa.id, ambiente: 'real', ...o });
const lista = (o) => new URLSearchParams(onde(o));
const novo = async (o = {}) => {
  const r = await chamar(A.admin, 'POST', '/studio/registros', { operation_id: op(), acao: 'criar', ...onde(o), versao_definicao: modulo.versao_real, registro_id: randomUUID(), valores: { c_cliente: 'João Ávila' } });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return r.corpo.registro;
};
const comentar = (token, r, texto, o = {}) => chamar(token, 'POST', `/studio/registros/${r.id}/comentarios`, { operation_id: op(), ...onde({ ambiente: r.ambiente }), texto, ...o });
const comentarios = (token, r, o = {}) => chamar(token, 'GET', `/studio/registros/${r.id}/comentarios?${lista(o)}`);
const apagar = (token, r, id, o = {}) => chamar(token, 'DELETE', `/studio/comentarios/${id}`, { operation_id: op(), ...onde(), registro_id: r.id, ...o });
const guardar = (token, nome, dados = {}, o = {}) => chamar(token, 'POST', '/studio/visoes', { operation_id: op(), ...onde(), nome, dados, ...o });
const visoes = (token, o = {}) => chamar(token, 'GET', `/studio/visoes?${lista(o)}`);
const mudar = (token, v, o = {}) => chamar(token, 'PATCH', `/studio/visoes/${v.id}`, { operation_id: op(), ...onde(), versao: v.versao, ...o });
const apagarVisao = (token, v, o = {}) => chamar(token, 'DELETE', `/studio/visoes/${v.id}`, { operation_id: op(), ...onde(), versao: v.versao, ...o });
const apagarFazenda = (id) => app.inject({ method: 'DELETE', url: `/empresas/${id}`, headers: { authorization: `Bearer ${A.admin}` } });
const feito = (r) => { assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo; };
const naoAchou = (r) => assert.equal(r.status, 404, JSON.stringify(r.corpo));

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar } = cena);
  [A, B] = [await cena.montar(), await cena.montar()];
  outraEmpresa = `emp-${randomUUID().slice(0, 8)}`;
  await garantirEmpresaDeTeste(prisma(), A.c, outraEmpresa);
  const emTeste = certo(await cena.publicar(A.admin, await cena.criar(A.admin, { documento: DOCUMENTO }))).definicao;
  modulo = certo(await cena.publicar(A.admin, emTeste, 'todos')).definicao;
  const naTela = (acoes, extra) => linha(`studio:${modulo.id}`, acoes, extra);
  ana = await A.pessoa([naTela(['visualizar'], { grupos: {} })]);
  semAcesso = await A.pessoa([]);
  configura = await A.pessoa([naTela(['visualizar'], { grupos: { g_valores: 'ver' } }), linha('mak-studio', ['visualizar', 'configurar'])]);
});
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('o banco que ainda não tem as tabelas', () => {
  test('nada quebra: a leitura diz que não há, a gravação diz o motivo, e o registro segue; quando chegam, passam a valer', async () => {
    const r = await novo();
    for (const t of TABELAS) await prisma().$executeRawUnsafe(`ALTER TABLE "${t}" RENAME TO "${t}_fora"`);
    try {
      assert.deepEqual(certo(await comentarios(A.admin, r)), { disponivel: false, comentarios: [], proximo: null });
      assert.deepEqual(certo(await visoes(A.admin)), { disponivel: false, para_todos: false, visoes: [] });
      recusou(await comentar(A.admin, r, 'oi'), 409, 'comentarios_sem_banco');
      recusou(await guardar(A.admin, 'Minha'), 409, 'visoes_sem_banco');
      await novo();
      certo(await chamar(A.admin, 'GET', `/studio/registros?${lista()}`));
      // Apagar uma fazenda guarda na lixeira o que sai com ela, e não pode depender da tabela nova.
      const vazia = `emp-${randomUUID().slice(0, 8)}`;
      await garantirEmpresaDeTeste(prisma(), A.c, vazia);
      assert.ok((await apagarFazenda(vazia)).statusCode < 300);
    } finally {
      for (const t of TABELAS) await prisma().$executeRawUnsafe(`ALTER TABLE "${t}_fora" RENAME TO "${t}"`);
    }
    assert.equal(certo(await comentarios(A.admin, r)).disponivel, true);
    assert.equal(certo(await visoes(A.admin)).disponivel, true);
  });
});

describe('os comentários', () => {
  test('quem vê lê e escreve, com o papel de produção; o registro, a versão e o histórico dele não mudam', async () => {
    const r = await novo();
    const antes = await prisma().registroStudio.findUnique({ where: { id: r.id } });
    await comPapelNaoDono(async () => {
      const doAdmin = feito(await comentar(A.admin, r, ' <b>Falta</b> a nota.\nPeça hoje. ', { marcados: [ana.u.id] })).comentario;
      assert.deepEqual([doAdmin.texto, doAdmin.meu, doAdmin.marcados], ['<b>Falta</b> a nota.\nPeça hoje.', true, [{ id: ana.u.id, nome: ana.u.nome }]]);
      const daAna = feito(await comentar(ana.token, r, 'Pedi.')).comentario;
      assert.deepEqual(certo(await comentarios(ana.token, r)).comentarios.map((c) => [c.texto, c.meu]), [['Pedi.', true], [doAdmin.texto, false]]);
      recusou(await apagar(A.admin, r, daAna.id), 403, 'so_o_autor_apaga');
      certo(await apagar(ana.token, r, daAna.id));
      certo(await apagar(ana.token, r, daAna.id));
      const [apagado] = certo(await comentarios(A.admin, r)).comentarios;
      assert.deepEqual([apagado.id, apagado.apagado, apagado.texto, apagado.autor.nome], [daAna.id, true, null, ana.u.nome]);
      const linhaApagada = await prisma().registroStudioComentario.findUnique({ where: { id: daAna.id } });
      assert.deepEqual([linhaApagada.texto, linhaApagada.apagado_em instanceof Date], ['', true]);
    }, { exigirRls: TABELAS });
    assert.deepEqual(await prisma().registroStudio.findUnique({ where: { id: r.id } }), antes);
    assert.equal(certo(await chamar(A.admin, 'GET', `/studio/registros/${r.id}/historico?${lista()}`)).passos.length, 1);
    // A trilha diz que houve, sem o que se escreveu.
    const trilha = await prisma().auditLog.findMany({ where: { cliente_id: A.c, entidade: 'RegistroStudioComentario' } });
    assert.equal(trilha.length, 3);
    assert.doesNotMatch(JSON.stringify(trilha), /Pedi|Falta/);
    for (const x of [await comentar(semAcesso.token, r, 'oi'), await comentarios(semAcesso.token, r)]) assert.equal(x.status, 403, JSON.stringify(x.corpo));
  });

  test('repetir o envio, também ao mesmo tempo, grava um só; vazio, comprido e marcado sem acesso são recusados', async () => {
    const r = await novo();
    const pedido = { operation_id: op(), ...onde(), texto: 'uma vez' };
    const url = `/studio/registros/${r.id}/comentarios`;
    const juntos = await Promise.all([1, 2].map(() => chamar(A.admin, 'POST', url, pedido)));
    assert.ok(juntos.every((x) => [200, 201, 409].includes(x.status)), JSON.stringify(juntos));
    assert.deepEqual([(await chamar(A.admin, 'POST', url, pedido)).corpo.repetido, (await chamar(A.admin, 'POST', url, { ...pedido, texto: 'outra' })).corpo.code], [true, 'IDEMPOTENCY_CONFLICT']);
    assert.equal(await prisma().registroStudioComentario.count({ where: { registro_id: r.id } }), 1);
    recusou(await comentar(A.admin, r, '  \n '), 400, 'falta_texto');
    recusou(await comentar(A.admin, r, 'x'.repeat(2001)), 400, 'comentario_invalido');
    for (const id of [semAcesso.u.id, B.usuario.id, A.usuario.id]) recusou(await comentar(A.admin, r, 'oi', { marcados: [id] }), 400, 'pessoa_sem_acesso');
    feito(await comentar(A.admin, r, 'x'.repeat(2000)));
  });

  test('a lista de quem se marca é a de quem consegue abrir o módulo, uma por uma', async () => {
    const { pessoas } = certo(await chamar(A.admin, 'GET', `/studio/pessoas?${lista()}`));
    const saiu = await A.pessoa([linha(`studio:${modulo.id}`, ['visualizar'])]);
    await prisma().usuario.update({ where: { id: saiu.u.id }, data: { ativo: false } });
    assert.deepEqual(certo(await chamar(A.admin, 'GET', `/studio/pessoas?${lista()}`)).pessoas, pessoas, 'quem está desativado não entra');
    const abrem = [];
    for (const p of [ana, semAcesso, configura]) if ((await visoes(p.token)).status === 200) abrem.push(p.u.id);
    assert.deepEqual(pessoas.map((p) => p.id).sort(), abrem.sort());
    assert.equal(abrem.includes(semAcesso.u.id), false);
    // Em teste, só quem testa.
    assert.deepEqual(certo(await chamar(A.admin, 'GET', `/studio/pessoas?${lista({ ambiente: 'teste' })}`)).pessoas.some((p) => p.id === ana.u.id), false);
  });

  test('quem foi marcado recebe o aviso na central, uma vez; ninguém mais, e nada no ambiente de teste', async () => {
    const avisos = async (token) => certo(await chamar(token, 'GET', `/plataforma/avisos?empresa_id=${A.empresa.id}`)).itens.filter((a) => a.texto.startsWith('Encomenda'));
    const antes = [(await avisos(ana.token)).length, (await avisos(configura.token)).length];
    const r = await novo();
    const pedido = { operation_id: op(), ...onde(), texto: 'segredo do frete', marcados: [ana.u.id] };
    for (let i = 0; i < 2; i += 1) await chamar(A.admin, 'POST', `/studio/registros/${r.id}/comentarios`, pedido);
    const daAna = await avisos(ana.token);
    assert.deepEqual([daAna.length, (await avisos(configura.token)).length], [antes[0] + 1, antes[1]]);
    assert.equal(daAna[0].titulo, `${A.usuario.nome} marcou você num comentário`);
    assert.match(daAna[0].texto, new RegExp(`^Encomenda nº ${r.numero}: .*João Ávila`));
    assert.doesNotMatch(JSON.stringify(daAna), /segredo/);
    const deTeste = await novo({ ambiente: 'teste' });
    feito(await comentar(A.admin, deTeste, 'em teste'));
    naoAchou(await comentarios(A.admin, deTeste));
    naoAchou(await comentar(A.admin, deTeste, 'oi', { ambiente: 'real' }));
  });

  test('em páginas, sem pular nem repetir; excluir o registro o tira de vista', async () => {
    const r = await novo();
    for (const x of ['a', 'b', 'c', 'd', 'e']) feito(await comentar(A.admin, r, x));
    const vistos = []; let cursor = null;
    do {
      const p = certo(await comentarios(A.admin, r, { limite: 2, ...(cursor ? { cursor } : {}) }));
      vistos.push(...p.comentarios.map((c) => c.texto)); cursor = p.proximo;
    } while (cursor);
    assert.deepEqual(vistos.sort(), ['a', 'b', 'c', 'd', 'e']);
    certo(await chamar(A.admin, 'POST', '/studio/registros', { operation_id: op(), acao: 'excluir', ...onde(), versao_definicao: modulo.versao_real, registro_id: r.id, versao_registro: r.versao }));
    naoAchou(await comentarios(A.admin, r));
    naoAchou(await comentar(A.admin, r, 'oi'));
  });

  test('outro cliente e outra empresa não leem, não escrevem e não apagam; o banco também não deixa', async () => {
    const r = await novo();
    const c = feito(await comentar(A.admin, r, 'daqui')).comentario;
    for (const empresa_id of [A.empresa.id, B.empresa.id]) {
      for (const x of [await comentarios(B.admin, r, { empresa_id }), await comentar(B.admin, r, 'oi', { empresa_id }), await apagar(B.admin, r, c.id, { empresa_id })]) assert.ok([403, 404].includes(x.status), JSON.stringify(x.corpo));
    }
    for (const x of [await comentarios(A.admin, r, { empresa_id: outraEmpresa }), await comentar(A.admin, r, 'oi', { empresa_id: outraEmpresa }), await apagar(A.admin, r, c.id, { empresa_id: outraEmpresa })]) naoAchou(x);
    // Um comentário não se alcança por outro registro.
    naoAchou(await apagar(A.admin, await novo(), c.id));
    const cru = (o) => prisma().registroStudioComentario.create({ data: { id: randomUUID(), cliente_id: A.c, empresa_id: A.empresa.id, registro_id: r.id, autor_id: A.usuario.id, texto: 'x', criado_em: new Date(), ...o } });
    await assert.rejects(cru({ cliente_id: B.c, empresa_id: B.empresa.id }), { code: 'P2003' });
    await assert.rejects(cru({ empresa_id: outraEmpresa }), { code: 'P2003' });
    for (const o of [{ texto: ' ' }, { marcados: {} }, { apagado_em: new Date() }]) await assert.rejects(cru(o), /RegistroStudioComentario_conteudo_check/);
    assert.deepEqual(certo(await comentarios(A.admin, r)).comentarios.map((x) => x.texto), ['daqui']);
  });
});

describe('as visões guardadas', () => {
  test('a minha é só minha; a de todos, só quem configura grava, muda e apaga; o campo restrito sai sem ser dito', async () => {
    await comPapelNaoDono(async () => {
      const daAna = feito(await guardar(ana.token, 'Da Ana', { busca: 'joão' })).visao;
      const todos = feito(await guardar(configura.token, 'De todos', { filtros: [FILTRO], colunas: ['c_cliente', 'c_valor'] }, { de_todos: true })).visao;
      assert.deepEqual([todos.fora, todos.dados.colunas], [0, ['c_cliente', 'c_valor']]);
      assert.equal((await guardar(ana.token, 'Para todos', {}, { de_todos: true })).status, 403);
      const vista = certo(await visoes(ana.token));
      assert.deepEqual([vista.para_todos, vista.visoes.map((v) => [v.nome, v.pode_mudar, v.fora])], [false, [['Da Ana', true, 0], ['De todos', false, 1]]]);
      assert.doesNotMatch(JSON.stringify(vista), /c_valor|Valor/);
      assert.deepEqual(certo(await visoes(A.admin)).visoes.map((v) => v.nome), ['De todos']);
      for (const r of [await mudar(ana.token, todos, { nome: 'x' }), await apagarVisao(ana.token, todos)]) assert.equal(r.status, 403);
      for (const r of [await mudar(A.admin, daAna, { nome: 'x' }), await apagarVisao(A.admin, daAna)]) naoAchou(r);
      const nova = certo(await mudar(A.admin, todos, { nome: 'Grandes', dados: { colunas: ['c_cliente'] } })).visao;
      assert.deepEqual([nova.nome, nova.versao, nova.dados], ['Grandes', 2, { colunas: ['c_cliente'] }]);
      recusou(await mudar(configura.token, todos, { nome: 'Velha' }), 409, 'visao_desatualizada');
      const juntas = await Promise.all(['a', 'b'].map((nome) => mudar(A.admin, nova, { nome })));
      assert.deepEqual(juntas.map((r) => r.status).sort(), [200, 409]);
      certo(await apagarVisao(A.admin, { ...nova, versao: 3 }));
      certo(await apagarVisao(ana.token, daAna));
      assert.deepEqual(certo(await visoes(ana.token)).visoes, []);
      assert.equal((await visoes(semAcesso.token)).status, 403);
    }, { exigirRls: TABELAS });
  });

  test('lista fechada de chaves, nome repetido, limite por pessoa, e o envio repetido grava uma só', async () => {
    for (const dados of [{ sql: 'select 1' }, { filtros: [{ ...FILTRO, op: 'eval' }] }, { ordem: { campo: 'c_cliente', direcao: 'asc; drop' } }, { forma: { modo: 'quadro' } }]) recusou(await guardar(A.admin, 'x', dados), 400, 'visao_invalida');
    const pedido = { operation_id: op(), ...onde(), nome: 'v1', dados: {} };
    assert.deepEqual([(await chamar(A.admin, 'POST', '/studio/visoes', pedido)).status, (await chamar(A.admin, 'POST', '/studio/visoes', pedido)).corpo.repetido], [201, true]);
    recusou(await guardar(A.admin, 'V1'), 409, 'nome_em_uso');
    for (let i = 2; i <= 30; i += 1) feito(await guardar(A.admin, `v${i}`));
    recusou(await guardar(A.admin, 'v31'), 409, 'visoes_demais');
    feito(await guardar(ana.token, 'v31'));
    assert.equal(await prisma().visaoStudio.count({ where: { cliente_id: A.c, dono_id: A.usuario.id } }), 30);
  });

  test('outro cliente, outra empresa e o outro ambiente não a veem nem mudam; o banco também não deixa', async () => {
    const v = feito(await guardar(configura.token, 'Só desta', {}, { de_todos: true })).visao;
    for (const o of [{ empresa_id: outraEmpresa }, { ambiente: 'teste' }]) {
      assert.deepEqual(certo(await visoes(A.admin, o)).visoes, []);
      for (const r of [await mudar(A.admin, v, { nome: 'x', ...o }), await apagarVisao(A.admin, v, o)]) naoAchou(r);
    }
    for (const empresa_id of [A.empresa.id, B.empresa.id]) for (const r of [await visoes(B.admin, { empresa_id }), await mudar(B.admin, v, { nome: 'x', empresa_id }), await apagarVisao(B.admin, v, { empresa_id })]) assert.ok([403, 404].includes(r.status), JSON.stringify(r.corpo));
    const cru = (o) => prisma().visaoStudio.create({ data: { id: randomUUID(), cliente_id: A.c, empresa_id: A.empresa.id, definicao_id: modulo.id, ambiente: 'real', dono_id: A.usuario.id, nome: 'x', dados: {}, ...o } });
    await assert.rejects(cru({ cliente_id: B.c, empresa_id: B.empresa.id }), { code: 'P2003' });
    await assert.rejects(cru({ empresa_id: B.empresa.id }), { code: 'P2003' });
    for (const o of [{ ambiente: 'outro' }, { nome: ' ' }, { versao: 0 }]) await assert.rejects(cru(o), /VisaoStudio_dominio_check/);
    for (const dados of [[], { busca: 'x'.repeat(140000) }]) await assert.rejects(cru({ dados }), /VisaoStudio_dados_check/);
    assert.equal((await prisma().visaoStudio.findUnique({ where: { id: v.id } })).nome, 'Só desta');
  });

  test('a visão guardada não prende a fazenda que se apaga: sai e volta com ela', async () => {
    feito(await guardar(ana.token, 'Só minha', {}, { empresa_id: outraEmpresa }));
    const quantas = () => prisma().visaoStudio.count({ where: { empresa_id: outraEmpresa } });
    const r = await apagarFazenda(outraEmpresa);
    assert.ok(r.statusCode < 300, r.body);
    assert.equal(await quantas(), 0);
    const { id } = await prisma().itemLixeira.findFirst({ where: { cliente_id: A.c, entidade: 'Empresa', registro_id: outraEmpresa } });
    certo(await chamar(A.admin, 'POST', `/lixeira/${id}/restaurar`, {}));
    assert.equal(await quantas(), 1);
  });
});
