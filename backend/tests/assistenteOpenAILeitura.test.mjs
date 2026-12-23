/**
 * MAK IA P2 (D-PROD-625) — ferramentas de LEITURA no caminho OpenAI, com PostgreSQL real e OpenAI FALSA.
 *
 * Prova, sem nenhuma chamada paga e sem tráfego externo (o `fetch` global é trocado e contado):
 *   - inventário: as 14 leituras do contrato, no formato function, sem filtro de tela nem lançamento;
 *   - leitura só liga com MAK_IA_OPENAI_LEITURA=true (sem ela, segue o P1 só texto);
 *   - leitura de pasto + cálculo pedidos juntos: cada resultado volta pelo seu call_id, só com dados do tenant;
 *   - chamadas em paralelo com respostas fora de ordem continuam ligadas ao call_id certo (teto de 3 juntas);
 *   - rodada incompleta não executa nada; ferramenta fora da lista, argumento inválido, campo extra (empresa de
 *     outro tenant) e call_id repetido com argumentos diferentes não rodam e voltam como erro;
 *   - erro de ferramenta volta como erro (a IA mantém a incerteza); resultado grande é cortado sem quebrar o JSON;
 *   - raciocínio cifrado só volta quando pedido; teto de 8 rodadas; SSE com eventos de ferramenta e um só fim.
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { definirFabricaClienteAssistente, MAX_ITERACOES, INSTRUCOES_LEITURA_OPENAI } from '../src/modules/assistente/assistenteService.js';
import { definirFabricaClienteOpenAI, MAX_SAIDA_LEITURA } from '../src/modules/assistente/provedores/openaiResponses.js';
import { configOpenAI, estadoDoProvedor } from '../src/modules/assistente/provedores/registro.js';
import { FERRAMENTAS_OPENAI, LEITURAS_OPENAI, LEITURAS_EM_PARALELO, conferirChamadas, reduzirResultado, rodarChamadas } from '../src/modules/assistente/provedores/ferramentasOpenAI.js';
import { ACAO_USO } from '../src/modules/assistente/assistenteCusto.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const VARS = ['MAK_IA_PROVIDER', 'MAK_IA_OPENAI_ENABLED', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'MAK_IA_TEXT_MODEL', 'MAK_IA_TEXT_PRICE', 'MAK_IA_OPENAI_LEITURA', 'MAK_IA_OPENAI_RACIOCINIO', 'ANTHROPIC_API_KEY'];
/** @type {Record<string, string | undefined>} */
const guardadas = {};
const fetchOriginal = globalThis.fetch;
/** @type {string[]} */
let rede = [];
let seq = 0;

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
  globalThis.fetch = /** @type {any} */ (async (url) => {
    rede.push(String(url));
    throw new Error('rede bloqueada no teste');
  });
  definirFabricaClienteAssistente(() => {
    throw new Error('o caminho OpenAI tentou criar o cliente da Anthropic');
  });
});
afterEach(() => {
  definirFabricaClienteOpenAI(null);
  definirFabricaClienteAssistente(null);
  globalThis.fetch = fetchOriginal;
});

const ligar = ({ leitura = true, raciocinio = false } = {}) => {
  process.env.MAK_IA_PROVIDER = 'openai';
  process.env.MAK_IA_OPENAI_ENABLED = 'true';
  process.env.OPENAI_API_KEY = 'sk-teste-nao-e-real';
  process.env.MAK_IA_TEXT_MODEL = 'modelo-texto-teste';
  process.env.MAK_IA_TEXT_PRICE = '2,1,8';
  if (leitura) process.env.MAK_IA_OPENAI_LEITURA = 'true';
  if (raciocinio) process.env.MAK_IA_OPENAI_RACIOCINIO = 'true';
};

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

