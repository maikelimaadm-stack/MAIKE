/**
 * MAK IA P5 (D-PROD-628) — prévia e confirmação: um efeito por operação lógica. PostgreSQL real; Anthropic e
 * OpenAI FALSAS (nenhuma chamada paga, nenhum tráfego externo).
 *
 * Prova:
 *   - livro do cartão (puro): revogado vence pendente, lançado é final, reserva vence em 90 s;
 *   - dois toques ao mesmo tempo (duas abas, dois aparelhos): UMA gravação; o outro vê "em andamento" ou "já lançado";
 *   - correção ("não, 50 kg") com cartão novo: o cartão antigo é recusado no Confirmar (validação negativa) e o novo grava;
 *   - pedido novo sem correção não revoga o cartão anterior (dois lançamentos podem esperar juntos);
 *   - Cancelar no cartão, "não confirma" e conversa nova: o vale deixa de valer em qualquer aba;
 *   - papel revogado entre preparar e confirmar: não grava e não ocupa o cartão;
 *   - rota que grava e não responde (timeout após o commit): fica incerto; o próximo Confirmar repete com o MESMO
 *     operation_id e não cria segunda entrada;
 *   - caminho OpenAI: preparar só com MAK_IA_WRITE_ENABLED (e a leitura); o vale nunca vai ao provedor; não existe
 *     ferramenta de confirmar (chamada a ela é recusada); "só consulta" tira as ferramentas de prévia.
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { definirFabricaClienteAssistente } from '../src/modules/assistente/assistenteService.js';
import { definirFabricaClienteOpenAI } from '../src/modules/assistente/provedores/openaiResponses.js';
import { configOpenAI, estadoDoProvedor } from '../src/modules/assistente/provedores/registro.js';
import { FERRAMENTAS_OPENAI_COM_PREVIA, PERMITIDAS_COM_PREVIA, conferirChamadas, rodarChamadas, EM_ORDEM_OPENAI } from '../src/modules/assistente/provedores/ferramentasOpenAI.js';
import { ACOES_CARTAO, ENTIDADE_CARTAO, RESERVA_MS, estadoDoCartao } from '../src/modules/assistente/assistenteCartoes.js';
import { confirmarLancamento, lerVale } from '../src/modules/assistente/assistenteLancamentos.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const VARS = ['MAK_IA_PROVIDER', 'MAK_IA_OPENAI_ENABLED', 'OPENAI_API_KEY', 'MAK_IA_TEXT_MODEL', 'MAK_IA_TEXT_PRICE', 'MAK_IA_OPENAI_LEITURA', 'MAK_IA_WRITE_ENABLED', 'MAK_IA_OPENAI_RACIOCINIO'];
/** @type {Record<string, string | undefined>} */
const guardadas = {};
const fetchOriginal = globalThis.fetch;
let seq = 0;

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
beforeEach(async () => {
  await limparBanco();
  for (const v of VARS) delete process.env[v];
  globalThis.fetch = /** @type {any} */ (async () => {
    throw new Error('rede bloqueada no teste');
  });
});
afterEach(() => {
  definirFabricaClienteAssistente(null);
  definirFabricaClienteOpenAI(null);
  globalThis.fetch = fetchOriginal;
});

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });

