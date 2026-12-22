/**
 * D-PROD-392 (Fatia 2) — quem pode o quê na tarefa, e o isolamento entre fazendas nas rotas novas.
 *
 * PE-01 o responsável sem permissão de tela age e comenta na SUA tarefa; na dos outros: 403 TAREFA_SEM_PERMISSAO
 * PE-02 o responsável sem permissão não edita campos, não cria e não exclui; mas vê os comentários
 * PE-03 quem gerencia pela tela (gestão de tarefas: editar) faz tudo em qualquer tarefa, menos criar e excluir
 * PE-04 criar exige "novo" na tela (ou acesso total)
 * PE-05 excluir de vez exige "excluir" (ou acesso total), e só sem execução: senão 409 TAREFA_COM_EXECUCAO
 * PE-06 outra fazenda: tarefa não encontrada em todas as rotas novas, nada gravado
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarFazendaDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { TELAS } from '../src/shared/auth/autorizacaoTela.js';

/** A tela de gestão de tarefas (módulo e id gravados em `permissoes_telas`). */
const GT = TELAS.GESTAO_TAREFAS;

/** @type {import('fastify').FastifyInstance} */
let app;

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

const prisma = () => getPrismaClient();

const req = (method, url, token, payload) =>
  app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

const ok = (r, rotulo = '') => assert.ok(r.statusCode >= 200 && r.statusCode < 300, `${rotulo} ${r.statusCode}: ${r.body}`);

/** Fazenda nova com a conta de acesso total (`is_admin` na Permissão). */
const fazenda = async () => {
  const t = await criarTenant();
  const empresaId = await criarFazendaDeTeste(prisma(), t.cliente.id, 'emp-1');
  const { corpo } = await autenticarNoApp(app, t.credenciais);
  assert.ok(corpo.token, 'login');
  return { clienteId: t.cliente.id, empresaId, token: corpo.token, usuario: t.usuario, senha: t.credenciais.senha };
};

/**
 * Outra pessoa da mesma fazenda. `acoes` = ações liberadas na tela de gestão de tarefas
 * (ex.: ['editar']); sem `acoes`, a pessoa não tem linha de Permissão nenhuma.
 */
const pessoa = async (f, nome, acoes) => {
  const login = `p-${randomUUID().slice(0, 8)}`;
  const hash = (await prisma().usuario.findUnique({ where: { id: f.usuario.id } })).senha_hash;
  const u = await prisma().usuario.create({ data: { cliente_id: f.clienteId, nome, login, senha_hash: hash, papel_tenant: 'usuario' } });
  if (acoes) {
    const linha = { tela_id: GT.tela, visualizar: true, ...Object.fromEntries(acoes.map((a) => [a, true])) };
    await prisma().permissao.create({
      data: { cliente_id: f.clienteId, user_email: login, user_nome: nome, modulos_permitidos: [GT.modulo], permissoes_telas: [linha] },
    });
  }
  const { corpo } = await autenticarNoApp(app, { login, senha: f.senha });
  assert.ok(corpo.token, 'login da pessoa');
  return { id: u.id, nome, token: corpo.token };
};

const criar = (token, extra = {}) => req('POST', '/lancamentos-tarefa', token, { empresa_id: 'emp-1', titulo: 'ROÇAR PASTO', ...extra });

const criarOk = async (token, extra = {}) => {
  const r = await criar(token, extra);
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
};

const acao = (token, id, nome, extra = {}) =>
  req('POST', `/lancamentos-tarefa/${id}/acoes`, token, { operation_id: randomUUID(), acao: nome, ...extra });

const comentar = (token, id, corpo = { texto: 'Recado' }) =>
  req('POST', `/lancamentos-tarefa/${id}/comentarios`, token, { operation_id: randomUUID(), ...corpo });

const audio = (extra = {}) => ({ tipo: 'audio', url: `https://arquivos.exemplo/${randomUUID()}.m4a`, nome: 'recado.m4a', duracao_segundos: 10, tamanho_bytes: 50_000, mime: 'audio/mp4', ...extra });

const anexar = (token, id, anexo = audio()) =>
  req('POST', `/lancamentos-tarefa/${id}/anexos`, token, { operation_id: randomUUID(), anexo });

const statusNoBanco = async (clienteId, id) => (await prisma().lancamentoTarefa.findFirst({ where: { cliente_id: clienteId, id } }))?.status;

const T0 = '2026-11-02T12:00:00.000Z';