const tenantComPasto = async (nomePasto) => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', nome: `Fazenda ${c}`, fuso_horario: 'America/Sao_Paulo' } });
  const s = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: '1', nome: 'SETOR 1' } });
  const cultura = await prisma().cultura.create({ data: { cliente_id: c, empresa_id: e.id, codigo: '001', tipo: 'PASTAGEM', nome: 'MARANDU', altura_entrada_cm: 25, altura_saida_cm: 15, dias_descanso: 30 } });
  seq += 1;
  const pasto = await prisma().areaPastagem.create({
    data: { cliente_id: c, empresa_id: e.id, setor_id: s.id, setor_nome: s.nome, numero_area: `OL${seq}-${randomUUID().slice(0, 6)}`, nome: nomePasto, tamanho_hectares: 10, cultura_id: cultura.id, tipo_pastagem: cultura.nome },
  });
  await prisma().medicaoForragem.create({
    data: { id: randomUUID(), cliente_id: c, empresa_id: e.id, area_id: pasto.id, cultura_id: cultura.id, data_medicao: new Date('2027-06-10T00:00:00Z'), metodo: 'REGUA', leituras_cm: [26, 28], qtd_leituras: 2, altura_media_cm: 27, situacao: 'PRONTO', altura_entrada_cm: 25, altura_saida_cm: 15, updatedAt: new Date() },
  });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  return { token: corpo.token, clienteId: c, empresa: e, pasto };
};

const usoPadrao = { input_tokens: 1000, input_tokens_details: { cached_tokens: 400 }, output_tokens: 100, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 1100 };
const delta = (t) => ({ type: 'response.output_text.delta', delta: t });
/** @param {string} callId @param {string} nome @param {any} args @param {string} [status] */
const chamada = (callId, nome, args, status = 'completed') => ({ type: 'function_call', id: `fc_${callId}`, call_id: callId, name: nome, arguments: typeof args === 'string' ? args : JSON.stringify(args), status });
/** Rodada que termina pedindo funções (os itens chegam em output_item.added e no output final). */
const pedirFuncoes = (itens, extra = []) => [
  ...itens.map((item) => ({ type: 'response.output_item.added', item: { ...item, arguments: '' } })),
  { type: 'response.completed', response: { model: 'modelo-texto-teste', status: 'completed', usage: usoPadrao, output: [...extra, ...itens] } },
];
const responder = (texto) => [delta(texto), { type: 'response.completed', response: { model: 'modelo-texto-teste', status: 'completed', usage: usoPadrao, output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: texto }] }] } }];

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
          for (const ev of r) yield ev;
        })();
      },
    },
  }));
  return pedidos;
};
/** Saídas de função que a rodada `n` recebeu, por call_id. */
const saidasDe = (pedido) => Object.fromEntries(pedido.params.input.filter((x) => x.type === 'function_call_output').map((x) => [x.call_id, JSON.parse(x.output)]));

