/**
 * MAK IA — criar e mudar definições pela conversa (D-PROD-750/751). PostgreSQL real, HTTP autenticado; Anthropic e OpenAI
 * FALSAS (nenhuma chamada paga, nenhum tráfego externo).
 *
 * Prova:
 *   - porta comum (puro): empresa e recibo são do servidor; pedido de outra rota, empresa ou sem recibo é recusado;
 *   - contrato (puro): construtor torto derruba a subida; alteração fora da lista, com campo a mais ou incompleta não
 *     muda nada; erro no meio não deixa metade;
 *   - desligado, fora do piloto ou em outro assunto: as ferramentas não vão para a IA;
 *   - criar, ajustar antes de confirmar, alterar e desligar uma automação: simula, mostra o cartão e só o Confirmar grava;
 *   - problema volta para a IA sem cartão; quem não é administrador não recebe cartão; outra fazenda não é achada;
 *   - construtor sem onde gravar: só a prévia, sem Confirmar;
 *   - caminho OpenAI: as mesmas ferramentas e regras; o vale nunca vai ao provedor.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { montarTenant, prisma } from './gestaoP3Cenario.mjs';
import { definirFabricaClienteAssistente, instrucoesDoPedido, tipoDoPedido } from '../src/modules/assistente/assistenteService.js';
import { definirFabricaClienteOpenAI } from '../src/modules/assistente/provedores/openaiResponses.js';
import { aplicadorDe, ligarConstrutor, linhasDoConstrutor, montarConstrutores, mudancasDoResumo, problemasDoConstrutor } from '../src/modules/assistente/construtor/contratoConstrutor.js';
import { AVISOS_DEMAIS_POR_DIA, CONSTRUTOR_AUTOMACAO, DIAS_SIMULADOS } from '../src/modules/assistente/construtor/construtorAutomacao.js';
import { CONSTRUTORES, construtorLigado, pedidoDeConstrucao } from '../src/modules/assistente/construtor/construtores.js';
import { INSTRUCAO_CONSTRUIR, NOMES_CONSTRUTOR, criarExecutorConstrutor } from '../src/modules/assistente/construtor/assistenteConstrutor.js';
import { FONTES } from '../src/centralEventos/centralEventos.js';
import { EXECUTAVEIS, buscarExecutavel, campoDoRecibo, ensaiarPedido, executarPedido, montarPedido, pedidoConfere } from '../src/plataforma/porta/executorDeOperacoes.js';

const VARS = ['MAK_IA_CONSTRUTOR_ENABLED', 'MAK_IA_CONSTRUTOR_PILOTO', 'MAK_IA_PROVIDER', 'MAK_IA_OPENAI_ENABLED', 'OPENAI_API_KEY', 'MAK_IA_TEXT_MODEL', 'MAK_IA_TEXT_PRICE', 'MAK_IA_OPENAI_LEITURA', 'MAK_IA_WRITE_ENABLED'];
/** @type {Record<string, string | undefined>} */
const guardadas = {};
const fetchOriginal = globalThis.fetch;
/** @type {import('fastify').FastifyInstance} */
let app;

before(async () => {
  for (const v of VARS) guardadas[v] = process.env[v];
  app = await criarApp();
  await app.ready();
});
after(async () => {
  for (const v of VARS) (guardadas[v] === undefined ? delete process.env[v] : (process.env[v] = guardadas[v]));
  globalThis.fetch = fetchOriginal;
  definirFabricaClienteAssistente(null);
  definirFabricaClienteOpenAI(null);
  await app.close();
  await encerrar();
});
beforeEach(() => {
  for (const v of VARS) delete process.env[v];
  globalThis.fetch = /** @type {any} */ (async () => {
    throw new Error('rede bloqueada no teste');
  });
});

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
const perguntar = (x, pergunta = 'me avise quando entrar coisa no estoque', extra = {}) => chamar('POST', '/assistente/perguntar', extra.token ?? x.token, { empresa_id: extra.empresaId ?? x.e1.id, pergunta });
const confirmar = (x, vale) => chamar('POST', '/assistente/lancamentos/confirmar', x.token, { vale });
const ligar = (...ids) => {
  process.env.MAK_IA_CONSTRUTOR_ENABLED = 'true';
  process.env.MAK_IA_CONSTRUTOR_PILOTO = ids.join(',');
};