// ─── Anthropic falsa (caminho legado) ───────────────────────────────────────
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

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const ureia = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 4000), nome_produto: 'Ureia', unidade_principal_estoque: 'KG' } });
  const sal = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 4000), nome_produto: 'Sal mineral', unidade_principal_estoque: 'KG' } });
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 8000), nome: 'Galpão' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const motivos = (await chamar('GET', '/estoque/motivos-entrada', corpo.token)).json().items;
  const implantacao = motivos.find((m) => m.nome === 'Saldo de implantação').id;
  return { adm, c, e, ureia, sal, galpao, implantacao, token: corpo.token };
};
const hoje = '2027-06-15';
const entradaDe = (x, quantidade = '40', produto = x.ureia) => ({
  motivo_id: x.implantacao,
  data_entrada: hoje,
  itens: [{ produto_id: produto.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade, custo_unitario: '3.5' }],
});
const entradas = () => prisma().entradaEstoque.count();
/** Uma pergunta que prepara UM cartão de entrada (sem histórico do aparelho: vale a conversa guardada). */
const prepararCartao = async (x, pergunta, corpo, token = x.token) => {
  roteiro([usar('preparar_lancamento', { operacao: 'estoque.entrada.confirmar', corpo, resumo: 'Entrada' }), final('Preparei. Confira e toque em Confirmar.')]);
  const r = await chamar('POST', '/assistente/perguntar', token, { empresa_id: x.e.id, pergunta });
  assert.equal(r.statusCode, 200, r.body);
  const vale = r.json().acoes?.[0]?.vale;
  assert.ok(vale, r.body);
  return vale;
};
const confirmar = (x, vale, token = x.token) => chamar('POST', '/assistente/lancamentos/confirmar', token, { vale });
const livro = (opId) => prisma().auditLog.findMany({ where: { entidade: ENTIDADE_CARTAO, entidade_id: opId }, orderBy: { createdAt: 'asc' } });
const opDe = (x, vale) => lerVale(vale, { clienteId: x.c, usuarioId: x.adm.usuario.id }).corpo.operation_id;

describe('livro do cartão (puro, D-PROD-628)', () => {
  const l = (acao, dados, ms = 0) => ({ acao, dados_novos: dados, createdAt: new Date(1_000_000 + ms) });
  test('livre, executando, incerto, lançado e revogado', () => {
    assert.deepEqual(estadoDoCartao([], 1_000_000), { estado: 'livre' });
    assert.equal(estadoDoCartao([l(ACOES_CARTAO.confirmar, {})], 1_000_000 + 1000).estado, 'executando');
    assert.equal(estadoDoCartao([l(ACOES_CARTAO.confirmar, {})], 1_000_000 + RESERVA_MS + 1).estado, 'incerto', 'reserva vencida sem resultado = incerto');
    assert.equal(estadoDoCartao([l(ACOES_CARTAO.confirmar, {}), l(ACOES_CARTAO.resultado, { estado: 'incerto' }, 5)], 1_000_000 + 10).estado, 'incerto');
    assert.equal(estadoDoCartao([l(ACOES_CARTAO.confirmar, {}), l(ACOES_CARTAO.resultado, { estado: 'recusado' }, 5)], 1_000_000 + 10).estado, 'recusado');
    assert.deepEqual(estadoDoCartao([l(ACOES_CARTAO.revogar, { motivo: 'substituido' })]), { estado: 'revogado', motivo: 'substituido' });
    const lancado = estadoDoCartao([l(ACOES_CARTAO.resultado, { estado: 'lancado', registro: { id: 'r', numero: 7 } }, 5), l(ACOES_CARTAO.revogar, { motivo: 'cancelado' }, 9)]);
    assert.deepEqual(lancado, { estado: 'lancado', registro: { id: 'r', numero: 7 } }, 'lançado é final, nem revogação muda');
  });
});