describe('inventário e regras puras (P2)', () => {
  test('as 14 leituras do contrato, no formato function, sem filtro de tela nem lançamento', () => {
    const contrato = ['listar_pastos', 'medicoes_do_pasto', 'rebanho_por_pasto', 'resumo_rebanho', 'resumo_agrupado', 'leituras_cocho_recentes', 'calcular', 'achar_por_nome', 'catalogo_do_sistema', 'consultar_sistema', 'eventos_recentes', 'avisos_recentes', 'buscar_conhecimento', 'conhecimento_do_produto'];
    assert.deepEqual([...LEITURAS_OPENAI], contrato);
    assert.equal(FERRAMENTAS_OPENAI.length, 14);
    for (const f of FERRAMENTAS_OPENAI) {
      assert.equal(f.type, 'function');
      assert.equal(f.strict, false, 'strict só depois de fechar todos os schemas');
      assert.equal(f.parameters.type, 'object');
      assert.ok(f.description.length > 20, f.name);
      assert.equal('input_schema' in f, false);
    }
    const nomes = FERRAMENTAS_OPENAI.map((f) => f.name);
    for (const fora of ['aplicar_filtro_tela', 'formato_lancamento', 'preparar_lancamento']) assert.equal(nomes.includes(fora), false, fora);
    assert.equal(LEITURAS_EM_PARALELO, 3);
  });

  test('leitura só liga com a flag; escrita segue fechada', () => {
    const base = { OPENAI_API_KEY: 'sk-x', MAK_IA_TEXT_MODEL: 'm1', MAK_IA_TEXT_PRICE: '2,1,8' };
    assert.equal(configOpenAI(base).ferramentas, false);
    assert.equal(configOpenAI({ ...base, MAK_IA_OPENAI_LEITURA: '1' }).ferramentas, false);
    assert.equal(configOpenAI({ ...base, MAK_IA_OPENAI_LEITURA: 'true' }).ferramentas, true);
    assert.equal(configOpenAI({ ...base, MAK_IA_OPENAI_LEITURA: 'true', MAK_IA_OPENAI_ESCRITA: 'true' }).escrita, false);
    const env = { ...base, MAK_IA_PROVIDER: 'openai', MAK_IA_OPENAI_ENABLED: 'true', MAK_IA_OPENAI_LEITURA: 'true' };
    assert.deepEqual(estadoDoProvedor(env).capacidades, ['texto', 'leitura']);
  });

  test('conferência: incompleta, fora da lista, argumento inválido e call_id repetido divergente não rodam', () => {
    const r = conferirChamadas([
      chamada('a', 'listar_pastos', {}),
      chamada('b', 'preparar_lancamento', {}),
      chamada('c', 'calcular', '{"contas": ["1+'),
      chamada('d', 'calcular', '[1,2]'),
      chamada('e', 'calcular', { contas: ['1+1'] }, 'in_progress'),
      chamada('', 'listar_pastos', {}),
      chamada('f', 'calcular', { contas: ['2+2'] }),
      chamada('f', 'calcular', { contas: ['9+9'] }),
      chamada('g', 'resumo_rebanho', {}),
      chamada('g', 'resumo_rebanho', {}),
    ]);
    const porId = Object.fromEntries(r.map((c) => [c.call_id, c]));
    assert.deepEqual(Object.keys(porId), ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'sem call_id some; repetido conta uma vez');
    assert.equal(porId.a.erro, null);
    assert.match(porId.b.erro, /não disponível/);
    assert.match(porId.c.erro, /argumentos inválidos/);
    assert.match(porId.d.erro, /argumentos inválidos/);
    assert.match(porId.e.erro, /incompleta/);
    assert.match(porId.f.erro, /repetida com argumentos diferentes/);
    assert.equal(porId.f.entrada, null);
    assert.equal(porId.g.erro, null, 'repetida igual roda uma vez');
  });

  test('paralelo com respostas fora de ordem: cada saída fica no índice da sua chamada, no máximo 3 juntas', async () => {
    const atrasos = { a: 60, b: 5, c: 30, d: 1, e: 20 };
    let juntas = 0;
    let pico = 0;
    const conferidas = Object.keys(atrasos).map((id) => ({ call_id: id, name: 'calcular', entrada: { id }, erro: null }));
    const saidas = await rodarChamadas(conferidas, async (_n, e) => {
      juntas += 1;
      pico = Math.max(pico, juntas);
      await new Promise((ok) => setTimeout(ok, atrasos[e.id]));
      juntas -= 1;
      return { eco: e.id };
    });
    assert.deepEqual(saidas.map((s) => s.ok && s.dados.eco), ['a', 'b', 'c', 'd', 'e']);
    assert.ok(pico <= 3 && pico >= 2, `pico ${pico}`);
  });

  test('resultado grande: cortado em listas com marca, sempre JSON válido e dentro do teto', () => {
    const grande = { total: 900, pastos: Array.from({ length: 900 }, (_, i) => ({ nome: `PASTO ${i}`, hectares: i })) };
    const s = reduzirResultado(grande, 3000);
    assert.ok(s.length <= 3000, String(s.length));
    const v = JSON.parse(s);
    assert.equal(v.total, 900);
    assert.ok(v.pastos.length > 0 && v.pastos.length < 900);
    assert.deepEqual(v.pastos_corte, { cortado: true, vieram: v.pastos.length, total: 900 }, 'cortada mais de uma vez, o total é o de verdade');
    const raiz = JSON.parse(reduzirResultado(grande.pastos, 3000));
    assert.deepEqual([raiz.cortado, raiz.vieram, raiz.total, Object.keys(raiz).length], [true, raiz.itens.length, 900, 4]);
    assert.equal(reduzirResultado({ a: 1 }, 3000), '{"a":1}');
    const texto = reduzirResultado({ doc: 'x'.repeat(10000) }, 2000);
    const { doc } = JSON.parse(texto);
    assert.ok(texto.length <= 2000 && doc.length > 1500 && doc.endsWith('(texto cortado)'), 'fica o quanto cabe do texto, e não um pedaço fixo');
  });
});

