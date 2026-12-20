/**
 * MAK IA P1 (D-PROD-624) — caminho de texto pela OpenAI, com PostgreSQL real e OpenAI FALSA.
 *
 * Prova, sem nenhuma chamada paga e sem tráfego externo (o `fetch` global é trocado e contado):
 *   - sem MAK_IA_PROVIDER o legado segue igual; `openai` só liga com MAK_IA_OPENAI_ENABLED=true; valor estranho desliga;
 *   - o caminho novo não precisa da chave da Anthropic e nunca cria o cliente dela;
 *   - falta de chave, modelo ou preço → ASSISTENTE_NAO_CONFIGURADO antes de qualquer rede;
 *   - pedido: store false, sem ferramentas, teto de saída, sem dados da fazenda (só a data);
 *   - custo pela fórmula com cache (exemplo 600/400/100 → US$ 0,0024), métrica impossível marca pendência;
 *   - recusa, resposta incompleta, função pedida pela IA (bloqueada), fluxo sem evento final e cancelamento;
 *   - SSE: UM só evento final, texto UTF-8 inteiro mesmo com acento partido entre pedaços;
 *   - chave falsa no cliente real: vai só ao host fixo (OPENAI_BASE_URL ignorada) e 401 vira erro controlado.
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { definirFabricaClienteAssistente, perguntar, INSTRUCOES_PREVIA_OPENAI, INSTRUCOES_LEITURA_OPENAI } from '../src/modules/assistente/assistenteService.js';
import { definirFabricaClienteOpenAI, HOST_OPENAI, MAX_SAIDA_TEXTO } from '../src/modules/assistente/provedores/openaiResponses.js';
import { configOpenAI, lerPreco, provedorEmUso } from '../src/modules/assistente/provedores/registro.js';
import { somarUsoOpenAI, usoVazio, ACAO_USO } from '../src/modules/assistente/assistenteCusto.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const VARS = ['MAK_IA_PROVIDER', 'MAK_IA_OPENAI_ENABLED', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'MAK_IA_TEXT_MODEL', 'MAK_IA_TEXT_PRICE', 'ANTHROPIC_API_KEY'];
/** @type {Record<string, string | undefined>} */
const guardadas = {};
const fetchOriginal = globalThis.fetch;
/** @type {Array<string>} */
let rede = [];

before(async () => {
  for (const v of VARS) guardadas[v] = process.env[v];
  app = await criarApp();
  await app.ready();
});
after(async () => {
  for (const v of VARS) (guardadas[v] === undefined ? delete process.env[v] : (process.env[v] = guardadas[v]));
  globalThis.fetch = fetchOriginal;
  definirFabricaClienteOpenAI(null);
  definirFabricaClienteAssistente(null);
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
  for (const v of VARS) delete process.env[v];
  rede = [];
  // Nenhum teste aqui sai para a internet: qualquer fetch é contado e recusado.
  globalThis.fetch = /** @type {any} */ (async (url) => {
    rede.push(String(url));
    throw new Error('rede bloqueada no teste');
  });
  // O cliente da Anthropic não pode ser criado no caminho novo.
  definirFabricaClienteAssistente(() => {
    throw new Error('o caminho OpenAI tentou criar o cliente da Anthropic');
  });
});
afterEach(() => {
  definirFabricaClienteOpenAI(null);
  definirFabricaClienteAssistente(null);
  globalThis.fetch = fetchOriginal;
});

const ligarOpenAI = () => {
  process.env.MAK_IA_PROVIDER = 'openai';
  process.env.MAK_IA_OPENAI_ENABLED = 'true';
  process.env.OPENAI_API_KEY = 'sk-teste-nao-e-real';
  process.env.MAK_IA_TEXT_MODEL = 'modelo-texto-teste';
  process.env.MAK_IA_TEXT_PRICE = '2,1,8';
};

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

const tenant = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', nome: `Fazenda Segredo ${c}`, fuso_horario: 'America/Sao_Paulo' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  return { token: corpo.token, clienteId: c, empresa: e, auth: { clienteId: c, usuarioId: adm.usuario?.id ?? adm.usuarioId } };
};