describe('confirmação: um efeito por operação lógica (D-PROD-628)', () => {
  test('dois toques ao mesmo tempo (duas abas): uma entrada só', async () => {
    const x = await cenario();
    const vale = await prepararCartao(x, 'lança 40 kg de ureia no galpão', entradaDe(x));
    const antes = await entradas();
    const [a, b] = await Promise.all([confirmar(x, vale), confirmar(x, vale)]);
    const corpos = [a.json(), b.json()];
    assert.equal(corpos.filter((r) => r.lancado === true).length >= 1, true, JSON.stringify(corpos));
    for (const r of corpos) if (!r.lancado) assert.equal(r.code, 'ASSISTENTE_CARTAO_EM_ANDAMENTO', JSON.stringify(r));
    assert.equal(await entradas(), antes + 1, 'uma gravação');
    const terceiro = (await confirmar(x, vale)).json();
    assert.equal(terceiro.lancado, true);
    assert.equal(terceiro.ja_lancado, true, 'depois de lançado, devolve o que gravou sem chamar a rota');
    assert.equal(await entradas(), antes + 1);
    const acoes = (await livro(opDe(x, vale))).map((r) => r.acao);
    assert.equal(acoes.filter((a2) => a2 === ACOES_CARTAO.resultado).length, 1, acoes.join());
  });

  test('correção: o cartão antigo é recusado no Confirmar e o novo grava', async () => {
    const x = await cenario();
    const antigo = await prepararCartao(x, 'lança 40 kg de ureia no galpão', entradaDe(x));
    const novo = await prepararCartao(x, 'não, 50 kg', entradaDe(x, '50'));
    const antes = await entradas();
    const r1 = (await confirmar(x, antigo)).json();
    assert.equal(r1.lancado, false);
    assert.equal(r1.code, 'ASSISTENTE_CARTAO_REVOGADO');
    assert.match(r1.mensagem, /trocado por um mais novo/);
    assert.equal(await entradas(), antes, 'cartão antigo não grava');
    assert.equal((await confirmar(x, novo)).json().lancado, true);
    assert.equal(await entradas(), antes + 1);
    const gravada = await prisma().entradaEstoqueItem.findFirst({ orderBy: { createdAt: 'desc' } }).catch(() => null);
    if (gravada) assert.equal(String(gravada.quantidade), '50');
    // A conversa guardada mostra o antigo como trocado (sem vale) e a IA lê isso no histórico.
    const conversa = (await chamar('GET', `/assistente/conversa?empresa_id=${x.e.id}`, x.token)).json().mensagens;
    assert.ok(!JSON.stringify(conversa).includes(antigo), 'o vale antigo não volta para a tela');
  });

  test('pedido novo sem correção não revoga o cartão anterior', async () => {
    const x = await cenario();
    const ureia = await prepararCartao(x, 'lança 40 kg de ureia no galpão', entradaDe(x));
    const sal = await prepararCartao(x, 'lança 20 kg de sal também', entradaDe(x, '20', x.sal));
    const antes = await entradas();
    assert.equal((await confirmar(x, ureia)).json().lancado, true);
    assert.equal((await confirmar(x, sal)).json().lancado, true);
    assert.equal(await entradas(), antes + 2);
  });

  test('Cancelar no cartão vale para outra aba; "não confirma" e conversa nova também revogam', async () => {
    const x = await cenario();
    const antes = await entradas();
    const v1 = await prepararCartao(x, 'lança 40 kg de ureia no galpão', entradaDe(x));
    const cancelou = await chamar('POST', '/assistente/lancamentos/cancelar', x.token, { vale: v1 });
    assert.equal(cancelou.statusCode, 200, cancelou.body);
    assert.equal(cancelou.json().cancelado, true);
    const r1 = (await confirmar(x, v1)).json();
    assert.equal(r1.code, 'ASSISTENTE_CARTAO_REVOGADO');
    assert.match(r1.mensagem, /cancelado/);

    const v2 = await prepararCartao(x, 'lança 40 kg de ureia no galpão', entradaDe(x));
    roteiro([final('Tudo bem, não lancei nada.')]);
    assert.equal((await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta: 'não confirma' })).statusCode, 200);
    assert.equal((await confirmar(x, v2)).json().code, 'ASSISTENTE_CARTAO_REVOGADO');

    const v3 = await prepararCartao(x, 'lança 40 kg de ureia no galpão', entradaDe(x));
    assert.equal((await chamar('DELETE', `/assistente/conversa?empresa_id=${x.e.id}`, x.token)).statusCode, 200);
    const r3 = (await confirmar(x, v3)).json();
    assert.equal(r3.code, 'ASSISTENTE_CARTAO_REVOGADO');
    assert.match(r3.mensagem, /conversa recomeçou/);
    assert.equal(await entradas(), antes, 'nada gravado');

    // Cancelar um vale mexido, de outra pessoa ou já lançado: nada acontece, sem erro.
    assert.equal((await chamar('POST', '/assistente/lancamentos/cancelar', x.token, { vale: 'abc.def.ghijklmno' })).json().cancelado, false);
    const v4 = await prepararCartao(x, 'lança 40 kg de ureia no galpão', entradaDe(x));
    assert.equal((await confirmar(x, v4)).json().lancado, true);
    assert.equal((await chamar('POST', '/assistente/lancamentos/cancelar', x.token, { vale: v4 })).json().cancelado, false, 'lançado não se cancela');
  });

  test('papel revogado entre preparar e confirmar: não grava e não ocupa o cartão', async () => {
    const x = await cenario();
    const hash = (await prisma().usuario.findUnique({ where: { id: x.adm.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    const usuario = await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
    const telas = (entrada) => [{ tela_id: 'mak-ia-chat', visualizar: true }, { tela_id: 'sup-estoque', visualizar: true, entrada }];
    const perm = await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Op', modulos_permitidos: ['suporte-mapa', 'mak-ia'], permissoes_telas: telas(true) } });
    const { corpo: op } = await autenticarNoApp(app, { login, senha: x.adm.credenciais.senha });
    const vale = await prepararCartao(x, 'lança 40 kg de ureia no galpão', entradaDe(x), op.token);
    await prisma().permissao.update({ where: { id: perm.id }, data: { permissoes_telas: telas(false) } });
    const antes = await entradas();
    assert.equal((await confirmar(x, vale, op.token)).statusCode, 403);
    assert.equal(await entradas(), antes);
    const opId = lerVale(vale, { clienteId: x.c, usuarioId: usuario.id }).corpo.operation_id;
    assert.deepEqual(await livro(opId), [], 'recusa antes de reservar: o livro fica limpo');
  });

  test('timeout depois do commit: fica incerto e repetir usa o MESMO operation_id (uma entrada)', async () => {
    const x = await cenario();
    const vale = await prepararCartao(x, 'lança 40 kg de ureia no galpão', entradaDe(x));
    const contexto = { auth: { clienteId: x.c, usuarioId: x.adm.usuario.id, login: x.adm.credenciais.login }, requestId: 'teste-p5' };
    /** @type {string[]} */
    const recibos = [];
    const rotaReal = async (metodo, url, corpo) => {
      recibos.push(corpo.operation_id);
      const r = await app.inject({ method: metodo, url, payload: corpo, headers: { authorization: `Bearer ${x.token}` } });
      return { statusCode: r.statusCode, body: r.body };
    };
    const antes = await entradas();
    await assert.rejects(
      confirmarLancamento(contexto, vale, async (m, u, c) => {
        await rotaReal(m, u, c);
        throw new Error('prazo esgotado depois de gravar');
      }),
      /prazo esgotado/,
    );
    assert.equal(await entradas(), antes + 1, 'a rota gravou antes de cair');
    const opId = opDe(x, vale);
    assert.equal(estadoDoCartao(await livro(opId)).estado, 'incerto');
    const r = await confirmarLancamento(contexto, vale, rotaReal);
    assert.equal(r.lancado, true, JSON.stringify(r));
    assert.equal(await entradas(), antes + 1, 'a repetição não grava de novo');
    assert.equal(new Set(recibos).size, 1, 'o mesmo operation_id nas duas tentativas');
    assert.equal(recibos[0], opId);
  });
});

// ─── caminho OpenAI ─────────────────────────────────────────────────────────
const ligarOpenAI = ({ escrita = true } = {}) => {
  process.env.MAK_IA_PROVIDER = 'openai';
  process.env.MAK_IA_OPENAI_ENABLED = 'true';
  process.env.OPENAI_API_KEY = 'sk-teste-nao-e-real';
  process.env.MAK_IA_TEXT_MODEL = 'modelo-texto-teste';
  process.env.MAK_IA_TEXT_PRICE = '2,1,8';
  process.env.MAK_IA_OPENAI_LEITURA = 'true';
  if (escrita) process.env.MAK_IA_WRITE_ENABLED = 'true';
};
const uso = { input_tokens: 500, input_tokens_details: { cached_tokens: 0 }, output_tokens: 50, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 550 };
const chamada = (callId, nome, args) => ({ type: 'function_call', id: `fc_${callId}`, call_id: callId, name: nome, arguments: JSON.stringify(args), status: 'completed' });
const pedirFuncoes = (itens) => [
  ...itens.map((item) => ({ type: 'response.output_item.added', item: { ...item, arguments: '' } })),
  { type: 'response.completed', response: { model: 'modelo-texto-teste', status: 'completed', usage: uso, output: itens } },
];
const responder = (texto) => [{ type: 'response.output_text.delta', delta: texto }, { type: 'response.completed', response: { model: 'modelo-texto-teste', status: 'completed', usage: uso, output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: texto }] }] } }];
const roteiroOpenAI = (listas) => {
  const pedidos = [];
  let i = 0;
  definirFabricaClienteAssistente(() => {
    throw new Error('o caminho OpenAI tentou criar o cliente da Anthropic');
  });
  definirFabricaClienteOpenAI(() => ({
    responses: {
      create: async (params) => {
        pedidos.push(structuredClone(params));
        const r = listas[Math.min(i, listas.length - 1)];
        i += 1;
        return (async function* () {
          for (const ev of r) yield ev;
        })();
      },
    },
  }));
  return pedidos;
};
const nomesDasFerramentas = (pedido) => (pedido.tools ?? []).map((t) => t.name);

