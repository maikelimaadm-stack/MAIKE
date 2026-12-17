/**
 * D-PROD-597 — MAK IA etapa 2: financeiro e rebanho lançáveis pelo chat, com confirmação.
 * PostgreSQL real, HTTP autenticado.
 *
 *  - todo campo de id dos corpos lançáveis tem leitor no tenant (o cartão mostra nome, e id de fora é recusado);
 *  - o ensaio roda a GUARDA da rota (que pode depender do corpo, como a chave do Mapa Geral pelo `tipo`) e recusa
 *    rota com preHandler que não é uma guarda conhecida;
 *  - financeiro em dois cartões: rascunho (nada de título) e confirmação (com a prévia, que só recebe a empresa);
 *  - rebanho: o `tipo` vem do catálogo, não da IA; o formato esconde o campo fixo.
 */

import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { docSem, linhaTela, montarTenant, prisma } from './gestaoP3Cenario.mjs';
import { definirFabricaClienteAssistente } from '../src/modules/assistente/assistenteService.js';
import { CAMPOS_FORA_DO_CHAT, OPERACOES_LANCAVEIS, leitorDoCampo } from '../src/modules/assistente/assistenteLancamentos.js';
import { CABECALHO_ENSAIO, formatoDaRota, segredoDoEnsaio } from '../src/modules/assistente/assistenteEnsaio.js';
import { CATALOGO } from '../src/catalogoSistema/catalogoSistema.js';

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

const chamar = (method, url, token, payload, headers = {}) => app.inject({ method, url, headers: { authorization: `Bearer ${token}`, ...headers }, ...(payload ? { payload } : {}) });
const ensaio = (url, token, payload) => chamar('POST', url, token, payload, { [CABECALHO_ENSAIO]: segredoDoEnsaio() });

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
const perguntar = (x, empresaId) => chamar('POST', '/assistente/perguntar', x.token, { empresa_id: empresaId, pergunta: 'lança isso' });

/** Todos os campos `*_id` (e listas de ids) de um schema, em qualquer nível. */
const camposDeId = (schema, fora = new Set()) => {
  if (!schema || typeof schema !== 'object') return fora;
  for (const [campo, s] of Object.entries(schema.properties ?? {})) {
    if (/_id$|_ids$|_id_(atual|novo)$|^lotes_selecionados$/.test(campo)) fora.add(campo);
    camposDeId(s, fora);
  }
  if (schema.items) camposDeId(schema.items, fora);
  return fora;
};