describe('D-PROD-392 — responsável sem permissão de tela', () => {
  test('PE-01 age e comenta na sua tarefa; na dos outros: 403 TAREFA_SEM_PERMISSAO', async () => {
    const f = await fazenda();
    const joao = await pessoa(f, 'JOÃO');
    const minha = await criarOk(f.token, { titulo: 'DO JOÃO', responsaveis_ids: [joao.id] });
    const alheia = await criarOk(f.token, { titulo: 'DE OUTRO' });

    const ini = await acao(joao.token, minha.id, 'iniciar', { data_evento: T0 });
    assert.equal(ini.statusCode, 200, ini.body);
    assert.equal(ini.json().status, 'Em Andamento');
    const pau = await acao(joao.token, minha.id, 'pausar', { data_evento: '2026-11-02T12:05:00.000Z', motivo: 'Almoço' });
    assert.equal(pau.statusCode, 200, pau.body);
    ok(await comentar(joao.token, minha.id), 'comenta na sua');
    ok(await anexar(joao.token, minha.id), 'anexa na sua');
    const autorDaPausa = await prisma().historicoLancamentoTarefa.findFirst({ where: { cliente_id: f.clienteId, tarefa_id: minha.id, evento: 'Pausa' } });
    assert.equal(autorDaPausa?.autor_id, joao.id);
    assert.equal(autorDaPausa?.autor_nome, 'JOÃO');

    const r1 = await acao(joao.token, alheia.id, 'iniciar', { data_evento: T0 });
    assert.equal(r1.statusCode, 403, r1.body);
    assert.equal(r1.json().code, 'TAREFA_SEM_PERMISSAO');
    const r2 = await comentar(joao.token, alheia.id);
    assert.equal(r2.statusCode, 403, r2.body);
    assert.equal(r2.json().code, 'TAREFA_SEM_PERMISSAO');
    const r3 = await anexar(joao.token, alheia.id);
    assert.equal(r3.statusCode, 403, r3.body);
    assert.equal(r3.json().code, 'TAREFA_SEM_PERMISSAO');

    assert.equal(await statusNoBanco(f.clienteId, alheia.id), 'Pendente');
    assert.equal(await prisma().comentarioTarefa.count({ where: { cliente_id: f.clienteId, tarefa_id: alheia.id } }), 0);
    assert.equal(await prisma().anexoTarefa.count({ where: { cliente_id: f.clienteId, tarefa_id: alheia.id } }), 0);
  });

  test('PE-01b deixou de ser responsável: perde o acesso à tarefa', async () => {
    const f = await fazenda();
    const joao = await pessoa(f, 'JOÃO');
    const ana = await pessoa(f, 'ANA');
    const t = await criarOk(f.token, { responsaveis_ids: [joao.id, ana.id] });
    ok(await comentar(ana.token, t.id), 'a segunda responsável também comenta');
    const tirou = await req('PATCH', `/lancamentos-tarefa/${t.id}`, f.token, { responsaveis_ids: [ana.id] });
    assert.equal(tirou.statusCode, 200, tirou.body);
    const r = await acao(joao.token, t.id, 'iniciar', { data_evento: T0 });
    assert.equal(r.statusCode, 403, r.body);
    assert.equal(r.json().code, 'TAREFA_SEM_PERMISSAO');
  });

  test('PE-02 não edita campos, não cria, não exclui; mas vê os comentários', async () => {
    const f = await fazenda();
    const joao = await pessoa(f, 'JOÃO');
    const minha = await criarOk(f.token, { titulo: 'DO JOÃO', responsaveis_ids: [joao.id] });
    const alheia = await criarOk(f.token, { titulo: 'DE OUTRO' });
    ok(await comentar(f.token, alheia.id, { texto: 'Recado do gestor' }));

    const editar = await req('PATCH', `/lancamentos-tarefa/${minha.id}`, joao.token, { titulo: 'MUDEI' });
    assert.equal(editar.statusCode, 403, editar.body);
    const prazo = await req('PATCH', `/lancamentos-tarefa/${minha.id}`, joao.token, { data_prevista: '2099-01-01' });
    assert.equal(prazo.statusCode, 403, prazo.body);
    const novo = await criar(joao.token, { titulo: 'NOVA DO JOÃO' });
    assert.equal(novo.statusCode, 403, novo.body);
    const excluir = await req('DELETE', `/lancamentos-tarefa/${minha.id}`, joao.token);
    assert.equal(excluir.statusCode, 403, excluir.body);

    const atual = await prisma().lancamentoTarefa.findFirst({ where: { cliente_id: f.clienteId, id: minha.id } });
    assert.equal(atual.titulo, 'DO JOÃO');
    assert.equal(await prisma().lancamentoTarefa.count({ where: { cliente_id: f.clienteId } }), 2);

    const ver = await req('GET', `/lancamentos-tarefa/${alheia.id}/comentarios`, joao.token);
    assert.equal(ver.statusCode, 200, ver.body);
    assert.deepEqual(ver.json().map((c) => c.texto), ['Recado do gestor']);
  });
});