describe('caminho OpenAI: prévia atrás da chave (D-PROD-628)', () => {
  test('chave: escrita só com leitura E MAK_IA_WRITE_ENABLED; sem ferramenta de confirmar', () => {
    const base = { OPENAI_API_KEY: 'k', MAK_IA_TEXT_MODEL: 'modelo-texto-teste', MAK_IA_TEXT_PRICE: '2,1,8' };
    assert.equal(configOpenAI(base).escrita, false);
    assert.equal(configOpenAI({ ...base, MAK_IA_WRITE_ENABLED: 'true' }).escrita, false, 'sem leitura, sem prévia');
    assert.equal(configOpenAI({ ...base, MAK_IA_OPENAI_LEITURA: 'true' }).escrita, false);
    assert.equal(configOpenAI({ ...base, MAK_IA_OPENAI_LEITURA: 'true', MAK_IA_WRITE_ENABLED: 'true' }).escrita, true);
    assert.deepEqual(estadoDoProvedor({ ...base, MAK_IA_PROVIDER: 'openai', MAK_IA_OPENAI_ENABLED: 'true', MAK_IA_OPENAI_LEITURA: 'true', MAK_IA_WRITE_ENABLED: 'true' }).capacidades, ['texto', 'leitura', 'previa']);
    const nomes = FERRAMENTAS_OPENAI_COM_PREVIA.map((f) => f.name);
    assert.ok(nomes.includes('preparar_lancamento') && nomes.includes('formato_lancamento'));
    assert.ok(!nomes.some((n) => /confirm/.test(n)), 'nenhuma ferramenta de confirmar');
    const [c] = conferirChamadas([{ call_id: 'c1', name: 'confirmar_lancamento', arguments: '{"vale":"x"}', status: 'completed' }], PERMITIDAS_COM_PREVIA);
    assert.match(c.erro, /não disponível/);
  });

  test('preparar roda depois das leituras, um de cada vez, na ordem pedida', async () => {
    /** @type {string[]} */
    const ordem = [];
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
    const conferidas = [
      { call_id: 'a', name: 'preparar_lancamento', entrada: { n: 1 }, erro: null },
      { call_id: 'b', name: 'calcular', entrada: {}, erro: null },
      { call_id: 'c', name: 'preparar_lancamento', entrada: { n: 2 }, erro: null },
    ];
    await rodarChamadas(conferidas, async (nome, e) => {
      ordem.push(`${nome}:${e.n ?? ''}:inicio`);
      await esperar(nome === 'preparar_lancamento' && e.n === 1 ? 20 : 1);
      ordem.push(`${nome}:${e.n ?? ''}:fim`);
      return {};
    }, { emOrdem: EM_ORDEM_OPENAI });
    assert.deepEqual(ordem, ['calcular::inicio', 'calcular::fim', 'preparar_lancamento:1:inicio', 'preparar_lancamento:1:fim', 'preparar_lancamento:2:inicio', 'preparar_lancamento:2:fim']);
  });

  test('prepara o cartão pela OpenAI; o vale não vai ao provedor; Confirmar grava uma vez', async () => {
    ligarOpenAI();
    const x = await cenario();
    const pedidos = roteiroOpenAI([
      pedirFuncoes([chamada('c1', 'preparar_lancamento', { operacao: 'estoque.entrada.confirmar', corpo: entradaDe(x), resumo: 'Entrada de ureia' }), chamada('c2', 'confirmar_lancamento', { vale: 'qualquer' })]),
      responder('Preparei a entrada de 40 kg de ureia. Confira e toque em Confirmar.'),
    ]);
    const antes = await entradas();
    const r = await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta: 'lança 40 kg de ureia no galpão' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(await entradas(), antes, 'preparar não grava');
    const acao = r.json().acoes?.[0];
    assert.ok(acao?.vale, r.body);
    assert.ok(nomesDasFerramentas(pedidos[0]).includes('preparar_lancamento'));
    const segunda = JSON.stringify(pedidos[1].input);
    assert.ok(!segunda.includes(acao.vale), 'o vale nunca vai ao provedor');
    const saidas = Object.fromEntries(pedidos[1].input.filter((i) => i.type === 'function_call_output').map((i) => [i.call_id, JSON.parse(i.output)]));
    assert.equal(saidas.c1.preparado, true);
    assert.match(saidas.c2.erro, /não disponível/, 'a IA não tem como confirmar');
    assert.equal((await confirmar(x, acao.vale)).json().lancado, true);
    assert.equal(await entradas(), antes + 1);
  });

  test('sem MAK_IA_WRITE_ENABLED ou com "só consulta": sem ferramentas de prévia', async () => {
    const x = await cenario();
    for (const [escrita, pergunta] of [[false, 'lança 40 kg de ureia no galpão'], [true, 'só consulta o saldo de ureia, não lança nada']]) {
      for (const v of VARS) delete process.env[v];
      ligarOpenAI({ escrita });
      const pedidos = roteiroOpenAI([responder('Certo.')]);
      assert.equal((await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta })).statusCode, 200);
      const nomes = nomesDasFerramentas(pedidos[0]);
      assert.ok(nomes.includes('consultar_sistema'), 'leitura continua');
      assert.ok(!nomes.includes('preparar_lancamento') && !nomes.includes('formato_lancamento'), `${escrita} ${pergunta}`);
    }
  });
});

describe('o lançamento da IA e o cartão com o mesmo request_id (D-PROD-703)', () => {
  test('a entrada gravada pelo Confirmar fica ligada ao cartão pelo id da requisição do chat', async () => {
    const x = await cenario();
    const vale = await prepararCartao(x, 'lança 40 kg de ureia no galpão', entradaDe(x));
    const r = await app.inject({ method: 'POST', url: '/assistente/lancamentos/confirmar', headers: { authorization: `Bearer ${x.token}`, 'x-request-id': 'req-do-chat-703' }, payload: { vale } });
    assert.equal(r.json().lancado, true, r.body);
    const linhas = await prisma().auditLog.findMany({ where: { cliente_id: x.c, request_id: 'req-do-chat-703' } });
    const entidades = linhas.map((l) => l.entidade);
    assert.ok(entidades.includes('EntradaEstoque') && entidades.includes(ENTIDADE_CARTAO), entidades.join());
    const numero = await prisma().registroGlobal.findFirst({ where: { cliente_id: x.c, entidade: 'EntradaEstoque' } });
    assert.equal(numero.request_id, 'req-do-chat-703');
  });
});