const usoPadrao = { input_tokens: 1000, input_tokens_details: { cached_tokens: 400 }, output_tokens: 100, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 1100 };
const concluido = (usage = usoPadrao) => ({ type: 'response.completed', response: { model: 'modelo-texto-teste', status: 'completed', usage } });
const delta = (t) => ({ type: 'response.output_text.delta', delta: t });

/** Cliente falso: cada chamada devolve a próxima lista de eventos (ou um erro) e guarda o pedido. */
const roteiro = (listas) => {
  const pedidos = [];
  let i = 0;
  definirFabricaClienteOpenAI(() => ({
    responses: {
      create: async (params, opcoes) => {
        pedidos.push({ params: structuredClone(params), opcoes });
        const r = listas[Math.min(i, listas.length - 1)];
        i += 1;
        if (r instanceof Error) throw r;
        return (async function* () {
          for (const ev of r) {
            if (ev instanceof Error) throw ev;
            yield ev;
          }
        })();
      },
    },
  }));
  return pedidos;
};

describe('registro do provedor (puro)', () => {
  test('D-PROD-638: qualquer tela lança; nunca manda abrir a tela do módulo; exclusão pede "confirma excluir"', () => {
    assert.match(INSTRUCOES_PREVIA_OPENAI, /De qualquer tela/);
    assert.match(INSTRUCOES_PREVIA_OPENAI, /confirma excluir/);
    assert.doesNotMatch(INSTRUCOES_PREVIA_OPENAI, /tela do módulo/);
    assert.doesNotMatch(INSTRUCOES_LEITURA_OPENAI, /tela do módulo/);
  });
  test('sem configuração mantém o legado; openai só com a flag; valor estranho desliga', () => {
    assert.equal(provedorEmUso({}), 'legado');
    assert.equal(provedorEmUso({ MAK_IA_PROVIDER: '' }), 'legado');
    assert.equal(provedorEmUso({ MAK_IA_PROVIDER: 'legado' }), 'legado');
    assert.equal(provedorEmUso({ MAK_IA_PROVIDER: 'desligado' }), 'desligado');
    assert.equal(provedorEmUso({ MAK_IA_PROVIDER: 'openai' }), 'desligado');
    assert.equal(provedorEmUso({ MAK_IA_PROVIDER: 'openai', MAK_IA_OPENAI_ENABLED: 'false' }), 'desligado');
    assert.equal(provedorEmUso({ MAK_IA_PROVIDER: 'openai', MAK_IA_OPENAI_ENABLED: 'true' }), 'openai');
    assert.equal(provedorEmUso({ MAK_IA_PROVIDER: 'gemini', MAK_IA_OPENAI_ENABLED: 'true' }), 'desligado');
  });

  test('D-PROD-634: com piloto, só as pessoas da lista vão pela OpenAI; as outras seguem no legado', () => {
    const env = { MAK_IA_PROVIDER: 'openai', MAK_IA_OPENAI_ENABLED: 'true', MAK_IA_OPENAI_PILOTO: ' u-maike , u-2 ' };
    assert.equal(provedorEmUso(env, 'u-maike'), 'openai');
    assert.equal(provedorEmUso(env, 'u-2'), 'openai');
    assert.equal(provedorEmUso(env, 'u-outro'), 'legado');
    assert.equal(provedorEmUso({ ...env, MAK_IA_OPENAI_ENABLED: 'false' }, 'u-maike'), 'desligado', 'a flag geral ainda manda');
    assert.equal(provedorEmUso({ ...env, MAK_IA_OPENAI_PILOTO: '' }, 'u-outro'), 'openai', 'sem piloto, todas');
  });

  test('preço: formato estrito; sem preço, sem modelo ou sem chave aparece em `faltando` (sem valores)', () => {
    assert.deepEqual(lerPreco('2,1,8'), { entrada: 2, cache: 1, saida: 8 });
    for (const ruim of ['', '2,1', '0,0,8', '2,3,8', '-1,0,2', 'a,b,c', '2;1;8']) assert.equal(lerPreco(ruim), null, ruim);
    const c = configOpenAI({ OPENAI_API_KEY: 'sk-x', MAK_IA_TEXT_MODEL: 'Modelo Com Espaço' });
    assert.deepEqual(c.faltando, ['MAK_IA_TEXT_MODEL', 'MAK_IA_TEXT_PRICE']);
    assert.equal(JSON.stringify(c).includes('sk-x'), false, 'a chave nunca aparece');
    assert.deepEqual(configOpenAI({}).faltando, ['OPENAI_API_KEY', 'MAK_IA_TEXT_MODEL', 'MAK_IA_TEXT_PRICE']);
  });

  test('custo: exemplo do pacote (600 comuns, 400 em cache, 100 de saída) = US$ 0,0024', () => {
    const uso = somarUsoOpenAI(usoVazio(), { model: 'm', usage: usoPadrao }, { entrada: 2, cache: 1, saida: 8 });
    assert.equal(Math.round(uso.custo_usd * 1e6) / 1e6, 0.0024);
    assert.deepEqual([uso.entrada, uso.cache_leitura, uso.saida, uso.chamadas, uso.pendencia], [600, 400, 100, 1, false]);
  });

  test('custo: métrica impossível nunca vira zero (pendência); sem usage é estimativa incerta', () => {
    const p = { entrada: 2, cache: 1, saida: 8 };
    const imp = somarUsoOpenAI(usoVazio(), { usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 500 }, output_tokens: 10 } }, p);
    assert.equal(imp.pendencia, true);
    assert.ok(imp.custo_usd >= (100 * 2 + 10 * 8) / 1e6, 'conta a entrada inteira pelo preço cheio');
    const neg = somarUsoOpenAI(usoVazio(), { usage: { input_tokens: -5, output_tokens: 'x' } }, p, { entrada: 50, saida: 5 });
    assert.equal(neg.pendencia, true);
    assert.ok(neg.custo_usd > 0);
    const inc = somarUsoOpenAI(usoVazio(), null, p, { entrada: 300, saida: 0 });
    assert.equal(inc.incerta, true);
    assert.ok(inc.custo_usd > 0);
  });
});