describe('D-PROD-392 — quem gerencia pela tela', () => {
  test('PE-03 "editar" na gestão de tarefas: age, comenta, edita e exclui anexo de qualquer tarefa', async () => {
    const f = await fazenda();
    const gestor = await pessoa(f, 'GESTOR', ['editar']);
    const joao = await pessoa(f, 'JOÃO');
    const t = await criarOk(f.token, { responsaveis_ids: [joao.id] });

    const ini = await acao(gestor.token, t.id, 'iniciar', { data_evento: T0 });
    assert.equal(ini.statusCode, 200, ini.body);
    ok(await comentar(gestor.token, t.id), 'comenta');
    const editar = await req('PATCH', `/lancamentos-tarefa/${t.id}`, gestor.token, { titulo: 'ROÇAR PASTO GRANDE', data_prevista: '2099-01-01', hora_prevista: '10:00' });
    assert.equal(editar.statusCode, 200, editar.body);
    assert.equal(editar.json().titulo, 'ROÇAR PASTO GRANDE');
    const resp = await req('PATCH', `/lancamentos-tarefa/${t.id}`, gestor.token, { responsaveis_ids: [joao.id, gestor.id] });
    assert.equal(resp.statusCode, 200, resp.body);
    assert.deepEqual(resp.json().responsaveis.map((r) => r.usuario_id), [joao.id, gestor.id]);

    const doJoao = await anexar(joao.token, t.id);
    ok(doJoao);
    ok(await req('DELETE', `/lancamentos-tarefa/${t.id}/anexos/${doJoao.json().id}`, gestor.token), 'o gestor exclui o anexo do João');

    const conc = await acao(gestor.token, t.id, 'concluir', { data_evento: '2026-11-02T13:00:00.000Z', observacao: 'Pronto' });
    assert.equal(conc.statusCode, 200, conc.body);
  });

  test('PE-03b só "visualizar" na tela não gerencia', async () => {
    const f = await fazenda();
    const leitor = await pessoa(f, 'LEITOR', []);
    const t = await criarOk(f.token);
    const r = await acao(leitor.token, t.id, 'iniciar', { data_evento: T0 });
    assert.equal(r.statusCode, 403, r.body);
    assert.equal(r.json().code, 'TAREFA_SEM_PERMISSAO');
    const e = await req('PATCH', `/lancamentos-tarefa/${t.id}`, leitor.token, { titulo: 'X' });
    assert.equal(e.statusCode, 403, e.body);
  });

  test('PE-04 criar exige "novo" na tela (ou acesso total)', async () => {
    const f = await fazenda();
    const soEditar = await pessoa(f, 'SÓ EDITAR', ['editar']);
    const comNovo = await pessoa(f, 'COM NOVO', ['novo']);
    const r1 = await criar(soEditar.token);
    assert.equal(r1.statusCode, 403, r1.body);
    const r2 = await criar(comNovo.token, { titulo: 'CRIADA PELO NOVO' });
    assert.equal(r2.statusCode, 201, r2.body);
    const r3 = await criar(f.token, { titulo: 'CRIADA PELO ACESSO TOTAL' });
    assert.equal(r3.statusCode, 201, r3.body);
    assert.equal(await prisma().lancamentoTarefa.count({ where: { cliente_id: f.clienteId } }), 2);
  });

  test('PE-05 excluir de vez exige "excluir", e só sem execução: senão 409 TAREFA_COM_EXECUCAO', async () => {
    const f = await fazenda();
    const soEditar = await pessoa(f, 'SÓ EDITAR', ['editar']);
    const excluidor = await pessoa(f, 'EXCLUIDOR', ['excluir']);

    const limpa = await criarOk(f.token, { titulo: 'SEM EXECUÇÃO' });
    ok(await comentar(f.token, limpa.id), 'comentário não é execução');
    const semPermissao = await req('DELETE', `/lancamentos-tarefa/${limpa.id}`, soEditar.token);
    assert.equal(semPermissao.statusCode, 403, semPermissao.body);
    const pelaTela = await req('DELETE', `/lancamentos-tarefa/${limpa.id}`, excluidor.token);
    assert.equal(pelaTela.statusCode, 204, pelaTela.body);
    assert.equal(await prisma().lancamentoTarefa.count({ where: { cliente_id: f.clienteId, id: limpa.id } }), 0);
    assert.equal(await prisma().comentarioTarefa.count({ where: { cliente_id: f.clienteId, tarefa_id: limpa.id } }), 0, 'os comentários saem junto');

    const pelaAdmin = await criarOk(f.token, { titulo: 'OUTRA SEM EXECUÇÃO' });
    const r0 = await req('DELETE', `/lancamentos-tarefa/${pelaAdmin.id}`, f.token);
    assert.equal(r0.statusCode, 204, r0.body);

    // Cada evento de execução impede a exclusão (cancelar no lugar).
    const casos = [
      ['iniciada', [['iniciar', {}]]],
      ['pausada', [['iniciar', {}], ['pausar', {}]]],
      ['retomada', [['iniciar', {}], ['pausar', {}], ['retomar', {}]]],
      ['concluída', [['iniciar', {}], ['concluir', { observacao: 'Pronto' }]]],
      ['reaberta', [['iniciar', {}], ['concluir', { observacao: 'Pronto' }], ['reabrir', { motivo: 'Faltou' }]]],
      ['cancelada', [['cancelar', { motivo: 'Chuva' }]]],
    ];
    for (const [rotulo, passos] of casos) {
      const t = await criarOk(f.token, { titulo: `TAREFA ${rotulo}` });
      let minuto = 0;
      for (const [nome, extra] of passos) {
        minuto += 1;
        const r = await acao(f.token, t.id, nome, { data_evento: new Date(Date.parse(T0) + minuto * 60_000).toISOString(), ...extra });
        assert.equal(r.statusCode, 200, `${rotulo}/${nome}: ${r.body}`);
      }
      for (const token of [f.token, excluidor.token]) {
        const r = await req('DELETE', `/lancamentos-tarefa/${t.id}`, token);
        assert.equal(r.statusCode, 409, `${rotulo}: ${r.body}`);
        assert.equal(r.json().code, 'TAREFA_COM_EXECUCAO', rotulo);
      }
      assert.equal(await prisma().lancamentoTarefa.count({ where: { cliente_id: f.clienteId, id: t.id } }), 1, `${rotulo} continua lá`);
    }
  });
});

