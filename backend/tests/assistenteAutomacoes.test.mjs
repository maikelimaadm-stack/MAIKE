/**
 * D-PROD-599 — MAK IA etapa 4: avisos e automações pelo chat. PostgreSQL real, HTTP autenticado, API da Anthropic FALSA.
 *
 *  - automações entram no catálogo como módulo só do administrador (a mesma guarda das rotas);
 *  - "me avise quando…": o chat prepara criar/alterar/excluir a automação num cartão; Confirmar grava pela rota real
 *    (POST, PATCH e DELETE), com recibo (o segundo toque não grava de novo) e auditoria;
 *  - quem não é administrador não recebe o cartão, mesmo com o chat liberado;
 *  - `avisos_recentes` lê os avisos que as automações gravaram, só da empresa do chat.
 */

import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { montarTenant, prisma } from './gestaoP3Cenario.mjs';
import { definirFabricaClienteAssistente, FERRAMENTAS } from '../src/modules/assistente/assistenteService.js';
import { OPERACOES_LANCAVEIS } from '../src/modules/assistente/assistenteLancamentos.js';
import { CATALOGO, operacaoPermitida } from '../src/catalogoSistema/catalogoSistema.js';

/** @type {import('fastify').FastifyInstance} */
let app;
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
});
after(async () => {
  definirFabricaClienteAssistente(null);
  await app.close();
  await encerrar();
});
afterEach(() => definirFabricaClienteAssistente(null));

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });

const roteiro = (respostas) => {
  const pedidos = [];
  let i = 0;
  const proxima = (params) => {
    pedidos.push(structuredClone(params));
    const r = respostas[Math.min(i, respostas.length - 1)];
    i += 1;
    return r;
  };
  definirFabricaClienteAssistente(() => ({
    beta: { messages: { create: async (params) => proxima(params), stream: (params) => ({ on() { return this; }, finalMessage: async () => proxima(params) }) } },
  }));
  return pedidos;
};
const usar = (nome, input = {}) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${randomUUID().slice(0, 8)}`, name: nome, input }] });
const final = (texto) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: texto }] });
const resultado = (pedido) => pedido.messages.at(-1).content[0];
const perguntar = (token, empresaId, pergunta = 'me avise quando entrar coisa no estoque') =>
  chamar('POST', '/assistente/perguntar', token, { empresa_id: empresaId, pergunta });
const confirmar = (token, vale) => chamar('POST', '/assistente/lancamentos/confirmar', token, { vale });
const linhas = (acao) => Object.fromEntries(acao.linhas.map((l) => [l.rotulo, l.valor]));
const auditoria = (c) => prisma().auditLog.findMany({ where: { cliente_id: c, entidade: 'Automacao' }, orderBy: { createdAt: 'asc' } }).then((l) => l.map((x) => x.acao));

describe('MAK IA etapa 4 — avisos e automações pelo chat (D-PROD-599)', () => {
  test('automações são lançáveis e só do administrador da conta', () => {
    for (const id of ['automacoes.criar', 'automacoes.alterar', 'automacoes.excluir']) assert.ok(OPERACOES_LANCAVEIS.includes(id), id);
    assert.ok(!OPERACOES_LANCAVEIS.includes('automacoes.consultar'), 'consultar é leitura');
    const ops = CATALOGO.operacoes.filter((op) => op.modulo === 'automacoes');
    assert.deepEqual(ops.map((op) => `${op.rota.metodo} ${op.rota.url}`).sort(),
      ['DELETE /automacoes/:id', 'GET /automacoes', 'PATCH /automacoes/:id', 'POST /automacoes']);
    const acessoTotal = { ativo: true, adminReal: false, registro: { is_admin: true } };
    for (const op of ops) {
      assert.equal(operacaoPermitida({ ativo: true, adminReal: true }, op), true, op.id);
      assert.equal(operacaoPermitida(acessoTotal, op), false, `${op.id}: acesso total da tela não basta`);
      assert.equal(operacaoPermitida({ ativo: false, adminReal: true }, op), false, `${op.id}: conta inativa`);
    }
    assert.ok(FERRAMENTAS.some((f) => f.name === 'avisos_recentes'));
  });

  test('criar, alterar e excluir pelo chat: cartão, Confirmar pela rota real, uma vez só, auditado', async () => {
    const x = await montarTenant(app);
    const total = () => prisma().automacao.count({ where: { cliente_id: x.c } });

    // Criar: o formato traz a lista fechada de ações e de eventos.
    let pedidos = roteiro([
      usar('formato_lancamento', { operacao: 'automacoes.criar' }),
      usar('preparar_lancamento', {
        operacao: 'automacoes.criar',
        corpo: { nome: 'Entradas no estoque', gatilho: 'evento', eventos: ['estoque.entrada_confirmada'], acao: 'aviso_eventos' },
        resumo: 'Avisar quando entrar coisa no estoque',
      }),
      final('Confira e toque em Confirmar.'),
    ]);
    let r = await perguntar(x.token, x.e1.id);
    assert.equal(r.statusCode, 200, r.body);
    const formato = JSON.parse(resultado(pedidos[1]).content);
    assert.ok(formato.corpo.properties.acao.enum.includes('aviso_eventos'), 'a ação vem como lista fechada');
    assert.ok(formato.corpo.properties.eventos.items.enum.includes('estoque.entrada_confirmada'), 'os eventos vêm como lista fechada');
    assert.notEqual(resultado(pedidos[2]).is_error, true, resultado(pedidos[2]).content);
    const [criar] = r.json().acoes;
    assert.equal(criar.perigoso, false);
    const lc = linhas(criar);
    assert.equal(lc.Nome, 'Entradas no estoque');
    assert.ok(Object.values(lc).includes('a cada fato novo'), JSON.stringify(lc));
    assert.equal(await total(), 0, 'preparar não grava');

    const c1 = await confirmar(x.token, criar.vale);
    assert.equal(c1.json().lancado, true, c1.body);
    const c1b = await confirmar(x.token, criar.vale);
    assert.equal(c1b.statusCode, 200, c1b.body);
    assert.equal(await total(), 1, 'o segundo toque não cria outra (recibo)');
    const gravada = await prisma().automacao.findFirst({ where: { cliente_id: x.c } });
    assert.equal(gravada.empresa_id, x.e1.id, 'a empresa é a do chat');

    // Alterar: PATCH com o id e a empresa do chat; o cartão mostra o nome da automação.
    pedidos = roteiro([
      usar('preparar_lancamento', { operacao: 'automacoes.alterar', id: gravada.id, corpo: { gatilho: 'agenda', agenda_hora: 6 }, resumo: 'Passar para todo dia às 6h' }),
      final('Confira.'),
    ]);
    r = await perguntar(x.token, x.e1.id, 'muda para todo dia às 6');
    assert.notEqual(resultado(pedidos[1]).is_error, true, resultado(pedidos[1]).content);
    const [alterar] = r.json().acoes;
    assert.ok(alterar.linhas.some((l) => l.valor.includes('Entradas no estoque')), JSON.stringify(alterar.linhas));
    const c2 = await confirmar(x.token, alterar.vale);
    assert.equal(c2.json().lancado, true, c2.body);
    const depois = await prisma().automacao.findUnique({ where: { id: gravada.id } });
    assert.equal(depois.gatilho, 'agenda');
    assert.equal(depois.agenda_hora, 6);

    // A mesma automação vista da outra empresa: não existe.
    pedidos = roteiro([usar('preparar_lancamento', { operacao: 'automacoes.excluir', id: gravada.id, corpo: {}, resumo: 'x' }), final('ok')]);
    r = await perguntar(x.token, x.e2.id, 'apaga');
    assert.equal(resultado(pedidos[1]).is_error, true, resultado(pedidos[1]).content);
    assert.deepEqual(r.json().acoes, []);

    // Excluir: DELETE com corpo (empresa e recibo); perigoso.
    pedidos = roteiro([usar('preparar_lancamento', { operacao: 'automacoes.excluir', id: gravada.id, corpo: {}, resumo: 'Excluir a automação' }), final('Confira.')]);
    r = await perguntar(x.token, x.e1.id, 'apaga essa automação');
    assert.notEqual(resultado(pedidos[1]).is_error, true, resultado(pedidos[1]).content);
    const [excluir] = r.json().acoes;
    assert.equal(excluir.perigoso, true);
    const c3 = await confirmar(x.token, excluir.vale);
    assert.equal(c3.json().lancado, true, c3.body);
    assert.equal(await total(), 0);
    const c3b = await confirmar(x.token, excluir.vale);
    assert.equal(c3b.statusCode, 200, `segundo toque devolve o mesmo recibo: ${c3b.body}`);

    assert.deepEqual(await auditoria(x.c), ['automacao.criar', 'automacao.editar', 'automacao.excluir']);
  });

  test('quem não é administrador, mesmo com o chat e acesso total, não recebe o cartão', async () => {
    const x = await montarTenant(app);
    const op = await x.conta({ is_admin: true, modulos_permitidos: ['suporte-mapa', 'mak-ia'], permissoes_telas: [{ tela_id: 'mak-ia-chat', visualizar: true }] });
    const pedidos = roteiro([
      usar('preparar_lancamento', { operacao: 'automacoes.criar', corpo: { nome: 'x', gatilho: 'agenda', agenda_hora: 5, acao: 'aviso_reposicao' }, resumo: 'x' }),
      final('ok'),
    ]);
    const r = await perguntar(op.token, x.e1.id);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(resultado(pedidos[1]).is_error, true, resultado(pedidos[1]).content);
    assert.deepEqual(r.json().acoes, []);
    assert.equal(await prisma().automacao.count({ where: { cliente_id: x.c } }), 0);
  });

  test('avisos_recentes: os avisos da empresa do chat, do mais novo para o mais antigo', async () => {
    const x = await montarTenant(app);
    const aviso = (empresaId, titulo, ms) => prisma().avisoInterno.create({
      data: { cliente_id: x.c, empresa_id: empresaId, modulo: 'estoque', titulo, texto: `${titulo} — texto`, chave: `t:${randomUUID()}`, createdAt: new Date(Date.now() - ms) },
    });
    await aviso(x.e1.id, 'Antigo', 60_000);
    await aviso(x.e1.id, 'Novo', 1_000);
    await aviso(x.e2.id, 'Da outra fazenda', 500);
    const pedidos = roteiro([usar('avisos_recentes', { limite: 5 }), final('Tem dois avisos.')]);
    const r = await perguntar(x.token, x.e1.id, 'tem algum aviso?');
    assert.equal(r.statusCode, 200, r.body);
    const lido = JSON.parse(resultado(pedidos[1]).content);
    assert.deepEqual(lido.avisos.map((a) => a.titulo), ['Novo', 'Antigo']);
    assert.ok(lido.avisos.every((a) => a.modulo === 'estoque' && a.texto && a.quando));

    // A rota que o sino do chat lê: a mesma lista.
    const rota = await chamar('GET', `/avisos?empresa_id=${x.e1.id}&limite=20`, x.token);
    assert.equal(rota.statusCode, 200, rota.body);
    assert.deepEqual(rota.json().items.map((a) => a.titulo), ['Novo', 'Antigo']);
  });
});