describe('leitura pela OpenAI com banco real (P2)', () => {
  test('sem a flag de leitura segue o P1: nenhuma ferramenta vai no pedido', async () => {
    const a = await tenantComPasto('PASTO DO A');
    ligar({ leitura: false });
    const pedidos = roteiro([responder('Isso ainda não está disponível por aqui.')]);
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'quais pastos estão prontos?' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(pedidos[0].params.tools, undefined);
    assert.equal(JSON.stringify(pedidos).includes('PASTO DO A'), false);
  });

  test('leitura de pasto + cálculo juntos: call_id certo, só dados do tenant, uso da OpenAI e nada gravado', async () => {
    const a = await tenantComPasto('PASTO DO A');
    const b = await tenantComPasto('PASTO DO B');
    ligar();
    const pedidos = roteiro([
      pedirFuncoes([chamada('call_pasto', 'listar_pastos', { situacao: ['Pronto'] }), chamada('call_conta', 'calcular', { contas: ['10 * 2'] }), chamada('call_b', 'medicoes_do_pasto', { area_id: b.pasto.id })]),
      responder('O PASTO DO A está pronto.'),
    ]);
    const medicoesAntes = await prisma().medicaoForragem.count();
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'quais pastos estão prontos?' });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { resposta: 'O PASTO DO A está pronto.', ferramentas: ['listar_pastos', 'calcular', 'medicoes_do_pasto'], recusada: false, acoes: [] });
    assert.deepEqual(rede, []);
    assert.equal(pedidos.length, 2);

    const p0 = pedidos[0].params;
    assert.equal(p0.store, false);
    assert.equal(p0.tool_choice, 'auto');
    assert.equal(p0.parallel_tool_calls, true);
    assert.equal(p0.max_output_tokens, MAX_SAIDA_LEITURA);
    assert.equal(p0.include, undefined, 'sem raciocínio cifrado quando não pedido');
    assert.deepEqual(p0.tools.map((t) => t.name), [...LEITURAS_OPENAI]);
    assert.equal(p0.instructions, INSTRUCOES_LEITURA_OPENAI);
    assert.equal(JSON.stringify(p0).includes('PASTO DO A'), false, 'nada da fazenda antes de consultar');

    // Segunda rodada: as chamadas voltam e cada saída pelo seu call_id.
    const p1 = pedidos[1].params;
    assert.deepEqual(p1.input.filter((x) => x.type === 'function_call').map((x) => x.call_id), ['call_pasto', 'call_conta', 'call_b']);
    const saidas = saidasDe(pedidos[1]);
    assert.deepEqual(saidas.call_pasto.pastos.map((p) => p.nome), ['PASTO DO A']);
    assert.match(JSON.stringify(saidas.call_conta), /20/);
    assert.deepEqual(saidas.call_b.medicoes, [], 'pasto de outro tenant volta vazio');
    assert.doesNotMatch(JSON.stringify(pedidos), /PASTO DO B/);

    assert.equal(await prisma().medicaoForragem.count(), medicoesAntes, 'leitura não grava');
    const uso = await prisma().auditLog.findFirst({ where: { acao: ACAO_USO } });
    const d = /** @type {any} */ (uso?.dados_novos);
    assert.equal(d.provedor, 'openai');
    assert.equal(d.chamadas, 2);
    assert.equal(d.esforco, 'leitura');
    assert.equal(JSON.stringify(d).includes('PASTO DO A'), false, 'dado da fazenda nunca vai para o uso');
  });

  test('chamada de lançamento, campo extra (empresa de outro tenant) e argumento quebrado não rodam e voltam como erro', async () => {
    const a = await tenantComPasto('PASTO DO A');
    const b = await tenantComPasto('PASTO DO B');
    ligar();
    const pedidos = roteiro([
      pedirFuncoes([
        chamada('c1', 'preparar_lancamento', { operacao: 'x' }),
        chamada('c2', 'listar_pastos', { empresa_id: b.empresa.id }),
        chamada('c3', 'aplicar_filtro_tela', {}),
        chamada('c4', 'calcular', '{"contas":'),
      ]),
      responder('Não consegui consultar isso.'),
    ]);
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'lança e mostra' });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json().acoes, [], 'nenhum cartão');
    // Só listar_pastos chegou ao executor, que recusou o campo extra antes de ler qualquer coisa.
    assert.deepEqual(r.json().ferramentas, ['listar_pastos']);
    const s = saidasDe(pedidos[1]);
    assert.match(s.c1.erro, /não disponível/);
    assert.ok(s.c2.erro, 'campo extra recusado pelo validador do executor');
    assert.match(s.c3.erro, /não disponível/);
    assert.match(s.c4.erro, /argumentos inválidos/);
    assert.doesNotMatch(JSON.stringify(pedidos), /PASTO DO B/);
  });

  test('rodada incompleta com chamada que parece válida: nada roda', async () => {
    const a = await tenantComPasto('PASTO DO A');
    ligar();
    const pedidos = roteiro([[
      { type: 'response.output_item.added', item: chamada('x', 'listar_pastos', {}) },
      { type: 'response.incomplete', response: { model: 'm', usage: usoPadrao, incomplete_details: { reason: 'max_output_tokens' }, output: [chamada('x', 'listar_pastos', {})] } },
    ]]);
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'quais pastos?' });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json().ferramentas, []);
    assert.match(r.json().resposta, /grande demais/);
    assert.equal(pedidos.length, 1);
  });

  test('erro da ferramenta volta como erro (a IA não recebe dado inventado)', async () => {
    const a = await tenantComPasto('PASTO DO A');
    ligar();
    const pedidos = roteiro([pedirFuncoes([chamada('m1', 'medicoes_do_pasto', { area_id: 'nao-e-uuid' })]), responder('Não achei esse pasto no sistema.')]);
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'medições do pasto x' });
    assert.equal(r.statusCode, 200, r.body);
    const s = saidasDe(pedidos[1]);
    assert.ok(s.m1.erro || (Array.isArray(s.m1.medicoes) && s.m1.medicoes.length === 0), JSON.stringify(s.m1));
  });

  test('raciocínio cifrado: só com a flag, e volta intacto na rodada seguinte', async () => {
    const a = await tenantComPasto('PASTO DO A');
    const raciocinio = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'cifrado-xyz' };
    for (const comFlag of [false, true]) {
      ligar({ raciocinio: comFlag });
      if (!comFlag) delete process.env.MAK_IA_OPENAI_RACIOCINIO;
      const pedidos = roteiro([pedirFuncoes([chamada('r1', 'resumo_rebanho', {})], [raciocinio]), responder('Sem gado cadastrado.')]);
      const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'quantas cabeças?' });
      assert.equal(r.statusCode, 200, r.body);
      const volta = pedidos[1].params.input.filter((x) => x.type === 'reasoning');
      if (comFlag) {
        assert.deepEqual(pedidos[0].params.include, ['reasoning.encrypted_content']);
        assert.deepEqual(volta, [{ type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'cifrado-xyz' }]);
      } else {
        assert.equal(pedidos[0].params.include, undefined);
        assert.deepEqual(volta, []);
      }
    }
  });

  test('teto de rodadas: IA que só pede ferramenta para em 8 e avisa', async () => {
    const a = await tenantComPasto('PASTO DO A');
    ligar();
    const pedidos = roteiro([pedirFuncoes([chamada('loop', 'resumo_rebanho', {})])]);
    const r = await req('POST', '/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'e agora?' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(pedidos.length, MAX_ITERACOES);
    assert.match(r.json().resposta, /grande demais/);
  });

  test('SSE: eventos de ferramenta, texto e um só fim', async () => {
    const a = await tenantComPasto('PASTO DO A');
    ligar();
    roteiro([pedirFuncoes([chamada('s1', 'listar_pastos', {})]), responder('Um pasto pronto.')]);
    const r = await req('POST', '/assistente/perguntar/stream', a.token, { empresa_id: a.empresa.id, pergunta: 'pastos?' });
    assert.equal(r.statusCode, 200, r.body);
    const eventos = r.body.split('\n').filter((l) => l.startsWith('event: ')).map((l) => l.slice(7));
    assert.ok(eventos.includes('ferramenta'), eventos.join(','));
    assert.ok(eventos.includes('delta'));
    assert.equal(eventos.filter((e) => e === 'fim' || e === 'erro').length, 1);
    assert.equal(eventos.at(-1), 'fim');
  });
});