describe('D-PROD-392 — outra fazenda', () => {
  test('PE-06 tarefa de outra fazenda: não encontrada em todas as rotas novas, nada gravado', async () => {
    const a = await fazenda();
    const b = await fazenda();
    const t = await criarOk(a.token);
    const anexoDeA = await anexar(a.token, t.id);
    ok(anexoDeA);
    const antes = await prisma().historicoLancamentoTarefa.count({ where: { cliente_id: a.clienteId, tarefa_id: t.id } });

    const recusada = (r, rotulo) => {
      assert.ok([403, 404].includes(r.statusCode), `${rotulo}: ${r.statusCode} ${r.body}`);
    };
    recusada(await acao(b.token, t.id, 'iniciar', { data_evento: T0 }), 'ação');
    recusada(await acao(b.token, t.id, 'cancelar', { motivo: 'invasão' }), 'cancelar');
    recusada(await req('GET', `/lancamentos-tarefa/${t.id}/comentarios`, b.token), 'ver comentários');
    recusada(await comentar(b.token, t.id), 'comentar');
    recusada(await anexar(b.token, t.id), 'anexar');
    recusada(await req('DELETE', `/lancamentos-tarefa/${t.id}/anexos/${anexoDeA.json().id}`, b.token), 'excluir anexo');
    recusada(await req('DELETE', `/lancamentos-tarefa/${t.id}`, b.token), 'excluir tarefa');
    recusada(await req('PATCH', `/lancamentos-tarefa/${t.id}`, b.token, { titulo: 'INVADIDA', responsaveis_ids: [] }), 'editar');

    // A tarefa de B não alcança o anexo de A pelo id.
    const tB = await criarOk(b.token, { empresa_id: b.empresaId });
    recusada(await req('DELETE', `/lancamentos-tarefa/${tB.id}/anexos/${anexoDeA.json().id}`, b.token), 'excluir anexo alheio pela própria tarefa');

    assert.equal(await statusNoBanco(a.clienteId, t.id), 'Pendente');
    assert.equal((await prisma().lancamentoTarefa.findFirst({ where: { id: t.id } })).titulo, 'ROÇAR PASTO');
    assert.equal(await prisma().comentarioTarefa.count({ where: { tarefa_id: t.id } }), 0);
    assert.equal(await prisma().anexoTarefa.count({ where: { tarefa_id: t.id } }), 1);
    assert.equal(await prisma().historicoLancamentoTarefa.count({ where: { cliente_id: a.clienteId, tarefa_id: t.id } }), antes);
    assert.equal(await prisma().comentarioTarefa.count({ where: { cliente_id: b.clienteId } }), 0);
    assert.equal(await prisma().anexoTarefa.count({ where: { cliente_id: b.clienteId } }), 0);

    const ver = await req('GET', `/lancamentos-tarefa/${t.id}/comentarios`, a.token);
    assert.equal(ver.statusCode, 200, ver.body);
  });
});
