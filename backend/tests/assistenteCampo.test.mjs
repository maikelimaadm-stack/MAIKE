/**
 * D-PROD-752 — atividades, máquinas, manutenção e bebedouros pelo chat. PostgreSQL real, HTTP autenticado, IA FALSA.
 *
 *  - as consultas novas passam pela rota real, com a empresa do chat;
 *  - lançar manutenção e atividade em vários pastos: cartão com nomes, só o Confirmar grava, uma vez, com auditoria;
 *  - os fatos aparecem na central de eventos (e as automações podem olhar para eles);
 *  - máquina de outra fazenda e pessoa sem a tela são recusadas; bebedouro pede a tela, mesmo com a rota aberta.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { montarTenant, prisma } from './gestaoP3Cenario.mjs';
import { definirFabricaClienteAssistente } from '../src/modules/assistente/assistenteService.js';

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {any} */
let x;
before(async () => { app = await criarApp(); await app.ready(); });
after(async () => { definirFabricaClienteAssistente(null); await app.close(); await encerrar(); });
beforeEach(async () => { await limparBanco(); x = await montarTenant(app); });

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
const usar = (nome, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${randomUUID().slice(0, 8)}`, name: nome, input }] });
/** Uma ferramenta e a resposta final. Devolve o que a ferramenta respondeu e os cartões. */
const pedir = async (nome, input, { token = x.token, pergunta = 'lança para mim' } = {}) => {
  const pedidos = [];
  const respostas = [usar(nome, input), { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Pronto.' }] }];
  const proxima = (params) => { pedidos.push(structuredClone(params)); return respostas[Math.min(pedidos.length, 2) - 1]; };
  definirFabricaClienteAssistente(() => ({ beta: { messages: { create: async (p) => proxima(p), stream: (p) => ({ on() { return this; }, finalMessage: async () => proxima(p) }) } } }));
  const r = await chamar('POST', '/assistente/perguntar', token, { empresa_id: x.e1.id, pergunta });
  assert.equal(r.statusCode, 200, r.body);
  const volta = pedidos[1].messages.at(-1).content[0];
  return { erro: volta.is_error === true ? volta.content : null, dados: volta.is_error ? null : JSON.parse(volta.content), acoes: r.json().acoes ?? [] };
};
const consultar = (operacao, parametros = {}, extra = {}) => pedir('consultar_sistema', { operacao, parametros }, extra);
const confirmar = async (acao) => (await chamar('POST', '/assistente/lancamentos/confirmar', x.token, { vale: acao.vale })).json();
const linhas = (acao) => Object.fromEntries(acao.linhas.map((l) => [l.rotulo, l.valor]));

let seq = 0;
const maquina = async (e, nome) => {
  const familia = await prisma().familiaPatrimonial.create({ data: { cliente_id: x.c, codigo: `MAQ_C${++seq}`, nome: `Máquinas ${seq}`, natureza: 'MAQUINA' } });
  const tipo = await prisma().tipoPatrimonial.create({ data: { cliente_id: x.c, familia_id: familia.id, codigo: `TRATOR_C${++seq}`, nome: `Trator ${seq}` } });
  return prisma().bemPatrimonial.create({ data: { cliente_id: x.c, empresa_id: e.id, numero: `B-${++seq}`, nome, natureza: 'MAQUINA', familia_id: familia.id, tipo_id: tipo.id, medidor_tipo: 'SEM_MEDIDOR' } });
};
const recentes = () => pedir('eventos_recentes', {});

describe('MAK IA — atividades, máquinas, manutenção e bebedouros (D-PROD-752)', () => {
  test('manutenção: consulta a máquina, mostra o cartão com o nome, grava uma vez e vira fato', async () => {
    const trator = await maquina(x.e1, 'Trator Azul');
    const lista = await consultar('maquinas.consultar', { q: 'Trator' });
    assert.ok(JSON.stringify(lista.dados).includes(trator.id), lista.erro ?? '');
    assert.equal((await pedir('consultar_sistema', { operacao: 'maquinas.detalhar', id: trator.id })).erro, null);

    const corpo = { bem_id: trator.id, tipo: 'CORRETIVA', descricao: 'Trocar a mangueira', data: '2026-12-01', oficina_id: x.e1.prest.id };
    const p = await pedir('preparar_lancamento', { operacao: 'manutencao.confirmar', corpo, resumo: 'Manutenção do trator' });
    assert.equal(p.erro, null);
    const l = linhas(p.acoes[0]);
    assert.match(l['Máquina'], /Trator Azul/);
    assert.equal(l.Oficina, 'PRESTADOR 1');
    assert.equal(l['Descrição'], 'Trocar a mangueira');
    assert.ok(!JSON.stringify(p.acoes[0].linhas).includes(trator.id), 'cartão sem id');
    assert.equal(await prisma().manutencaoBem.count(), 0, 'preparar não grava');
    assert.equal((await confirmar(p.acoes[0])).lancado, true);
    await confirmar(p.acoes[0]);
    assert.equal(await prisma().manutencaoBem.count(), 1);
    assert.equal((await consultar('manutencao.consultar', { bem_id: trator.id, situacao: 'ABERTA' })).erro, null);
    assert.equal((await consultar('manutencao.planos.consultar')).erro, null);
    assert.ok((await recentes()).dados.eventos.some((e) => e.tipo === 'manutencao.lancada'));

    const deFora = await maquina(x.e2, 'Trator da outra');
    const n = await pedir('preparar_lancamento', { operacao: 'manutencao.confirmar', corpo: { ...corpo, bem_id: deFora.id }, resumo: 'x' });
    assert.match(n.erro ?? '', /não achei máquina ou veículo/);
    assert.deepEqual(n.acoes, []);
  });

  test('D-PROD-871: o responsável é achado pelo nome, aparece no cartão e na consulta; quem saiu ou é de fora não entra', async () => {
    const trator = await maquina(x.e1, 'Trator Azul');
    const pessoa = (nome, cliente_id = x.c, ativo = true) => prisma().usuario.create({ data: { cliente_id, nome, login: `u-${randomUUID().slice(0, 8)}`, senha_hash: 'x', ativo } });
    const [ana, outraAna, saiu, deFora] = [await pessoa('Ana Lima'), await pessoa('Ana Souza'), await pessoa('Ana Velha', x.c, false), await pessoa('Ana de Fora', (await montarTenant(app)).c)];
    const { dados } = await consultar('maquinas.responsaveis.consultar', { q: 'ana' });
    const texto = JSON.stringify(dados);
    assert.deepEqual([ana, outraAna, saiu, deFora].map((p) => texto.includes(p.id)), [true, true, false, false], texto);

    const preparar = (responsavel_usuario_id) => pedir('preparar_lancamento', { operacao: 'manutencao.confirmar', corpo: { bem_id: trator.id, tipo: 'CORRETIVA', descricao: 'Trocar a mangueira', data: '2026-12-01', responsavel_usuario_id }, resumo: 'Manutenção do trator' });
    const p = await preparar(ana.id);
    assert.equal(p.erro, null);
    assert.deepEqual(p.acoes[0].linhas.filter((l) => l.rotulo === 'Responsável').map((l) => l.valor), ['Ana Lima']);
    assert.ok(!JSON.stringify(p.acoes[0].linhas).includes(ana.id), 'cartão sem id');
    assert.equal((await confirmar(p.acoes[0])).lancado, true);
    assert.equal((await prisma().manutencaoBem.findFirst()).responsavel_usuario_id, ana.id);
    assert.match(JSON.stringify((await consultar('manutencao.consultar', { bem_id: trator.id })).dados), /"responsavel_nome":"Ana Lima"/);

    for (const [id, diz] of [[saiu.id, /responsável está inativo/], [deFora.id, /não achei usuário/]]) {
      const n = await preparar(id);
      assert.match(n.erro ?? '', diz);
      assert.deepEqual(n.acoes, []);
    }
    assert.equal(await prisma().manutencaoBem.count(), 1);
  });

  test('atividade em vários pastos: um cartão, um lançamento por pasto, um fato para cada', async () => {
    const setor = await prisma().setor.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, numero_setor: '1', nome: 'Retiro' } });
    const pastos = await Promise.all(['Pasto A', 'Pasto B'].map((nome, i) => prisma().areaPastagem.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, setor_id: setor.id, setor_nome: setor.nome, nome, numero_area: `${i + 1}`, tamanho_hectares: '10' } })));
    const grupo = await prisma().grupoAtividade.create({ data: { cliente_id: x.c, nome_grupo: 'Manejo' } });
    const tipo = await prisma().tipoAtividade.create({ data: { cliente_id: x.c, nome: 'Roçada', grupo_atividade_id: grupo.id, grupo_atividade_nome: grupo.nome_grupo } });
    const p = await pedir('preparar_lancamento', { operacao: 'atividades.varios_pastos.confirmar', corpo: { area_ids: pastos.map((a) => a.id), tipo_atividade_id: tipo.id, data: '2026-12-01' }, resumo: 'Roçada em dois pastos' });
    assert.equal(p.erro, null);
    assert.equal(linhas(p.acoes[0]).Pastos, 'Pasto A, Pasto B');
    assert.equal(linhas(p.acoes[0]).Atividade, 'Roçada');
    assert.equal((await confirmar(p.acoes[0])).lancado, true);
    assert.equal(await prisma().apontamentoAtividade.count(), 2);
    assert.equal((await consultar('atividades.consultar', { area_id: pastos[0].id })).erro, null);
    assert.equal((await consultar('atividades.servicos_concluidos.consultar')).erro, null);
    assert.equal((await consultar('maquinas.em_servico.consultar')).erro, null);
    assert.equal((await recentes()).dados.eventos.filter((e) => e.tipo === 'atividades.lancada').length, 2);
  });

  test('bebedouros: quem vê a tela consulta; quem não vê não consulta, e não lança manutenção', async () => {
    assert.equal((await consultar('bebedouros.consultar')).erro, null);
    assert.equal((await consultar('bebedouros.historico.consultar')).erro, null);
    const op = await x.conta({ modulos_permitidos: ['suporte-mapa', 'mak-ia'], permissoes_telas: [{ tela_id: 'mak-ia-chat', visualizar: true }, { modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true }] });
    for (const operacao of ['bebedouros.consultar', 'maquinas.consultar', 'manutencao.consultar', 'atividades.consultar']) {
      assert.match((await consultar(operacao, {}, { token: op.token })).erro ?? '', /não tem permissão/, operacao);
    }
    const p = await pedir('preparar_lancamento', { operacao: 'manutencao.confirmar', corpo: {}, resumo: 'x' }, { token: op.token });
    assert.match(p.erro ?? '', /não tem permissão/);
  });
});