// ─── provedores falsos ──────────────────────────────────────────────────────
const roteiro = (...respostas) => {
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
const usar = (nome, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${randomUUID().slice(0, 8)}`, name: nome, input }] });
const propor = (alteracoes, extra = {}) => usar('propor_construcao', { tipo: 'automacao', alteracoes, resumo: 'Avisar das entradas', ...extra });
const final = (texto = 'Confira e toque em Confirmar.') => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: texto }] });
const nomes = (pedido) => (pedido.tools ?? []).map((t) => t.name);
/** O resultado da última ferramenta que a IA recebeu. */
const voltou = (pedido) => {
  const r = pedido.messages.at(-1).content[0];
  return { erro: r.is_error === true, texto: r.content, dados: r.is_error ? null : JSON.parse(r.content) };
};
const linhas = (acao) => Object.fromEntries(acao.linhas.map((l) => [l.rotulo, l.valor]));
const automacoes = (x) => prisma().automacao.findMany({ where: { cliente_id: x.c }, orderBy: { createdAt: 'asc' } });
const ENTRADAS = [{ op: 'definir_nome', nome: 'Entradas no estoque' }, { op: 'quando_acontecer', eventos: ['estoque.entrada_confirmada'] }];

const FATO = /** @type {any} */ (FONTES.find((f) => f.tipo === 'estoque.entrada_confirmada'));
/** Uma entrada real no estoque e mais registros dela na trilha, já fora do atraso de segurança. */
const fatos = async (x, quantos, minutosEntre = 10) => {
  const motivos = (await chamar('GET', '/estoque/motivos-entrada', x.token)).json().items;
  const r = await chamar('POST', '/estoque/entradas', x.token, {
    empresa_id: x.e1.id, operation_id: `op-${randomUUID()}`, motivo_id: motivos.find((m) => m.nome === 'Saldo de implantação').id, data_entrada: new Date().toISOString().slice(0, 10),
    itens: [{ produto_id: x.e1.sal.id, local_estoque_id: x.local.id, unidade: 'KG', quantidade: '10', custo_unitario: '3' }],
  });
  assert.equal(r.statusCode, 201, r.body);
  const quando = (i) => new Date(Date.now() - (i * minutosEntre + 5) * 60_000);
  const { id, entidade_id } = await prisma().auditLog.findFirst({ where: { cliente_id: x.c, entidade: FATO.entidade, acao: FATO.acao } });
  await prisma().auditLog.update({ where: { id }, data: { createdAt: quando(0) } });
  await prisma().auditLog.createMany({
    data: Array.from({ length: quantos - 1 }, (_, i) => ({ cliente_id: x.c, usuario_id: x.admId, entidade: FATO.entidade, entidade_id, acao: FATO.acao, request_id: `r-${i}`, createdAt: quando(i + 1) })),
  });
};

describe('porta comum: executar uma operação do sistema (D-PROD-750, puro)', () => {
  const criar = /** @type {any} */ (buscarExecutavel('automacoes.criar'));
  const alterar = /** @type {any} */ (buscarExecutavel('automacoes.alterar'));

  test('a empresa e o recibo são do servidor; o que vier no corpo é trocado', () => {
    const a = montarPedido(criar, { corpo: { nome: 'A', empresa_id: 'outra', operation_id: 'repetido' }, empresaId: 'e1' });
    assert.deepEqual([a.url, a.pedido.empresa_id, a.pedido.nome], ['/automacoes', 'e1', 'A']);
    assert.match(a.pedido.operation_id, /^mak-ia-/);
    assert.notEqual(a.pedido.operation_id, montarPedido(criar, { corpo: {}, empresaId: 'e1' }).pedido.operation_id);
    assert.match(montarPedido(criar, { corpo: {}, empresaId: 'e1', origem: 'automacao' }).pedido.operation_id, /^automacao-/);
    assert.equal(montarPedido(alterar, { id: 'abc-1', corpo: {}, empresaId: 'e1' }).url, '/automacoes/abc-1');
    for (const id of [undefined, '', '../x', 'a/b', 'a?b=1']) assert.throws(() => montarPedido(alterar, { id, corpo: {}, empresaId: 'e1' }), /precisa do id/);
    assert.equal(buscarExecutavel('automacoes.consultar'), null, 'leitura não se executa por aqui');
    assert.equal(buscarExecutavel('nao.existe'), null);
  });

  test('todo pedido montado confere; rota, empresa, recibo ou campo fixo trocado, não', () => {
    for (const op of EXECUTAVEIS) {
      const { url, pedido } = montarPedido(op, { id: 'reg_1', corpo: {}, empresaId: 'e1' });
      assert.equal(pedidoConfere(op, { url, corpo: pedido, empresaId: 'e1' }), true, op.id);
      assert.equal(pedidoConfere(op, { url: `${url}/x`, corpo: pedido, empresaId: 'e1' }), false, op.id);
      assert.equal(pedidoConfere(op, { url, corpo: { ...pedido, empresa_id: 'e2' }, empresaId: 'e1' }), false, op.id);
      const semRecibo = Object.fromEntries(Object.entries(pedido).filter(([c]) => c !== campoDoRecibo(op)));
      assert.equal(pedidoConfere(op, { url, corpo: semRecibo, empresaId: 'e1' }), false, op.id);
      for (const campo of Object.keys(op.corpo_fixo ?? {})) assert.equal(pedidoConfere(op, { url, corpo: { ...pedido, [campo]: 'trocado' }, empresaId: 'e1' }), false, `${op.id} ${campo}`);
    }
  });

  test('o ensaio para no primeiro passo que falha e diz qual; se o próprio ensaio cair, confere pela rota', async () => {
    const passo = (titulo) => ({ metodo: 'POST', url: '/automacoes', opId: 'automacoes.criar', pedido: {}, titulo, ajustar: async () => ({ titulo }) });
    const nunca = async () => assert.fail('não devia chamar a rota');
    await assert.rejects(ensaiarPedido([passo('um'), passo('dois')], { escreverRota: nunca, ensaiarRotas: async () => [{ recusa: 'sem saldo' }] }), /o passo 1 \(um\) não passa mais.*sem saldo/);
    await assert.rejects(ensaiarPedido([passo('um')], { escreverRota: nunca, ensaiarRotas: async () => [{ statusCode: 422, body: '{"message":"data futura"}' }] }), /não passou na conferência: data futura/);
    assert.deepEqual(await ensaiarPedido([passo('um')], { escreverRota: nunca, ensaiarRotas: async () => [{ statusCode: 201, body: '{}', corpo: { ok: 1 } }] }), { ok: 1 });
    const vistas = [];
    const leve = async (metodo, url, corpo, opcoes) => (vistas.push([metodo, url, opcoes]), { statusCode: 200, body: '{}' });
    assert.deepEqual(await ensaiarPedido([passo('um')], { escreverRota: leve, ensaiarRotas: async () => { throw new Error('banco'); } }), { titulo: 'um' });
    assert.deepEqual(vistas, [['POST', '/automacoes', { ensaio: true }]]);
  });

  test('executar devolve o motivo da recusa, ou o registro e o recibo', async () => {
    const { url, pedido } = montarPedido(criar, { corpo: { nome: 'A' }, empresaId: 'e1' });
    const ok = await executarPedido(criar, { url, corpo: pedido }, async () => ({ statusCode: 201, body: '{"id":"a1"}' }));
    assert.deepEqual([ok.lancado, ok.operation_id, ok.registro?.id], [true, pedido.operation_id, 'a1']);
    const comOutroJunto = await executarPedido(criar, { url, corpo: pedido }, async () => ({ statusCode: 201, body: '{"id":"ab-9","numero":"90","movimentacao":{"id":"mov-1","numero":"4512"}}' }));
    assert.deepEqual(comOutroJunto.registro, { id: 'ab-9', numero: '90' }, 'o abastecimento, e não o movimento do estoque que veio junto');
    const nao = await executarPedido(criar, { url, corpo: pedido, complemento: ' (passo 2)' }, async () => ({ statusCode: 409, body: '{"message":"já existe","code":"X"}' }));
    assert.deepEqual([nao.lancado, nao.mensagem, nao.code], [false, 'já existe (passo 2)', 'X']);
  });
});

describe('contrato do construtor (D-PROD-751, puro)', () => {
  test('os construtores registrados são válidos; um torto derruba a subida', () => {
    for (const c of CONSTRUTORES.values()) assert.deepEqual(problemasDoConstrutor(c), []);
    const com = (extra) => problemasDoConstrutor({ ...CONSTRUTOR_AUTOMACAO, ...extra }).join(' | ');
    assert.match(com({ operacoes: { criar: 'automacoes.consultar', alterar: 'automacoes.alterar' } }), /não está no catálogo/);
    assert.match(com({ operacoes: { criar: 'automacoes.criar', alterar: 'automacoes.criar' } }), /alterar pede :id/);
    assert.match(com({ operacoes: undefined }), /declare operacoes/);
    assert.match(com({ conferir: undefined }), /falta conferir/);
    assert.match(com({ consulta: null }), /falta a consulta/);
    assert.match(com({ alteracoes: [CONSTRUTOR_AUTOMACAO.alteracoes[0], CONSTRUTOR_AUTOMACAO.alteracoes[0]] }), /alteração repetida/);
    assert.throws(() => montarConstrutores([CONSTRUTOR_AUTOMACAO, CONSTRUTOR_AUTOMACAO]), /construtor repetido/);
  });

  test('aplicar é tudo ou nada, e só com a lista fechada', () => {
    const vazia = CONSTRUTOR_AUTOMACAO.vazia();
    const boa = CONSTRUTOR_AUTOMACAO.aplicar(vazia, [...ENTRADAS, { op: 'incluir_eventos', eventos: ['estoque.saida_confirmada', 'estoque.entrada_confirmada'] }, { op: 'retirar_eventos', eventos: ['estoque.entrada_confirmada'] }]);
    assert.equal(boa.ok, true);
    assert.deepEqual([boa.definicao.gatilho, boa.definicao.eventos], ['evento', ['estoque.saida_confirmada']]);
    assert.deepEqual(vazia, CONSTRUTOR_AUTOMACAO.vazia(), 'a original não muda');
    const agenda = CONSTRUTOR_AUTOMACAO.aplicar(boa.definicao, [{ op: 'todo_dia', hora: 6 }, { op: 'desligar' }]).definicao;
    assert.deepEqual([agenda.gatilho, agenda.agenda_hora, agenda.ativo], ['agenda', 6, false]);
    for (const ruim of [{ op: 'rodar_codigo', codigo: 'x' }, { op: 'definir_nome' }, { op: 'definir_nome', nome: 'A', sql: 'drop' }, { op: 'todo_dia', hora: 24 }, { op: 'quando_acontecer', eventos: ['inventado'] }, null, 'texto', []]) {
      const r = CONSTRUTOR_AUTOMACAO.aplicar(vazia, [ENTRADAS[0], ruim]);
      assert.equal(r.ok, false, JSON.stringify(ruim));
      assert.equal(r.problemas[0].caminho, 'alteracoes[1]');
    }
    const quebra = aplicadorDe([{ op: 'xx', descricao: 'x', campos: { type: 'object', properties: {} }, fazer: () => { throw new TypeError('defeito'); } }]);
    assert.throws(() => quebra({}, [{ op: 'xx' }]), /defeito/, 'defeito do código não vira problema da pessoa');
  });

  test('o cartão de alteração mostra só o que muda', () => {
    const l = (rotulo, valor) => ({ rotulo, valor });
    assert.deepEqual(mudancasDoResumo([l('Nome', 'A'), l('Hora', '6'), l('Fato', 'x')], [l('Nome', 'A'), l('Hora', '7'), l('Novo', 'y')]), [l('Hora', '6 → 7'), l('Novo', 'y'), l('Fato', 'x → sai')]);
    assert.deepEqual(mudancasDoResumo([l('Nome', 'A')], [l('Nome', 'A')]), []);
  });

  test('muita linha: o cartão mostra todas; nome e valor compridos continuam na linha de baixo (D-PROD-762)', () => {
    const l = Array.from({ length: 60 }, (_, i) => ({ rotulo: `r${i}`, valor: 'x' }));
    assert.deepEqual(linhasDoConstrutor(l), l);
    const nome = 'Nome de campo que passa do que cabe na coluna da esquerda';
    const partidas = linhasDoConstrutor([{ rotulo: nome, valor: 'opção '.repeat(60).trim() }]);
    assert.ok(partidas.length > 1 && partidas[0].rotulo.length <= 40 && partidas[0].valor.startsWith(`${nome}: `));
  });

  test('a peça pura de uma frente recebe só o contexto dela, nunca a sessão', async () => {
    const vistos = [];
    const peca = { tipo: 'relatorio', nome: 'Relatório', alteracoes: [{ op: 'por_coluna', descricao: 'x', exemplo: { coluna: 'a' } }], vazia: () => ({}), aplicar: () => ({ ok: true, definicao: {} }), resumir: () => [], conferir: (_d, c) => (vistos.push(c), { problemas: [] }), vocabulario: (c) => (vistos.push(c), {}), simular: (_d, c) => (vistos.push(c), []) };
    const c = ligarConstrutor(peca, { descricao: 'Lê dados.', operacoes: null, contexto: ({ empresaId }) => ({ fazenda: empresaId }) });
    assert.deepEqual(problemasDoConstrutor(c), []);
    const ctx = { contexto: { auth: 'sessão' }, empresaId: 'e1', autorizacao: {} };
    await c.conferir({}, ctx); await c.vocabulario(ctx); await c.simular?.({}, ctx);
    assert.deepEqual(vistos, [{ fazenda: 'e1' }, { fazenda: 'e1' }, { fazenda: 'e1' }]);
  });

  test('desligado por padrão; ligado só para quem está no piloto; o assunto decide', () => {
    assert.equal(construtorLigado('u1', {}), false);
    assert.equal(construtorLigado('u1', { MAK_IA_CONSTRUTOR_ENABLED: 'true' }), false, 'piloto vazio = ninguém');
    assert.equal(construtorLigado('u1', { MAK_IA_CONSTRUTOR_PILOTO: 'u1' }), false);
    assert.equal(construtorLigado('u1', { MAK_IA_CONSTRUTOR_ENABLED: 'true', MAK_IA_CONSTRUTOR_PILOTO: 'u2, u1' }), true);
    assert.equal(construtorLigado(undefined, { MAK_IA_CONSTRUTOR_ENABLED: 'true', MAK_IA_CONSTRUTOR_PILOTO: 'u1' }), false);
    for (const pergunta of ['me avise quando entrar ureia', 'avisa se faltar sal', 'cria uma automação', 'quero um relatório das vendas', 'toda segunda me manda o resumo', 'faz um módulo de visitas', 'cria um cadastro de visitantes']) assert.equal(pedidoDeConstrucao({ pergunta }), true, pergunta);
    for (const pergunta of ['quanto tem de ureia?', 'lança 40 kg de sal', 'qual pasto está vazio', 'bom dia']) assert.equal(pedidoDeConstrucao({ pergunta }), false, pergunta);
    assert.equal(pedidoDeConstrucao({ pergunta: 'às 7', historico: [{ texto: 'me avise quando entrar ureia' }] }), true, 'a resposta curta segue o assunto');
  });
});

describe('criar automação pela conversa (D-PROD-751)', () => {
  /** @type {any} */
  let x;
  beforeEach(async () => {
    await limparBanco();
    x = await montarTenant(app);
  });

  test('quem decide construir é o servidor: mandar no corpo não abre as ferramentas', async () => {
    const pergunta = 'me avise quando entrar coisa no estoque';
    assert.equal(tipoDoPedido({ pergunta, construir: true }), 'lancamento');
    assert.equal(instrucoesDoPedido({ pergunta, construir: true }).at(-1), INSTRUCAO_CONSTRUIR);
    assert.ok(!instrucoesDoPedido({ pergunta }).includes(INSTRUCAO_CONSTRUIR));
    const pedidos = roteiro(final('Certo.'));
    await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e1.id, pergunta, construir: true });
    assert.ok(pedidos.every((p) => !nomes(p).some((n) => NOMES_CONSTRUTOR.includes(n))));
  });

  test('desligado, fora do piloto ou em outro assunto: nada muda para a IA', async () => {
    const pergunta = async (texto) => {
      const pedidos = roteiro(final('Certo.'));
      assert.equal((await perguntar(x, texto)).statusCode, 200);
      return pedidos[0];
    };
    ligar(x.admId);
    const outroAssunto = await pergunta('quanto tem de sal?');
    delete process.env.MAK_IA_CONSTRUTOR_ENABLED;
    const desligado = await pergunta('me avise quando entrar coisa no estoque');
    ligar('outra-pessoa');
    const fora = await pergunta('me avise quando entrar coisa no estoque');
    ligar(x.admId);
    for (const p of [desligado, fora, outroAssunto]) assert.ok(!nomes(p).some((n) => NOMES_CONSTRUTOR.includes(n)));
    assert.deepEqual(fora.tools, desligado.tools);
    const dentro = await pergunta('me avise quando entrar coisa no estoque');
    assert.deepEqual(nomes(dentro).filter((n) => NOMES_CONSTRUTOR.includes(n)), ['vocabulario_construcao', 'propor_construcao'], 'sem o Studio, as ferramentas dos controles criados não vão');
    assert.ok(JSON.stringify(dentro).includes('Instrução de criação'));
    assert.ok(!nomes(dentro).some((n) => /confirm|public/.test(n)), 'nenhuma ferramenta grava');
  });

  test('criar: vocabulário, simulação do que passou, cartão; só o Confirmar grava', async () => {
    ligar(x.admId);
    await fatos(x, 3);
    const pedidos = roteiro(usar('vocabulario_construcao', { tipo: 'automacao' }), propor(ENTRADAS), final());
    const r = await perguntar(x);
    assert.equal(r.statusCode, 200, r.body);
    const vocabulario = voltou(pedidos[1]).dados;
    assert.ok(vocabulario.eventos.some((e) => e.tipo === 'estoque.entrada_confirmada') && vocabulario.alteracoes.some((a) => a.op === 'todo_dia'));
    const proposta = voltou(pedidos[2]);
    assert.equal(proposta.dados?.proposto, true, proposta.texto);
    const [acao] = r.json().acoes;
    assert.ok(acao.vale && !JSON.stringify(pedidos).includes(acao.vale), 'o vale vai só para a pessoa');
    const l = linhas(acao);
    assert.equal(l.Nome, 'Entradas no estoque');
    assert.equal(l['Quando roda'], 'a cada fato novo');
    assert.match(l[`Últimos ${DIAS_SIMULADOS} dias`], /^3 fatos, cerca de [23] avisos$/);
    assert.ok(!JSON.stringify(acao.linhas).includes('estoque.entrada_confirmada'), 'sem nome técnico no cartão');
    assert.equal((await automacoes(x)).length, 0, 'propor não grava');

    assert.equal((await confirmar(x, acao.vale)).json().lancado, true);
    assert.equal((await confirmar(x, acao.vale)).statusCode, 200);
    const [gravada, ...resto] = await automacoes(x);
    assert.equal(resto.length, 0, 'o segundo toque não cria outra');
    assert.deepEqual([gravada.empresa_id, gravada.nome, gravada.gatilho, gravada.eventos, gravada.ativo, gravada.criado_por], [x.e1.id, 'Entradas no estoque', 'evento', ['estoque.entrada_confirmada'], true, x.admId]);
  });

  test('avisaria demais: a IA recebe a sugestão de resumo diário', async () => {
    ligar(x.admId);
    await fatos(x, AVISOS_DEMAIS_POR_DIA * DIAS_SIMULADOS + 5, 10);
    let pedidos = roteiro(propor(ENTRADAS), final());
    await perguntar(x);
    assert.match(voltou(pedidos[1]).dados.avisos[0], /resumo diário/);
    pedidos = roteiro(propor([...ENTRADAS, { op: 'todo_dia', hora: 18 }]), final());
    await perguntar(x);
    assert.equal(voltou(pedidos[1]).dados.avisos, undefined);
  });

  test('ajustar antes de confirmar: continua a proposta, e a antiga deixa de valer', async () => {
    ligar(x.admId);
    roteiro(propor(ENTRADAS), final());
    const [antiga] = (await perguntar(x)).json().acoes;
    const pedidos = roteiro(propor([{ op: 'todo_dia', hora: 7 }], { continuar: true }), final());
    const r = await perguntar(x, 'melhor só um resumo, todo dia às 7');
    assert.equal(voltou(pedidos[1]).dados?.proposto, true, voltou(pedidos[1]).texto);
    const [nova] = r.json().acoes;
    assert.equal(linhas(nova).Nome, 'Entradas no estoque', 'o que já estava decidido continua');
    assert.match(linhas(nova)['Quando roda'], /todo dia às 07h/);
    assert.notEqual((await confirmar(x, antiga.vale)).json().lancado, true, 'o cartão antigo não grava');
    assert.equal((await confirmar(x, nova.vale)).json().lancado, true);
    assert.deepEqual((await automacoes(x)).map((a) => [a.gatilho, a.agenda_hora]), [['agenda', 7]]);

    // Confirmada, não há mais proposta esperando.
    const depois = roteiro(propor([{ op: 'todo_dia', hora: 8 }], { continuar: true }), final());
    await perguntar(x, 'muda a automação para as 8');
    assert.match(voltou(depois[1]).texto, /não há proposta de automação esperando/);
  });

  test('alterar e desligar uma gravada: o cartão mostra antes e depois; sem mudança, sem cartão', async () => {
    ligar(x.admId);
    roteiro(propor(ENTRADAS), final());
    await confirmar(x, (await perguntar(x)).json().acoes[0].vale);
    const [{ id }] = await automacoes(x);

    let pedidos = roteiro(propor([{ op: 'desligar' }], { id }), final());
    const r = await perguntar(x, 'desliga essa automação');
    const [acao] = r.json().acoes;
    assert.equal(linhas(acao).Ligada, 'sim → não', JSON.stringify(acao.linhas));
    assert.equal(linhas(acao).Nome, undefined, 'só o que muda');
    assert.equal((await confirmar(x, acao.vale)).json().lancado, true);
    assert.deepEqual((await automacoes(x)).map((a) => [a.id, a.ativo, a.nome]), [[id, false, 'Entradas no estoque']]);

    pedidos = roteiro(propor([{ op: 'desligar' }], { id }), final());
    assert.deepEqual((await perguntar(x, 'desliga essa automação')).json().acoes ?? [], []);
    assert.match(voltou(pedidos[1]).texto, /nada muda/);

    // De outra fazenda da mesma conta, o id não é achado.
    pedidos = roteiro(propor([{ op: 'ligar' }], { id }), final());
    await perguntar(x, 'liga essa automação', { empresaId: x.e2.id });
    assert.match(voltou(pedidos[1]).texto, /não achei automação/);
  });

  test('definição com problema volta para a IA corrigir, sem cartão', async () => {
    ligar(x.admId);
    const casos = [
      [[{ op: 'definir_nome', nome: 'Sem gatilho' }], /gatilho/i],
      [[{ op: 'definir_nome', nome: 'Resumo' }, { op: 'todo_dia', hora: 7 }], /ao menos um tipo de fato/],
      [[...ENTRADAS, { op: 'mandar_mensagem', para: '55' }], /use uma de/],
    ];
    for (const [alteracoes, motivo] of casos) {
      const pedidos = roteiro(propor(alteracoes), final('Falta um dado.'));
      const r = await perguntar(x);
      const v = voltou(pedidos[1]);
      assert.equal(v.dados?.proposto, false, v.texto);
      assert.match(JSON.stringify(v.dados.problemas), motivo);
      assert.deepEqual(r.json().acoes ?? [], []);
    }
    for (const [entrada, motivo] of [[{ id: 'a', continuar: true }, /nunca os dois/], [{ alteracoes: [] }, /ao menos uma/], [{ tipo: 'foguete' }, /tipo/]]) {
      const pedidos = roteiro(propor(ENTRADAS, entrada), final('Certo.'));
      await perguntar(x);
      assert.match(voltou(pedidos[1]).texto, motivo);
    }
    assert.equal((await automacoes(x)).length, 0);
  });

  test('quem não é administrador não recebe cartão, mesmo no piloto', async () => {
    const op = await x.conta({ is_admin: true });
    ligar(op.id);
    const pedidos = roteiro(propor(ENTRADAS), final('Só o administrador pode.'));
    const r = await perguntar(x, undefined, { token: op.token });
    assert.equal(r.statusCode, 200, r.body);
    assert.ok(nomes(pedidos[0]).includes('propor_construcao'));
    assert.match(voltou(pedidos[1]).texto, /não tem permissão para criar/);
    assert.deepEqual(r.json().acoes ?? [], []);
  });

  test('frente que ainda não grava: a conversa desenha e mostra a prévia, sem Confirmar', async () => {
    const desenho = { ...CONSTRUTOR_AUTOMACAO, tipo: 'modulo', nome: 'Módulo', operacoes: null, consulta: null, simular: async () => { throw new Error('fora do ar'); } };
    const auth = { clienteId: x.c, usuarioId: x.admId, tenantUser: true, papelTenant: 'administrador', login: x.admLogin };
    const lancamentos = { preparar: async () => assert.fail('não há o que gravar') };
    const executor = criarExecutorConstrutor({ auth }, x.e1.id, { lancamentos, construtores: montarConstrutores([desenho]) });
    assert.match((await executor.executar('vocabulario_construcao', { tipo: 'modulo' })).observacao, /gravar ainda não está ligado/);
    const r = await executor.executar('propor_construcao', { tipo: 'modulo', alteracoes: ENTRADAS, resumo: 'x' });
    assert.deepEqual([r.proposto, r.so_desenho, r.acao], [true, true, undefined]);
    assert.ok(r.previa.length && r.simulacao.some((l) => l.valor === 'não deu para simular agora'), 'simulação fora do ar não derruba a prévia');
    const incompleto = { ...desenho, conferir: () => ({ problemas: [{ codigo: 'x', mensagem: 'falta o título', impede: 'publicacao' }] }), simular: () => [{ rotulo: 'Exemplo', valor: 'ok' }] };
    const r2 = await criarExecutorConstrutor({ auth }, x.e1.id, { lancamentos, construtores: montarConstrutores([incompleto]) }).executar('propor_construcao', { tipo: 'modulo', alteracoes: ENTRADAS, resumo: 'x' });
    assert.deepEqual([r2.proposto, r2.falta_para_publicar[0].mensagem, r2.simulacao[0].valor], [true, 'falta o título', 'ok'], 'o que só impede publicar não barra o desenho');
    await assert.rejects(executor.executar('propor_construcao', { tipo: 'modulo', id: 'a1', alteracoes: ENTRADAS, resumo: 'x' }), /não dá para mudar/);
  });

  test('caminho OpenAI: as mesmas ferramentas, só com a escrita ligada; o vale não vai ao provedor', async () => {
    ligar(x.admId);
    Object.assign(process.env, { MAK_IA_PROVIDER: 'openai', MAK_IA_OPENAI_ENABLED: 'true', OPENAI_API_KEY: 'sk-teste-nao-e-real', MAK_IA_TEXT_MODEL: 'modelo-texto-teste', MAK_IA_TEXT_PRICE: '2,1,8', MAK_IA_OPENAI_LEITURA: 'true' });
    const uso = { input_tokens: 500, input_tokens_details: { cached_tokens: 0 }, output_tokens: 50, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 550 };
    const fim = (output) => ({ type: 'response.completed', response: { model: 'modelo-texto-teste', status: 'completed', usage: uso, output } });
    const texto = (t) => [{ type: 'response.output_text.delta', delta: t }, fim([{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: t }] }])];
    const chamada = { type: 'function_call', id: 'fc_1', call_id: 'c1', name: 'propor_construcao', arguments: JSON.stringify({ tipo: 'automacao', alteracoes: ENTRADAS, resumo: 'Avisar das entradas' }), status: 'completed' };
    const roteiroOpenAI = (...listas) => {
      const pedidos = [];
      definirFabricaClienteAssistente(() => { throw new Error('não era para usar este provedor'); });
      definirFabricaClienteOpenAI(() => ({ responses: { create: async (params) => {
        pedidos.push(structuredClone(params));
        const eventos = listas[Math.min(pedidos.length, listas.length) - 1];
        return (async function* () { yield* eventos; })();
      } } }));
      return pedidos;
    };
    let pedidos = roteiroOpenAI(texto('Certo.'));
    await perguntar(x);
    assert.ok(!nomes(pedidos[0]).includes('propor_construcao'), 'sem a escrita ligada, só leitura');

    process.env.MAK_IA_WRITE_ENABLED = 'true';
    pedidos = roteiroOpenAI(texto('Certo.'));
    await perguntar(x, 'só consulta: me avise quando entrar coisa no estoque');
    assert.ok(!nomes(pedidos[0]).includes('propor_construcao'), 'a pessoa pediu só consulta');

    pedidos = roteiroOpenAI([{ type: 'response.output_item.added', item: { ...chamada, arguments: '' } }, fim([chamada])], texto('Confira e toque em Confirmar.'));
    const r = await perguntar(x);
    assert.equal(r.statusCode, 200, r.body);
    assert.ok(nomes(pedidos[0]).includes('propor_construcao'));
    const acao = r.json().acoes?.[0];
    assert.ok(acao?.vale, JSON.stringify(pedidos[1]?.input ?? r.body).slice(-600));
    assert.ok(!JSON.stringify(pedidos[1].input).includes(acao.vale));
    assert.equal((await automacoes(x)).length, 0);
    assert.equal((await confirmar(x, acao.vale)).json().lancado, true);
    assert.equal((await automacoes(x)).length, 1);
  });
});