describe('MAK IA etapa 2 — financeiro e rebanho pelo chat (D-PROD-597)', () => {
  test('financeiro e rebanho são lançáveis; todo campo de id dos corpos tem leitor no tenant', () => {
    for (const id of ['financeiro.criar', 'financeiro.confirmar', 'financeiro.cancelar', 'financeiro.liquidar', 'financeiro.estornar_liquidacao',
      'rebanho.transferencia.confirmar', 'rebanho.pesagem.confirmar', 'rebanho.nascimento.confirmar', 'rebanho.mudanca_categoria.confirmar',
      'rebanho.morte.confirmar', 'rebanho.abate.confirmar']) assert.ok(OPERACOES_LANCAVEIS.includes(id), id);
    assert.ok(!OPERACOES_LANCAVEIS.includes('financeiro.previa'), 'prévia não é lançamento');
    const semLeitor = [];
    for (const id of OPERACOES_LANCAVEIS) {
      const op = CATALOGO.operacoes.find((o) => o.id === id);
      const f = formatoDaRota(op.rota.metodo, op.rota.url);
      assert.ok(f?.body, `${id}: a rota registrou o schema do corpo`);
      for (const campo of camposDeId(f.body)) {
        if (campo === 'empresa_id' || campo === 'operation_id' || CAMPOS_FORA_DO_CHAT.includes(campo)) continue;
        if (!leitorDoCampo(campo)) semLeitor.push(`${id}.${campo}`);
      }
    }
    assert.deepEqual(semLeitor, [], 'todo id tem leitor: nome no cartão e recusa de id de fora');
  });

  test('o ensaio roda a guarda da rota pelo corpo e não grava; rota sem guarda conhecida não aceita ensaio', async () => {
    const x = await montarTenant(app);
    const mapa = { ...linhaTela({ visualizar: true }), modulo_id: 'mapa', tela_id: 'pec-mapa-geral' };
    const peao = await x.conta({ modulos_permitidos: ['mapa'], permissoes_telas: [mapa], mapa_geral_permissoes: { pesar_lotes: true } });
    const base = { operation_id: `op-${randomUUID()}`, empresa_id: x.e1.id, area_id: 'pasto-qualquer', data_movimentacao: '2027-06-15' };
    const movs = await prisma().movimentacaoMapa.count();

    const pesagem = await ensaio('/movimentacoes-mapa/comandos/manejo-rebanho', peao.token, { ...base, tipo: 'Pesagem', linhas: [{ lote_id: 'g1', peso_medio_kg: 320 }] });
    assert.equal(pesagem.statusCode, 200, pesagem.body);
    assert.deepEqual(pesagem.json(), { ensaio: 'ok' });
    const nascimento = await ensaio('/movimentacoes-mapa/comandos/manejo-rebanho', peao.token, { ...base, tipo: 'Nascimento', linhas: [{ sexo: 'Macho', categoria_mae: 'Vaca', quantidade: 1 }] });
    assert.equal(nascimento.statusCode, 403, 'sem a chave registrar_nascimento, a guarda barra já no ensaio');
    const transf = await ensaio('/rebanho/comandos/transferencia', peao.token, { operation_id: `op-${randomUUID()}`, empresa_id: x.e1.id, area_destino_id: 'p2', data_movimentacao: '2027-06-15', itens: [{ posicao_id: 'g1', quantidade: 1 }] });
    assert.equal(transf.statusCode, 403, 'sem mover_lotes');
    const inline = await ensaio('/rebanho/comandos/identificador', x.token, { operation_id: `op-${randomUUID()}` });
    assert.notEqual(inline.statusCode, 200, 'rota com outra guarda nunca responde ensaio ok');
    assert.equal(await prisma().movimentacaoMapa.count(), movs, 'nada gravado');
  });

  test('financeiro: rascunho num cartão, confirmação noutro (com a prévia); nomes no cartão; id de outra empresa recusado', async () => {
    const x = await montarTenant(app);
    const doc = docSem(x.e1);
    delete doc.empresa_id;
    const ops = () => prisma().operacaoFinanceira.count({ where: { cliente_id: x.c } });
    const abertos = () => prisma().tituloFinanceiro.count({ where: { cliente_id: x.c, status: 'ABERTO' } });

    // Natureza da outra empresa: recusa antes do cartão.
    let pedidos = roteiro([usar('preparar_lancamento', { operacao: 'financeiro.criar', corpo: { ...doc, rateios: [{ natureza_id: x.e2.desp.id, valor: '500.00' }] }, resumo: 'x' }), final('ok')]);
    let r = await perguntar(x, x.e1.id);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(resultado(pedidos[1]).is_error, true, resultado(pedidos[1]).content);
    assert.deepEqual(r.json().acoes, []);

    pedidos = roteiro([
      usar('formato_lancamento', { operacao: 'financeiro.criar' }),
      usar('preparar_lancamento', { operacao: 'financeiro.criar', corpo: doc, resumo: 'Conta a pagar de R$ 500 para a Agro Insumos' }),
      final('Confira e toque em Confirmar.'),
    ]);
    r = await perguntar(x, x.e1.id);
    assert.equal(r.statusCode, 200, r.body);
    assert.ok(JSON.parse(resultado(pedidos[1]).content).corpo.required.includes('parceiro_id'));
    assert.notEqual(resultado(pedidos[2]).is_error, true, resultado(pedidos[2]).content);
    const [criar] = r.json().acoes;
    assert.equal(criar.titulo, 'Lançamento financeiro (rascunho)');
    assert.equal(criar.perigoso, false);
    const linhas = Object.fromEntries(criar.linhas.map((l) => [l.rotulo, l.valor]));
    assert.equal(linhas.Parceiro, 'AGRO INSUMOS 1');
    assert.equal(linhas.Tipo, 'A pagar');
    assert.equal(linhas.Rateio, '11 INSUMOS 1 · R$ 500,00');
    assert.equal(linhas.Parcela, '10/07/2027 R$ 500,00');
    assert.equal(await ops(), 0, 'preparar não grava');

    const c1 = await chamar('POST', '/assistente/lancamentos/confirmar', x.token, { vale: criar.vale });
    assert.equal(c1.statusCode, 200, c1.body);
    assert.equal(c1.json().lancado, true, c1.body);
    const rascunho = await prisma().operacaoFinanceira.findFirst({ where: { cliente_id: x.c } });
    assert.equal(rascunho.status, 'RASCUNHO');
    assert.equal(rascunho.empresa_id, x.e1.id);
    assert.equal(await abertos(), 0, 'rascunho só prevê o título');

    pedidos = roteiro([
      usar('preparar_lancamento', { operacao: 'financeiro.confirmar', id: rascunho.id, corpo: { versao: rascunho.versao }, resumo: 'Confirmar a conta a pagar' }),
      final('Confira e toque em Confirmar.'),
    ]);
    r = await perguntar(x, x.e1.id);
    assert.notEqual(resultado(pedidos[1]).is_error, true, resultado(pedidos[1]).content);
    const [confirmar] = r.json().acoes;
    assert.equal(confirmar.titulo, 'Confirmar lançamento financeiro');
    assert.equal(confirmar.linhas[0].rotulo, 'Lançamento');
    assert.equal(confirmar.linhas[0].valor, `nº ${rascunho.numero}`);
    const c2 = await chamar('POST', '/assistente/lancamentos/confirmar', x.token, { vale: confirmar.vale });
    assert.equal(c2.json().lancado, true, c2.body);
    assert.equal((await prisma().operacaoFinanceira.findUnique({ where: { id: rascunho.id } })).status, 'CONFIRMADO');
    assert.equal(await abertos(), 1, 'confirmado abre o título');

    // O mesmo lançamento visto da outra empresa: não existe.
    pedidos = roteiro([usar('preparar_lancamento', { operacao: 'financeiro.cancelar', id: rascunho.id, corpo: { motivo: 'teste de outra empresa' }, resumo: 'x' }), final('ok')]);
    r = await perguntar(x, x.e2.id);
    assert.equal(resultado(pedidos[1]).is_error, true);
    assert.deepEqual(r.json().acoes, []);
  });

  test('rebanho: o tipo é o do catálogo (a IA não troca pesagem por morte) e o formato esconde o campo fixo', async () => {
    const x = await montarTenant(app);
    const pedidos = roteiro([
      usar('formato_lancamento', { operacao: 'rebanho.pesagem.confirmar' }),
      usar('preparar_lancamento', { operacao: 'rebanho.pesagem.confirmar', corpo: { tipo: 'Morte', area_id: 'inexistente', data_movimentacao: '2027-06-15', linhas: [{ lote_id: 'nao-existe', peso_medio_kg: 300 }] }, resumo: 'x' }),
      final('ok'),
    ]);
    const r = await perguntar(x, x.e1.id);
    assert.equal(r.statusCode, 200, r.body);
    const formato = JSON.parse(resultado(pedidos[1]).content);
    assert.ok(!('tipo' in formato.corpo.properties) && !formato.corpo.required.includes('tipo'), 'tipo é fixo da operação');
    const preparo = resultado(pedidos[2]);
    assert.equal(preparo.is_error, true, 'pasto e grupo de fora do tenant são recusados');
    assert.match(preparo.content, /não achei (pasto|grupo de animais)/);
  });
});