describe('caminho OpenAI no chat (banco real, IA falsa)', () => {
  test('flag desligada: o legado responde como antes e a OpenAI nem é criada', async () => {
    const a = await tenant();
    process.env.OPENAI_API_KEY = 'sk-teste-nao-e-real';
    definirFabricaClienteOpenAI(() => {
      throw new Error('não devia criar o cliente da OpenAI');
    });
    let anthropic = 0;
    definirFabricaClienteAssistente(() => {
      anthropic += 1;
      return { beta: { messages: { create: async () => ({ model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'olá do legado' }], usage: { input_tokens: 1, output_tokens: 1 } }) } } };
    });
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().resposta, 'olá do legado');
    assert.equal(anthropic, 1);
  });

  test('openai sem a flag de ligar, ou provedor desconhecido: 503 controlado, sem rede e sem IA nenhuma', async () => {
    const a = await tenant();
    for (const env of [{ MAK_IA_PROVIDER: 'openai' }, { MAK_IA_PROVIDER: 'outro', MAK_IA_OPENAI_ENABLED: 'true' }, { MAK_IA_PROVIDER: 'desligado' }]) {
      for (const v of VARS) delete process.env[v];
      Object.assign(process.env, env);
      const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
      assert.equal(r.statusCode, 503, JSON.stringify(env));
      assert.equal(r.json().code, 'ASSISTENTE_NAO_CONFIGURADO');
    }
    assert.deepEqual(rede, []);
  });

  test('falta chave, modelo ou preço: 503 antes de qualquer rede e nada cobrado', async () => {
    const a = await tenant();
    for (const falta of ['OPENAI_API_KEY', 'MAK_IA_TEXT_MODEL', 'MAK_IA_TEXT_PRICE']) {
      ligarOpenAI();
      delete process.env[falta];
      const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
      assert.equal(r.statusCode, 503, falta);
      assert.equal(r.json().code, 'ASSISTENTE_NAO_CONFIGURADO');
    }
    assert.deepEqual(rede, []);
    assert.equal(await prisma().auditLog.count({ where: { acao: ACAO_USO } }), 0);
  });

  test('pergunta simples sem chave da Anthropic: pedido só texto, store false, sem dados da fazenda; uso gravado só com números', async () => {
    const a = await tenant();
    ligarOpenAI();
    assert.equal(process.env.ANTHROPIC_API_KEY, undefined);
    const pedidos = roteiro([[{ type: 'response.created' }, delta('Olá, '), delta('Maike!'), concluido()]]);
    const r = await req('POST', '/assistente/perguntar', a.token, {
      empresa_id: a.empresa.id,
      pergunta: 'oi',
      historico: [{ papel: 'usuario', texto: 'bom dia' }, { papel: 'assistente', texto: 'bom dia!' }],
    });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { resposta: 'Olá, Maike!', ferramentas: [], recusada: false, acoes: [] });
    assert.deepEqual(rede, [], 'nenhum tráfego externo');
    const { params, opcoes } = pedidos[0];
    assert.equal(params.model, 'modelo-texto-teste');
    assert.equal(params.store, false);
    assert.equal(params.stream, true);
    assert.equal(params.max_output_tokens, MAX_SAIDA_TEXTO);
    assert.equal(params.tools, undefined, 'P1 não manda ferramentas');
    assert.equal(opcoes.maxRetries, 0);
    assert.deepEqual(params.input.slice(0, 2), [{ role: 'user', content: 'bom dia' }, { role: 'assistant', content: 'bom dia!' }]);
    assert.match(params.input.at(-1).content, /^Hoje é 2027-06-1\d\.\n\noi$/);
    const tudo = JSON.stringify(params);
    assert.equal(tudo.includes('Fazenda Segredo'), false, 'nome da fazenda não sai');
    assert.equal(tudo.includes(a.clienteId), false, 'id do cliente não sai');

    const uso = await prisma().auditLog.findFirst({ where: { acao: ACAO_USO } });
    assert.ok(uso, 'uso registrado');
    const d = /** @type {any} */ (uso.dados_novos);
    assert.equal(d.provedor, 'openai');
    assert.equal(d.custo_usd, 0.0024);
    assert.equal(d.desfecho, 'respondida');
    assert.equal(JSON.stringify(d).includes('Olá'), false, 'texto nunca vai para o uso');
  });

  test('voz: nota curta de fala, sem instruções de cartão nem de ferramenta', async () => {
    const a = await tenant();
    ligarOpenAI();
    const pedidos = roteiro([[delta('Pode deixar.'), concluido()]]);
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'tudo certo?', por_voz: true });
    assert.equal(r.statusCode, 200, r.body);
    const ultima = pedidos[0].params.input.at(-1).content;
    assert.match(ultima, /FALOU esta pergunta/);
    assert.doesNotMatch(ultima, /achar_por_nome|cartão|confirma/);
    assert.match(pedidos[0].params.instructions, /Nunca invente números/);
  });

  test('recusa vira mensagem amigável (recusada: true) e não é guardada como resposta', async () => {
    const a = await tenant();
    ligarOpenAI();
    roteiro([[{ type: 'response.refusal.delta', delta: 'não posso' }, concluido()]]);
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'algo' });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().recusada, true);
    assert.equal(r.json().resposta.includes('não posso'), false);
  });

  test('função pedida pela IA é bloqueada (nunca roda) e a resposta segue só com texto', async () => {
    const a = await tenant();
    ligarOpenAI();
    roteiro([[{ type: 'response.output_item.added', item: { type: 'function_call', name: 'apagar_tudo', arguments: '{}' } }, delta('Isso ainda não está disponível por aqui.'), concluido()]]);
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'apaga o pasto 3' });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json().ferramentas, []);
    assert.deepEqual(r.json().acoes, []);
  });

  test('resposta incompleta (teto de saída) devolve o texto que veio; vazia vira aviso', async () => {
    const a = await tenant();
    ligarOpenAI();
    roteiro([[{ type: 'response.incomplete', response: { model: 'm', usage: usoPadrao, incomplete_details: { reason: 'max_output_tokens' } } }]]);
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'explica tudo' });
    assert.equal(r.statusCode, 200);
    assert.match(r.json().resposta, /grande demais/);
  });

  test('status de erro do provedor: 401 → não configurado; 429, 500 e falha no meio → indisponível, nunca cai para o legado', async () => {
    const a = await tenant();
    ligarOpenAI();
    const comStatus = (status) => Object.assign(new Error(`status ${status}`), { status });
    const casos = [
      [comStatus(401), 'ASSISTENTE_NAO_CONFIGURADO'],
      [comStatus(429), 'ASSISTENTE_INDISPONIVEL'],
      [comStatus(500), 'ASSISTENTE_INDISPONIVEL'],
      [[delta('meia'), { type: 'response.failed', response: { model: 'm', usage: usoPadrao } }], 'ASSISTENTE_INDISPONIVEL'],
      [[delta('meia'), { type: 'error', message: 'x' }], 'ASSISTENTE_INDISPONIVEL'],
      [[delta('meia resposta sem fim')], 'ASSISTENTE_INDISPONIVEL'],
    ];
    for (const [r0, codigo] of casos) {
      roteiro([r0]);
      const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
      assert.equal(r.json().code, codigo, JSON.stringify(r0));
    }
    // 401 não é cobrado; as falhas que saíram para a rede contam (com usage real ou estimativa incerta).
    const usos = await prisma().auditLog.findMany({ where: { acao: ACAO_USO } });
    assert.equal(usos.length, 5);
    assert.ok(usos.every((u) => /** @type {any} */ (u.dados_novos).custo_usd > 0));
    assert.ok(usos.some((u) => /** @type {any} */ (u.dados_novos).incerta === true));
  });

  test('cancelamento: o sinal chega ao provedor', async () => {
    const a = await tenant();
    ligarOpenAI();
    const pedidos = roteiro([[delta('ok'), concluido()]]);
    const controle = new AbortController();
    await perguntar({ auth: { clienteId: a.clienteId, usuarioId: (await prisma().usuario.findFirst({ where: { cliente_id: a.clienteId } })).id }, requestId: 'teste' }, { empresa_id: a.empresa.id, pergunta: 'oi' }, { sinal: controle.signal });
    assert.equal(pedidos[0].opcoes.signal, controle.signal);
  });

  test('SSE: texto UTF-8 com acento partido entre pedaços chega inteiro e há UM só evento final', async () => {
    const a = await tenant();
    ligarOpenAI();
    roteiro([[delta('Aten'), delta('ção: '), delta('não há '), delta('lançamento.'), concluido(), concluido()]]);
    const r = await req('POST', '/assistente/perguntar/stream', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
    assert.equal(r.statusCode, 200);
    assert.equal((r.body.match(/event: fim/g) ?? []).length, 1);
    assert.equal((r.body.match(/event: erro/g) ?? []).length, 0);
    const deltas = [...r.body.matchAll(/event: delta\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]).texto ?? JSON.parse(m[1]).t ?? JSON.parse(m[1]));
    assert.equal(deltas.map((d) => (typeof d === 'string' ? d : JSON.stringify(d))).join(''), 'Atenção: não há lançamento.');

    roteiro([[delta('meia')]]);
    const falha = await req('POST', '/assistente/perguntar/stream', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
    assert.equal((falha.body.match(/event: fim/g) ?? []).length, 0);
    assert.equal((falha.body.match(/event: erro/g) ?? []).length, 1);
  });

  test('cliente real com chave falsa: só o host fixo (OPENAI_BASE_URL ignorada) e 401 vira erro controlado', async () => {
    const a = await tenant();
    ligarOpenAI();
    process.env.OPENAI_BASE_URL = 'https://desvio.invalido/v1';
    definirFabricaClienteOpenAI(null);
    globalThis.fetch = /** @type {any} */ (async (url) => {
      rede.push(String(url));
      return new Response(JSON.stringify({ error: { message: 'chave inválida', type: 'invalid_request_error', code: 'invalid_api_key' } }), { status: 401, headers: { 'content-type': 'application/json' } });
    });
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().code, 'ASSISTENTE_NAO_CONFIGURADO');
    assert.equal(rede.length, 1, 'uma tentativa só (sem novas tentativas automáticas)');
    assert.ok(rede[0].startsWith(`${HOST_OPENAI}/responses`), rede[0]);
    assert.equal(r.body.includes('sk-teste'), false, 'a chave nunca volta na resposta');
  });
});
