/**
 * MAK IA — o chat que lança com confirmação (D-PROD-596). PostgreSQL real, API da Anthropic FALSA.
 *
 * Prova: preparar NÃO grava (o ensaio para antes da guarda e do handler); a empresa é sempre a do chat; o
 * cartão mostra nomes lidos do banco do tenant; id de outra empresa ou inventado é recusado; corpo fora do
 * schema da rota é recusado; o vale não vai para a IA; Confirmar grava pela rota real, uma vez só (o
 * operation_id do vale torna o segundo toque idempotente); vale de outra pessoa, mexido ou vencido não vale;
 * quem não tem a permissão não prepara e quem perdeu a permissão não confirma.
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { definirFabricaClienteAssistente, FERRAMENTAS } from '../src/modules/assistente/assistenteService.js';
import { METODOS_DE_LANCAMENTO, NOMES_LANCAMENTO, OPERACOES_LANCAVEIS, assinarVale, lerVale, linhasDoCartao } from '../src/modules/assistente/assistenteLancamentos.js';
import { CATALOGO } from '../src/catalogoSistema/catalogoSistema.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  definirFabricaClienteAssistente(null);
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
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

let seq = 0;
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
  const ureia = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 2000), nome_produto: 'Ureia', unidade_principal_estoque: 'KG' } });
  const ureia2 = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e2.id, numero_produto: String(++seq + 2000), nome_produto: 'Ureia da outra', unidade_principal_estoque: 'KG' } });
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 6000), nome: 'Galpão' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const motivos = (await chamar('GET', '/estoque/motivos-entrada', corpo.token)).json().items;
  const implantacao = motivos.find((m) => m.nome === 'Saldo de implantação').id;
  return { adm, c, e, e2, ureia, ureia2, galpao, implantacao, token: corpo.token };
};
const hoje = '2027-06-15';
const entradaDe = (x, extra = {}) => ({
  motivo_id: x.implantacao,
  data_entrada: hoje,
  itens: [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: '40', custo_unitario: '3.5' }],
  ...extra,
});
const perguntar = (x, token = x.token) => chamar('POST', '/assistente/perguntar', token, { empresa_id: x.e.id, pergunta: 'lança 40 kg de ureia no galpão' });
const entradas = () => prisma().entradaEstoque.count();

describe('lançamento pelo chat com confirmação (D-PROD-596)', () => {
  test('as ferramentas de lançamento vão para a IA e só preparam operações do catálogo que gravam', () => {
    assert.deepEqual([...NOMES_LANCAMENTO].sort(), ['formato_lancamento', 'preparar_lancamento']);
    for (const nome of NOMES_LANCAMENTO) assert.ok(FERRAMENTAS.some((f) => f.name === nome));
    for (const id of OPERACOES_LANCAVEIS) {
      const op = CATALOGO.operacoes.find((o) => o.id === id);
      assert.ok(['confirmacao', 'edicao', 'exclusao', 'cancelamento'].includes(op.tipo), id);
      assert.ok(METODOS_DE_LANCAMENTO.includes(op.rota.metodo), id);
    }
    assert.ok(OPERACOES_LANCAVEIS.includes('estoque.entrada.confirmar') && OPERACOES_LANCAVEIS.includes('abastecimento.confirmar'));
    assert.ok(!OPERACOES_LANCAVEIS.includes('abastecimento.previa'), 'prévia não é lançamento');
    assert.deepEqual(METODOS_DE_LANCAMENTO, ['POST', 'PATCH', 'DELETE'], 'nunca GET nem PUT');
  });

  test('vale: assinado, desta pessoa e deste tenant, com prazo; mexido não vale', () => {
    const auth = { clienteId: 'c1', usuarioId: 'u1' };
    const vale = assinarVale({ c: 'c1', u: 'u1', e: 'e1', op: 'estoque.entrada.confirmar', url: '/estoque/entradas', corpo: { empresa_id: 'e1' }, exp: Date.now() + 60_000 });
    assert.equal(lerVale(vale, auth).op, 'estoque.entrada.confirmar');
    assert.throws(() => lerVale(vale, { clienteId: 'c1', usuarioId: 'u2' }), /não vale mais/);
    assert.throws(() => lerVale(vale, { clienteId: 'c2', usuarioId: 'u1' }), /não vale mais/);
    assert.throws(() => lerVale(vale, auth, Date.now() + 120_000), /não vale mais/, 'vencido');
    const [texto, assinatura] = vale.split('.');
    const outro = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(texto, 'base64url').toString()), corpo: { empresa_id: 'e1', itens: [] } })).toString('base64url');
    assert.throws(() => lerVale(`${outro}.${assinatura}`, auth), /não vale mais/, 'corpo trocado');
    assert.throws(() => lerVale('abc', auth), /não vale mais/);
  });

  test('cartão: nomes no lugar de ids, datas e números no padrão brasileiro', () => {
    const nomes = { produto_id: new Map([['p', 'Ureia']]), local_estoque_id: new Map([['l', 'Galpão']]), motivo_id: new Map([['m', 'Compra']]) };
    const linhas = linhasDoCartao({ motivo_id: 'm', data_entrada: '2027-06-15', itens: [{ produto_id: 'p', local_estoque_id: 'l', unidade: 'KG', quantidade: '40', custo_unitario: '3.5' }] }, nomes);
    assert.deepEqual(linhas, [
      { rotulo: 'Motivo', valor: 'Compra' },
      { rotulo: 'Data', valor: '15/06/2027' },
      { rotulo: 'Item', valor: 'Ureia · 40 kg · no Galpão · a R$ 3,5' },
    ]);
  });

  test('D-PROD-601: transferência de vários grupos avisa que é um lançamento só', () => {
    const nomes = { area_destino_id: new Map([['a6', 'KM - 06']]), posicao_id: new Map([['g', 'KM - 03 · Garrote'], ['b', 'KM - 03 · Bezerro']]) };
    const linhas = linhasDoCartao({ area_destino_id: 'a6', itens: [{ posicao_id: 'g', quantidade: 174 }, { posicao_id: 'b', quantidade: 19 }] }, nomes);
    const aviso = linhas.find((l) => l.rotulo === 'Atenção');
    assert.ok(aviso && /2 grupos/.test(aviso.valor), JSON.stringify(linhas));
    const um = linhasDoCartao({ area_destino_id: 'a6', itens: [{ posicao_id: 'g', quantidade: 174 }] }, nomes);
    assert.equal(um.some((l) => l.rotulo === 'Atenção'), false);
  });

  test('a confirmação do financeiro mostra a prévia: valor, parcelas e o que mexe no estoque (D-PROD-597)', () => {
    const previa = { plano: {
      valor_total: '1500.00',
      parcelas: [{ vencimento: '2027-07-10', valor: '750.00' }, { vencimento: '2027-08-10', valor: '750.00' }],
      efeitos_estoque: { entradas: [{ produto_nome: 'Sal mineral', kg: '1000', local_nome: 'Galpão' }], saidas: [] },
    } };
    const linhas = linhasDoCartao({ versao: 3 }, {}, previa);
    const mapa = Object.fromEntries(linhas.map((l) => [l.rotulo, l.valor]));
    assert.equal(mapa['Valor total'], 'R$ 1500,00');
    assert.equal(mapa['2 parcelas'], '10/07/2027 R$ 750,00 · 10/08/2027 R$ 750,00');
    assert.equal(mapa['Entra no estoque'], 'Sal mineral · 1000 kg · no Galpão');
  });

  test('preparar não grava; a empresa é a do chat; o vale não vai para a IA; Confirmar grava uma vez só', async () => {
    const x = await cenario();
    const antes = await entradas();
    const pedidos = roteiro([
      usar('formato_lancamento', { operacao: 'estoque.entrada.confirmar' }),
      usar('preparar_lancamento', { operacao: 'estoque.entrada.confirmar', corpo: { ...entradaDe(x), empresa_id: x.e2.id, operation_id: 'escolhido-pela-ia' }, resumo: 'Entrada de 40 kg de ureia no Galpão' }),
      final('Preparei a entrada. Confira e toque em Confirmar.'),
    ]);
    const r = await perguntar(x);
    assert.equal(r.statusCode, 200, r.body);
    const formato = JSON.parse(resultado(pedidos[1]).content);
    assert.ok(formato.corpo.required.includes('itens') && !formato.corpo.required.includes('empresa_id'), 'formato vem do schema da rota, sem os campos automáticos');
    const tr = resultado(pedidos[2]);
    assert.notEqual(tr.is_error, true, tr.content);
    assert.doesNotMatch(tr.content, /vale/, 'o vale fica no navegador');
    assert.equal(await entradas(), antes, 'preparar não grava');

    const { acoes } = r.json();
    assert.equal(acoes.length, 1);
    const acao = acoes[0];
    assert.equal(acao.tipo, 'lancamento');
    assert.equal(acao.titulo, 'Entrada no estoque');
    assert.ok(acao.linhas.some((l) => l.valor.includes('Ureia') && l.valor.includes('Galpão')));
    assert.ok(acao.linhas.some((l) => l.valor === 'Saldo de implantação'));
    assert.ok(!JSON.stringify(acao.linhas).includes(x.ureia.id), 'sem id no cartão');

    const c1 = await chamar('POST', '/assistente/lancamentos/confirmar', x.token, { vale: acao.vale });
    assert.equal(c1.statusCode, 200, c1.body);
    assert.equal(c1.json().lancado, true, c1.body);
    assert.match(c1.json().operation_id, /^mak-ia-/);
    assert.equal(await entradas(), antes + 1);
    const gravada = await prisma().entradaEstoque.findFirst({ orderBy: { createdAt: 'desc' } });
    assert.equal(gravada.empresa_id, x.e.id, 'a empresa da IA foi trocada pela do chat');

    const c2 = await chamar('POST', '/assistente/lancamentos/confirmar', x.token, { vale: acao.vale });
    assert.equal(c2.statusCode, 200, c2.body);
    assert.equal(await entradas(), antes + 1, 'segundo toque não lança de novo');
  });

  test('id de outra empresa, id inventado ou corpo fora do schema: recusa, nada gravado', async () => {
    const x = await cenario();
    const antes = await entradas();
    for (const corpo of [
      entradaDe(x, { itens: [{ produto_id: x.ureia2.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: '1', custo_unitario: '1' }] }),
      entradaDe(x, { motivo_id: 'inventado123' }),
      entradaDe(x, { itens: [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: 40, custo_unitario: '1' }] }),
      entradaDe(x, { cliente_id: 'outro' }),
    ]) {
      const pedidos = roteiro([usar('preparar_lancamento', { operacao: 'estoque.entrada.confirmar', corpo, resumo: 'x' }), final('ok')]);
      const r = await perguntar(x);
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(resultado(pedidos[1]).is_error, true, JSON.stringify(corpo));
      assert.deepEqual(r.json().acoes, []);
    }
    assert.equal(await entradas(), antes);
  });

  test('sem permissão de entrada não prepara; vale de outra pessoa não vale; quem perdeu a permissão não confirma', async () => {
    const x = await cenario();
    const hash = (await prisma().usuario.findUnique({ where: { id: x.adm.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
    const telas = (entrada) => [{ tela_id: 'mak-ia-chat', visualizar: true }, { tela_id: 'sup-estoque', visualizar: true, entrada }];
    const perm = await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Op', modulos_permitidos: ['suporte-mapa', 'mak-ia'], permissoes_telas: telas(false) } });
    const { corpo: op } = await autenticarNoApp(app, { login, senha: x.adm.credenciais.senha });

    let pedidos = roteiro([usar('preparar_lancamento', { operacao: 'estoque.entrada.confirmar', corpo: entradaDe(x), resumo: 'x' }), final('ok')]);
    assert.equal((await perguntar(x, op.token)).statusCode, 200);
    assert.equal(resultado(pedidos[1]).is_error, true);
    assert.match(resultado(pedidos[1]).content, /permissão/);

    // O vale do administrador não serve para o operador.
    pedidos = roteiro([usar('preparar_lancamento', { operacao: 'estoque.entrada.confirmar', corpo: entradaDe(x), resumo: 'x' }), final('ok')]);
    const valeAdm = (await perguntar(x)).json().acoes[0].vale;
    assert.equal((await chamar('POST', '/assistente/lancamentos/confirmar', op.token, { vale: valeAdm })).statusCode, 400);

    // Com a permissão, prepara; perdendo a permissão antes de confirmar, não grava.
    await prisma().permissao.update({ where: { id: perm.id }, data: { permissoes_telas: telas(true) } });
    pedidos = roteiro([usar('preparar_lancamento', { operacao: 'estoque.entrada.confirmar', corpo: entradaDe(x), resumo: 'x' }), final('ok')]);
    const r = await perguntar(x, op.token);
    const vale = r.json().acoes[0]?.vale;
    assert.ok(vale, resultado(pedidos[1]).content);
    await prisma().permissao.update({ where: { id: perm.id }, data: { permissoes_telas: telas(false) } });
    const antes = await entradas();
    assert.equal((await chamar('POST', '/assistente/lancamentos/confirmar', op.token, { vale })).statusCode, 403);
    assert.equal(await entradas(), antes);
  });

  test('o cabeçalho de ensaio de fora (sem o segredo do processo) não muda nada', async () => {
    const x = await cenario();
    const r = await app.inject({ method: 'POST', url: '/estoque/entradas', headers: { authorization: `Bearer ${x.token}`, 'x-mak-ia-ensaio': 'a'.repeat(64) }, payload: { empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, ...entradaDe(x) } });
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(r.json().ensaio, undefined);
  });
});
