/**
 * D-PROD-591 — automações do MAK IA. Sem banco: validação, próxima hora no fuso, segredo do agendador.
 * PostgreSQL real: só administrador cria; auditado; o agendador sem a chave não existe; evento vira aviso uma vez;
 * agenda roda na hora e marca a próxima; reposição avisa uma vez por dia; a regra roda com a permissão de quem
 * criou, relida a cada passada; avisos só para quem lê o módulo; nada fora do tenant.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { gerarSenhaHash } from '../src/modules/auth/authService.js';
import { codificarCursor } from '../src/centralEventos/centralEventos.js';
import { normalizarAutomacao, proximaHora } from '../src/modules/automacoes/automacaoService.js';
import { agendadorAutorizado } from '../src/modules/automacoes/automacaoRoutes.js';

const SEGREDO = 'segredo-do-agendador-de-teste-1234';

describe('sem banco', () => {
  test('valida e normaliza; recusa o que não fecha', () => {
    assert.deepEqual(normalizarAutomacao({ nome: ' Entradas ', gatilho: 'evento', acao: 'aviso_eventos', eventos: ['estoque.entrada_confirmada', 'estoque.entrada_confirmada'] }),
      { nome: 'Entradas', gatilho: 'evento', acao: 'aviso_eventos', eventos: ['estoque.entrada_confirmada'], agenda_hora: null, ativo: true });
    assert.equal(normalizarAutomacao({ nome: 'Dia', gatilho: 'agenda', agenda_hora: 7, acao: 'aviso_reposicao' }).agenda_hora, 7);
    for (const ruim of [
      { gatilho: 'evento', acao: 'aviso_eventos', eventos: ['estoque.entrada_confirmada'] },
      { nome: 'x', gatilho: 'sempre', acao: 'aviso_eventos', eventos: ['estoque.entrada_confirmada'] },
      { nome: 'x', gatilho: 'evento', acao: 'lancar_saida', eventos: ['estoque.entrada_confirmada'] },
      { nome: 'x', gatilho: 'evento', acao: 'aviso_eventos', eventos: [] },
      { nome: 'x', gatilho: 'evento', acao: 'aviso_eventos', eventos: ['nao.existe'] },
      { nome: 'x', gatilho: 'evento', acao: 'aviso_eventos', eventos: ['estoque.entrada_confirmada'], agenda_hora: 3 },
      { nome: 'x', gatilho: 'agenda', acao: 'aviso_eventos', agenda_hora: 24 },
    ]) assert.throws(() => normalizarAutomacao(ruim), (e) => e.code === 'REQUEST_VALIDATION_FAILED', JSON.stringify(ruim));
  });

  test('próxima hora cheia no fuso da fazenda', () => {
    const agora = new Date('2027-06-15T15:20:00.000Z'); // 12:20 em São Paulo, 11:20 em Cuiabá
    assert.equal(proximaHora(agora, 7, 'America/Sao_Paulo').toISOString(), '2027-06-16T10:00:00.000Z');
    assert.equal(proximaHora(agora, 13, 'America/Sao_Paulo').toISOString(), '2027-06-15T16:00:00.000Z');
    assert.equal(proximaHora(agora, 12, 'America/Cuiaba').toISOString(), '2027-06-15T16:00:00.000Z');
    assert.equal(proximaHora(new Date('2027-06-15T10:00:00.000Z'), 7, 'America/Sao_Paulo').toISOString(), '2027-06-16T10:00:00.000Z', 'na hora exata vai para o dia seguinte');
  });

  test('segredo do agendador: só Bearer igual e de tamanho seguro', () => {
    assert.equal(agendadorAutorizado(`Bearer ${SEGREDO}`, SEGREDO), true);
    assert.equal(agendadorAutorizado(`Bearer ${SEGREDO}x`, SEGREDO), false);
    assert.equal(agendadorAutorizado(SEGREDO, SEGREDO), false);
    assert.equal(agendadorAutorizado(undefined, SEGREDO), false);
    assert.equal(agendadorAutorizado('Bearer curto', 'curto'), false);
    assert.equal(agendadorAutorizado('Bearer ', ''), false);
  });
});

describe('PostgreSQL', () => {
  /** @type {import('fastify').FastifyInstance} */
  let app;
  const prisma = () => getPrismaClient();
  const segredoAntes = process.env.AUTOMACOES_SEGREDO;
  before(async () => { process.env.AUTOMACOES_SEGREDO = SEGREDO; app = await criarApp(); await app.ready(); });
  after(async () => {
    if (segredoAntes === undefined) delete process.env.AUTOMACOES_SEGREDO; else process.env.AUTOMACOES_SEGREDO = segredoAntes;
    await app.close(); await encerrar();
  });
  beforeEach(async () => { await limparBanco(); });

  const chamar = (method, url, token, payload) => app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) });
  const rodar = () => chamar('POST', '/automacoes/rodar', SEGREDO);
  let seq = 0;

  const cenario = async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const c = adm.cliente.id;
    const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
    const ureia = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: 'Ureia', unidade_principal_estoque: 'KG' } });
    const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
    const { corpo } = await autenticarNoApp(app, adm.credenciais);
    const token = corpo.token;
    const motivos = (await chamar('GET', '/estoque/motivos-entrada', token)).json().items;
    const implantacao = motivos.find((m) => m.nome === 'Saldo de implantação').id;
    // Implantação: uma por produto, então cada entrada nova usa um produto novo (a primeira, a Ureia).
    let usados = 0;
    const entrar = async (quantidade = '10') => {
      const produto = usados++ === 0 ? ureia
        : await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: `Sal ${seq}`, unidade_principal_estoque: 'KG' } });
      const r = await chamar('POST', '/estoque/entradas', token, {
        empresa_id: e.id, operation_id: `op-${randomUUID()}`, motivo_id: implantacao, data_entrada: new Date().toISOString().slice(0, 10),
        itens: [{ produto_id: produto.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade, custo_unitario: '3' }],
      });
      assert.equal(r.statusCode, 201, r.body);
      return r.json();
    };
    /** Joga os fatos do tenant (e o cursor da automação) para trás, para passar do atraso de segurança. */
    const envelhecer = async (automacaoId) => {
      await prisma().auditLog.updateMany({ where: { cliente_id: c, entidade: { not: 'Automacao' } }, data: { createdAt: new Date(Date.now() - 5 * 60 * 1000) } });
      if (automacaoId) {
        await prisma().automacao.update({ where: { cliente_id_id: { cliente_id: c, id: automacaoId } }, data: { cursor_eventos: codificarCursor({ t: new Date(Date.now() - 10 * 60 * 1000).toISOString(), i: '~' }) } });
      }
    };
    const criar = async (corpoExtra) => {
      const r = await chamar('POST', '/automacoes', token, { empresa_id: e.id, operation_id: `op-${randomUUID()}`, ...corpoExtra });
      assert.equal(r.statusCode, 201, r.body);
      return r.json();
    };
    return { adm, c, e, ureia, galpao, token, entrar, envelhecer, criar };
  };

  test('só administrador mexe; criar, alterar e excluir são auditados', async () => {
    const x = await cenario();
    const a = await x.criar({ nome: 'Entradas', gatilho: 'evento', acao: 'aviso_eventos', eventos: ['estoque.entrada_confirmada'] });
    assert.equal(a.criado_por, x.adm.usuario.id);
    const alterada = await chamar('PATCH', `/automacoes/${a.id}`, x.token, { empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, nome: 'Entradas do dia', gatilho: 'agenda', agenda_hora: 6 });
    assert.equal(alterada.statusCode, 200, alterada.body);
    assert.equal(alterada.json().agenda_hora, 6);
    const lista = await chamar('GET', `/automacoes?empresa_id=${x.e.id}`, x.token);
    assert.deepEqual(lista.json().items.map((i) => i.nome), ['Entradas do dia']);
    const excluir = () => ({ empresa_id: x.e.id, operation_id: `op-${randomUUID()}` });
    assert.equal((await chamar('DELETE', `/automacoes/${a.id}`, x.token)).statusCode, 400, 'sem empresa e recibo');
    assert.equal((await chamar('DELETE', `/automacoes/${a.id}`, x.token, excluir())).statusCode, 200);
    assert.equal((await chamar('DELETE', `/automacoes/${a.id}`, x.token, excluir())).json().code, 'AUTOMACAO_NOT_FOUND');
    const acoes = (await prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'Automacao' }, orderBy: { createdAt: 'asc' } })).map((l) => l.acao);
    assert.deepEqual(acoes, ['automacao.criar', 'automacao.editar', 'automacao.excluir']);

    // Usuário comum, mesmo com todas as telas, não cria nem lista.
    const login = `op-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash: await gerarSenhaHash('senha-de-teste-1'), papel_tenant: 'usuario' } });
    await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Op', is_admin: true } });
    const op = (await autenticarNoApp(app, { login, senha: 'senha-de-teste-1' })).corpo.token;
    assert.equal((await chamar('POST', '/automacoes', op, { empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, nome: 'x', gatilho: 'agenda', agenda_hora: 1, acao: 'aviso_reposicao' })).statusCode, 403);
    assert.equal((await chamar('GET', `/automacoes?empresa_id=${x.e.id}`, op)).statusCode, 403);

    // Outro tenant não enxerga nem altera.
    const y = await cenario();
    const b = await y.criar({ nome: 'Deles', gatilho: 'agenda', agenda_hora: 5, acao: 'aviso_reposicao' });
    assert.equal((await chamar('PATCH', `/automacoes/${b.id}`, x.token, { empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, nome: 'meu' })).json().code, 'AUTOMACAO_NOT_FOUND');
    assert.equal((await chamar('GET', `/automacoes?empresa_id=${y.e.id}`, x.token)).statusCode, 404);
  });

  test('agendador: sem a chave, a rota não existe; com ela, roda', async () => {
    for (const cab of [undefined, 'Bearer errado-errado-errado-errado']) {
      const r = await app.inject({ method: 'POST', url: '/automacoes/rodar', headers: cab ? { authorization: cab } : {} });
      assert.equal(r.statusCode, 404);
    }
    const r = await rodar();
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { rodadas: 0, avisos: 0, erros: 0, puladas: 0 });
  });

  test('evento vira aviso uma vez; fato velho, de antes da regra, não dispara', async () => {
    const x = await cenario();
    await x.entrar();
    await x.envelhecer();
    const a = await x.criar({ nome: 'Entradas', gatilho: 'evento', acao: 'aviso_eventos', eventos: ['estoque.entrada_confirmada'] });
    assert.equal((await rodar()).json().avisos, 0, 'a entrada de antes da regra fica de fora');

    await x.entrar();
    await x.entrar();
    await x.envelhecer(a.id);
    const primeira = (await rodar()).json();
    assert.equal(primeira.rodadas, 1);
    assert.equal(primeira.avisos, 1);
    assert.equal((await rodar()).json().avisos, 0, 'o cursor andou: não repete');

    const avisos = (await chamar('GET', `/avisos?empresa_id=${x.e.id}`, x.token)).json().items;
    assert.equal(avisos.length, 1);
    assert.equal(avisos[0].modulo, 'estoque');
    assert.equal(avisos[0].titulo, 'Entradas');
    assert.match(avisos[0].texto, /: 3$/, 'as três entradas desde o cursor antigo');
    const gravada = await prisma().automacao.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: a.id } } });
    assert.ok(gravada.ultima_em);
    assert.equal(gravada.ultimo_erro, null);
  });

  test('agenda: só roda na hora; reposição avisa uma vez por dia e marca a próxima', async () => {
    const x = await cenario();
    await x.entrar('10');
    const repos = await chamar('PUT', '/estoque/reposicao', x.token, { empresa_id: x.e.id, produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: '50' });
    assert.equal(repos.statusCode < 300, true, repos.body);
    const a = await x.criar({ nome: 'Reposição', gatilho: 'agenda', agenda_hora: 6, acao: 'aviso_reposicao' });
    assert.ok(new Date(a.proxima_em) > new Date());
    assert.equal((await rodar()).json().rodadas, 0, 'fora da hora não roda');

    await prisma().automacao.update({ where: { cliente_id_id: { cliente_id: x.c, id: a.id } }, data: { proxima_em: new Date(Date.now() - 60_000) } });
    const r = (await rodar()).json();
    assert.deepEqual([r.rodadas, r.avisos], [1, 1]);
    const aviso = (await chamar('GET', `/avisos?empresa_id=${x.e.id}`, x.token)).json().items[0];
    assert.match(aviso.titulo, /Ureia/);
    assert.match(aviso.texto, /Galpão/);
    const depois = await prisma().automacao.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: a.id } } });
    assert.ok(depois.proxima_em > new Date(), 'marcou a próxima');

    await prisma().automacao.update({ where: { cliente_id_id: { cliente_id: x.c, id: a.id } }, data: { proxima_em: new Date(Date.now() - 60_000) } });
    assert.equal((await rodar()).json().avisos, 0, 'no mesmo dia, o mesmo aviso não se repete');
  });

  test('roda com a permissão de quem criou, relida a cada passada; avisos só para quem lê o módulo', async () => {
    const x = await cenario();
    const a = await x.criar({ nome: 'Entradas', gatilho: 'evento', acao: 'aviso_eventos', eventos: ['estoque.entrada_confirmada'] });
    await x.entrar();
    await x.envelhecer(a.id);
    // Quem criou deixou de ser administrador e perdeu o Estoque.
    await prisma().usuario.update({ where: { cliente_id_id: { cliente_id: x.c, id: x.adm.usuario.id } }, data: { papel_tenant: 'usuario' } });
    await prisma().permissao.updateMany({ where: { cliente_id: x.c }, data: { is_admin: false, modulos_permitidos: ['suporte-mapa'], permissoes_telas: [] } });
    const r = (await rodar()).json();
    assert.equal(r.avisos, 0);
    assert.equal(await prisma().avisoInterno.count({ where: { cliente_id: x.c } }), 0);
    const gravada = await prisma().automacao.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: a.id } } });
    assert.ok(gravada.ultimo_erro, 'o erro fica anotado na regra');

    // Aviso existente não aparece para quem não lê o Estoque.
    await prisma().avisoInterno.create({ data: { cliente_id: x.c, empresa_id: x.e.id, modulo: 'estoque', titulo: 't', texto: 'x', chave: 'k1' } });
    const login = `op-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash: await gerarSenhaHash('senha-de-teste-1'), papel_tenant: 'usuario' } });
    await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Op', modulos_permitidos: ['suporte-mapa'], permissoes_telas: [] } });
    const op = (await autenticarNoApp(app, { login, senha: 'senha-de-teste-1' })).corpo.token;
    assert.deepEqual((await chamar('GET', `/avisos?empresa_id=${x.e.id}`, op)).json().items, []);
  });
});
