/**
 * D-PROD-730 — a lixeira nos lançamentos de estoque: entrada e saída voltam lançadas de novo (documento igual, saldo e
 * custo como antes), o ajuste só aparece na lista. Tudo por HTTP autenticado contra PostgreSQL real.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();

before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  await limparBanco();
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
const ok = async (chamada, status = 200) => {
  const r = await chamada;
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};
const recusa = async (chamada, status, code, reason) => {
  const r = await chamada;
  const b = r.json();
  assert.deepEqual([r.statusCode, b.code], [status, code], r.body);
  if (reason) assert.equal(b.reason ?? b.details?.reason, reason, r.body);
  return b;
};
const hoje = () => new Date().toISOString().slice(0, 10);
const op = () => `op-${randomUUID()}`;

let seq = 0;
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const daFazenda = { cliente_id: c, empresa_id: e.id };
  const produto = (nome, extra = {}) => prisma().produto.create({ data: { ...daFazenda, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: 'KG', ...extra } });
  const local = (nome) => prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome } });
  const parceiro = (nome) => prisma().fornecedor.create({ data: { ...daFazenda, numero_cadastro: `F-${++seq}`, tipo_pessoa: 'Jurídica', nome, tipos: ['fornecedor'] } });
  const ureia = await produto('Ureia');
  const sal = await produto('Sal mineral');
  const vacina = await produto('Vacina', { controla_lote: true, controla_validade: true });
  await prisma().produtoUnidadeConversao.create({ data: { cliente_id: c, produto_id: sal.id, sigla: 'SACO', operacao: 'MULTIPLICA', fator: '25' } });
  const galpao = await local('Galpão');
  const barracao = await local('Barracão');
  const loja = await parceiro('Agro Loja');
  const frete = await parceiro('Transportes');
  const custo = await prisma().centroCusto.create({ data: { ...daFazenda, numero: `CC-${++seq}`, nome: 'Pecuária' } });
  const resultado = await prisma().centroResultado.create({ data: { ...daFazenda, numero: `CR-${++seq}`, nome: 'Cria' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const { token } = corpo;
  const compra = (await ok(chamar('GET', '/estoque/motivos-entrada', token))).items.find((m) => m.nome === 'Compra').id;
  const perda = (await ok(chamar('GET', '/estoque/motivos-saida', token))).items.find((m) => m.nome === 'Perda').id;
  return { c, e, adm, token, ureia, sal, vacina, galpao, barracao, loja, frete, custo, resultado, compra, perda };
};

const linhaDe = (x, produto, quantidade, extra = {}) => ({ produto_id: produto.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade, ...extra });
const corpoEntrada = (x, itens, extra = {}) => ({ empresa_id: x.e.id, operation_id: op(), motivo_id: x.compra, data_entrada: hoje(), itens, ...extra });
const entrar = (x, itens, extra) => ok(chamar('POST', '/estoque/entradas', x.token, corpoEntrada(x, itens, extra)), 201);
const entrada = (x, produto, quantidade, custo_unitario, extra) => entrar(x, [linhaDe(x, produto, quantidade, { custo_unitario, ...extra })]);
const corpoSaida = (x, itens, extra = {}) => ({ empresa_id: x.e.id, operation_id: op(), motivo_id: x.perda, data_saida: hoje(), itens, ...extra });
const sair = (x, itens, extra) => ok(chamar('POST', '/estoque/saidas', x.token, corpoSaida(x, itens, extra)), 201);
const ajustar = (x, produto, contada, extra = {}) =>
  ok(chamar('POST', '/estoque/ajustes', x.token, { empresa_id: x.e.id, operation_id: op(), itens: [{ produto_id: produto.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade_contada: contada, ...extra }] }), 201);
const pedidoDeExclusao = (x, doc, extra = {}) => ({ empresa_id: x.e.id, versao: doc.versao, motivo: 'lançado por engano', operation_id: op(), ...extra });
const excluir = (x, tipo, doc, extra) => ok(chamar('POST', `/estoque/${tipo}/${doc.id}/excluir`, x.token, pedidoDeExclusao(x, doc, extra)));
const detalhe = (x, tipo, id) => ok(chamar('GET', `/estoque/${tipo}/${id}?empresa_id=${x.e.id}`, x.token));
const lixeira = async (x, token = x.token, filtro = '') => (await ok(chamar('GET', `/lixeira${filtro}`, token))).itens;
const itemDe = async (x, doc) => (await lixeira(x)).find((i) => i.registro_id === doc.id);
const pedirVolta = (item, token) => chamar('POST', `/lixeira/${item.id}/restaurar`, token);
const restaurar = async (x, doc) => ok(pedirVolta(await itemDe(x, doc), x.token));

/** O poço de cada produto no depósito: quantidade, valor e custo médio. */
const poco = async (x, produto, local = x.galpao) => {
  const camadas = await prisma().estoqueLoteNota.findMany({ where: { cliente_id: x.c, produto_id: produto.id, local_estoque_id: local.id, status: 'Disponivel' } });
  const quantidade = camadas.reduce((t, l) => t + Number(l.quantidade_disponivel), 0);
  const valor = camadas.reduce((t, l) => t + Number(l.quantidade_disponivel) * Number(l.custo_unitario), 0);
  const atual = Number((await prisma().produto.findUnique({ where: { id: produto.id } })).estoque_atual);
  return { quantidade, atual, valor: valor.toFixed(4), medio: quantidade ? (valor / quantidade).toFixed(4) : null };
};
/** Tudo o que uma restauração recusada não pode mudar. */
const foto = async (x) => {
  const w = { where: { cliente_id: x.c }, orderBy: { id: /** @type {const} */ ('asc') } };
  const p = prisma();
  return JSON.stringify([
    await p.entradaEstoque.findMany(w), await p.saidaEstoque.findMany(w), await p.estoqueLoteNota.findMany(w), await p.movimentacaoEstoque.findMany(w),
    await p.itemLixeira.findMany(w), await p.operacaoIdempotente.findMany(w), await p.produto.findMany({ ...w, select: { estoque_atual: true } }),
  ]);
};
const reconciliacaoLimpa = async (x) => assert.deepEqual((await ok(chamar('GET', `/estoque-fisico/reconciliacao?empresa_id=${x.e.id}`, x.token))).achados, []);

/** O documento sem o que é próprio de cada lançamento (ids, número, versão, horas e a exclusão). */
const conteudo = (doc) => {
  const fora = ['id', 'numero', 'status', 'versao', 'revisao', 'criada_em', 'confirmada_em', 'eventos', 'itens_historico', 'replay', 'recalculo', 'avisos', 'lancamento_gerado'];
  const limpo = Object.fromEntries(Object.entries(doc).filter(([k]) => !fora.includes(k) && !k.startsWith('excluida') && k !== 'motivo_exclusao'));
  const foraDoItem = ['id', 'estoque_lote_nota_id', 'movimentacao_estoque_id', 'movimentacao_estorno_id', 'revisao_inicio', 'revisao_fim'];
  return { ...limpo, itens: doc.itens.map((i) => Object.fromEntries(Object.entries(i).filter(([k]) => !foraDoItem.includes(k)))) };
};

const contaCom = async (x, extras) => {
  const { senha_hash } = await prisma().usuario.findUnique({ where: { id: x.adm.usuario.id } });
  const login = `op-${randomUUID().slice(0, 8)}`;
  await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash, papel_tenant: 'usuario' } });
  const linha = { modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false, ...extras };
  await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Op', modulos_permitidos: ['suporte-mapa'], permissoes_telas: [linha] } });
  return (await autenticarNoApp(app, { login, senha: x.adm.credenciais.senha })).corpo.token;
};

describe('D-PROD-730 — entrada de estoque', () => {
  /** Uma entrada com tudo o que ela pode ter. */
  const completa = (x) => entrar(x, [
    linhaDe(x, x.sal, '4', { unidade: 'SACO', custo_unitario: '50.12345678', desconto: { tipo: 'PERCENTUAL', percentual: '7.5' } }),
    linhaDe(x, x.ureia, '100', { custo_unitario: '3', acrescimo: { tipo: 'VALOR', valor: '12.3456' } }),
    linhaDe(x, x.ureia, '50', { custo_unitario: '0', custo_zero: true, local_estoque_id: x.barracao.id }),
    linhaDe(x, x.vacina, '10', { custo_unitario: '8.5', lote_fabricante: 'L-77', data_validade: '2028-03-31' }),
  ], {
    fornecedor_id: x.loja.id, documento_numero: 'NF-501', centro_custo_id: x.custo.id, centro_resultado_id: x.resultado.id, observacao: 'chegou de manhã',
    data_entrada: '2027-01-20', desconto_geral: { tipo: 'VALOR', valor: '10' }, acrescimo_geral: { tipo: 'PERCENTUAL', percentual: '1.25' },
    despesas: [
      { tipo: 'FRETE', valor: '80', fornecedor_id: x.frete.id, documento_numero: 'CT-9' },
      { tipo: 'OUTRA', descricao: 'balança', valor: '15.5', criterio: 'QUANTIDADE' },
    ],
  });

  test('excluir guarda na lixeira e tira do saldo; restaurar lança outra igual, campo a campo, com o saldo e o custo de antes', async () => {
    const x = await cenario();
    await entrada(x, x.ureia, '20', '5');
    const antes = await completa(x);
    const pocos = async () => [await poco(x, x.sal), await poco(x, x.ureia), await poco(x, x.ureia, x.barracao), await poco(x, x.vacina)];
    const saldo = await pocos();
    await excluir(x, 'entradas', antes);
    assert.deepEqual([(await poco(x, x.ureia)).atual, (await poco(x, x.sal)).atual, (await poco(x, x.vacina)).atual], [20, 0, 0]);

    const item = await itemDe(x, antes);
    assert.deepEqual([item.tipo, item.nome, item.empresa_id, item.como_volta, item.pode_restaurar, item.dias_restantes],
      ['EntradaEstoque', `Entrada ${antes.numero} · Agro Loja`, x.e.id, 'lancado_de_novo', true, 30]);

    const volta = await restaurar(x, antes);
    assert.deepEqual([volta.item.situacao, volta.avisos, volta.repetido], ['RESTAURADO', [], false]);
    const nova = await detalhe(x, 'entradas', volta.item.restaurado_como_id);
    assert.notEqual(nova.id, antes.id);
    assert.notEqual(nova.numero, antes.numero);
    assert.equal(nova.status, 'CONFIRMADA');
    assert.deepEqual(conteudo(nova), conteudo(antes));
    assert.deepEqual(await pocos(), saldo);
    const lote = await prisma().estoqueLoteNota.findUnique({ where: { id: nova.itens[3].estoque_lote_nota_id } });
    assert.deepEqual([lote.lote_fabricante, lote.data_validade.toISOString().slice(0, 10)], ['L-77', '2028-03-31']);
    assert.equal((await detalhe(x, 'entradas', antes.id)).status, 'EXCLUIDA', 'o excluído continua como histórico');
    assert.equal((await lixeira(x)).length, 0);
    await reconciliacaoLimpa(x);
  });

  test('repetir, em sequência ou ao mesmo tempo, não lança outra vez', async () => {
    const x = await cenario();
    const e = await entrada(x, x.ureia, '100', '2');
    await excluir(x, 'entradas', e);
    const item = await itemDe(x, e);
    const juntas = await Promise.all([1, 2, 3].map(() => pedirVolta(item, x.token)));
    const ids = new Set(juntas.map((r) => (assert.equal(r.statusCode, 200, r.body), r.json().item.restaurado_como_id)));
    const depois = await ok(pedirVolta(item, x.token));
    assert.equal(depois.repetido, true);
    ids.add(depois.item.restaurado_como_id);
    assert.equal(ids.size, 1);
    assert.equal(await prisma().entradaEstoque.count({ where: { cliente_id: x.c } }), 2);
    assert.equal((await poco(x, x.ureia)).atual, 100);
  });

  test('restauração interrompida depois de lançar: a seguinte conclui com o mesmo documento, mesmo se o cadastro mudou', async () => {
    const x = await cenario();
    const e = await entrada(x, x.sal, '4', '50', { unidade: 'SACO' });
    await excluir(x, 'entradas', e);
    const { item } = await restaurar(x, e);
    await prisma().itemLixeira.update({ where: { id: item.id }, data: { situacao: 'NA_LIXEIRA', restaurado_em: null, restaurado_por_id: null, restaurado_como_id: null } });
    await prisma().produtoUnidadeConversao.updateMany({ where: { produto_id: x.sal.id }, data: { fator: '30' } });
    const outra = await ok(pedirVolta(item, x.token));
    assert.equal(outra.item.restaurado_como_id, item.restaurado_como_id);
    assert.equal(await prisma().entradaEstoque.count({ where: { cliente_id: x.c } }), 2);
  });

  test('editar (observação, itens ou despesas) não manda nada para a lixeira; o que volta é a última versão', async () => {
    const x = await cenario();
    const e = await entrada(x, x.ureia, '100', '2');
    const editar = (doc, extra) => ok(chamar('PATCH', `/estoque/entradas/${doc.id}`, x.token, { empresa_id: x.e.id, versao: doc.versao, motivo_edicao: 'acerto', ...extra }));
    let doc = await editar(e, corpoEntrada(x, [linhaDe(x, x.ureia, '80', { custo_unitario: '2.5' }), linhaDe(x, x.sal, '10', { custo_unitario: '1' })]));
    doc = await editar(doc, { observacao: 'conferida' });
    doc = await ok(chamar('POST', `/estoque/entradas/${doc.id}/despesas`, x.token, pedidoDeExclusao(x, doc, { despesas: [{ tipo: 'FRETE', valor: '21' }] })));
    assert.equal((await lixeira(x)).length, 0);
    assert.equal(await prisma().itemLixeira.count({ where: { cliente_id: x.c } }), 0);

    await excluir(x, 'entradas', doc);
    const volta = await restaurar(x, doc);
    assert.deepEqual(volta.avisos, []);
    assert.deepEqual(conteudo(await detalhe(x, 'entradas', volta.item.restaurado_como_id)), conteudo(doc));
    assert.deepEqual([(await poco(x, x.ureia)).atual, (await poco(x, x.sal)).atual], [80, 10]);
  });

  test('exclusão recusada não deixa nada na lixeira; repetir a exclusão não cria outro item', async () => {
    const x = await cenario();
    const e = await entrada(x, x.ureia, '100', '2');
    await recusa(chamar('POST', `/estoque/entradas/${e.id}/excluir`, x.token, pedidoDeExclusao(x, e, { versao: 9 })), 409, 'ENTRADA_ESTOQUE_VERSAO_CONFLITO');
    await sair(x, [linhaDe(x, x.ureia, '30')]);
    await recusa(chamar('POST', `/estoque/entradas/${e.id}/excluir`, x.token, pedidoDeExclusao(x, e)), 409, 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR');
    assert.equal(await prisma().itemLixeira.count({ where: { cliente_id: x.c } }), 0);
    const outra = await entrada(x, x.ureia, '50', '2');
    const pedido = pedidoDeExclusao(x, outra);
    for (let i = 0; i < 2; i += 1) await ok(chamar('POST', `/estoque/entradas/${outra.id}/excluir`, x.token, pedido));
    assert.equal(await prisma().itemLixeira.count({ where: { cliente_id: x.c } }), 1);
  });

  test('com movimento depois, volta com aviso de que o custo médio pode mudar', async () => {
    const x = await cenario();
    await entrada(x, x.ureia, '100', '2');
    const e = await entrada(x, x.ureia, '100', '4');
    await excluir(x, 'entradas', e);
    await sair(x, [linhaDe(x, x.ureia, '50')]);
    const volta = await restaurar(x, e);
    assert.equal(volta.avisos.length, 1, JSON.stringify(volta.avisos));
    assert.match(volta.avisos[0], /^Ureia teve outros movimentos em Galpão depois/);
    assert.deepEqual(conteudo(await detalhe(x, 'entradas', volta.item.restaurado_como_id)), conteudo(e));
    assert.equal((await poco(x, x.ureia)).atual, 150);
    await reconciliacaoLimpa(x);
  });

  test('a conversão da unidade mudou: volta a mesma quantidade e o mesmo valor no estoque, com aviso', async () => {
    const x = await cenario();
    const e = await entrada(x, x.sal, '4', '50', { unidade: 'SACO' });
    const antes = await poco(x, x.sal);
    await excluir(x, 'entradas', e);
    await prisma().produtoUnidadeConversao.updateMany({ where: { produto_id: x.sal.id }, data: { fator: '30' } });
    const volta = await restaurar(x, e);
    assert.deepEqual(volta.avisos, ['Sal mineral voltou como 100 KG (eram 4 SACO): a conversão da unidade mudou no cadastro do produto.']);
    assert.deepEqual(await poco(x, x.sal), antes);
  });

  test('a recusa do módulo sobe com a mensagem dele: documento já lançado e motivo desativado; nada gravado', async () => {
    const x = await cenario();
    const nota = { fornecedor_id: x.loja.id, documento_numero: 'NF-7' };
    const e = await entrar(x, [linhaDe(x, x.ureia, '10', { custo_unitario: '2' })], nota);
    await excluir(x, 'entradas', e);
    const outra = await entrar(x, [linhaDe(x, x.ureia, '10', { custo_unitario: '2' })], nota);
    const item = await itemDe(x, e);
    let antes = await foto(x);
    const b = await recusa(pedirVolta(item, x.token), 409, 'ENTRADA_ESTOQUE_DOCUMENTO_CONFLITANTE', 'documento_duplicado');
    assert.match(b.message, /já existe uma entrada confirmada com este documento/);
    assert.equal(await foto(x), antes);
    await excluir(x, 'entradas', outra);
    await ok(chamar('PATCH', `/estoque/motivos-entrada/${x.compra}`, x.token, { ativo: false }));
    antes = await foto(x);
    const r = await pedirVolta(item, x.token);
    assert.equal(r.statusCode, 422, r.body);
    assert.equal(await foto(x), antes);
    await ok(chamar('PATCH', `/estoque/motivos-entrada/${x.compra}`, x.token, { ativo: true }));
    await ok(pedirVolta(item, x.token));
  });
});

describe('D-PROD-730 — saída de estoque', () => {
  test('excluir devolve ao saldo; restaurar baixa de novo pelo mesmo custo médio, documento igual', async () => {
    const x = await cenario();
    await entrada(x, x.ureia, '100', '2');
    await entrada(x, x.ureia, '100', '4');
    await entrada(x, x.sal, '10', '30', { unidade: 'SACO' });
    const s = await sair(x, [linhaDe(x, x.ureia, '30'), linhaDe(x, x.sal, '2', { unidade: 'SACO' }), linhaDe(x, x.ureia, '15.5')],
      { data_saida: '2027-06-14', documento_numero: 'REQ-1', centro_custo_id: x.custo.id, centro_resultado_id: x.resultado.id, observacao: 'molhou' });
    const pocos = [await poco(x, x.ureia), await poco(x, x.sal)];
    await excluir(x, 'saidas', s);
    assert.deepEqual([(await poco(x, x.ureia)).atual, (await poco(x, x.sal)).atual], [200, 250]);
    assert.equal((await itemDe(x, s)).nome, `Saída ${s.numero} · Perda`);
    const volta = await restaurar(x, s);
    assert.deepEqual(volta.avisos, []);
    const nova = await detalhe(x, 'saidas', volta.item.restaurado_como_id);
    assert.notEqual(nova.numero, s.numero);
    assert.deepEqual(conteudo(nova), conteudo(s));
    assert.equal(nova.itens[0].custo_unitario, '3.0000');
    assert.deepEqual([await poco(x, x.ureia), await poco(x, x.sal)], pocos);
    assert.equal((await ok(pedirVolta(volta.item, x.token))).repetido, true);
    assert.equal(await prisma().saidaEstoque.count({ where: { cliente_id: x.c } }), 2);
    await reconciliacaoLimpa(x);
  });

  test('o custo médio mudou nesse meio-tempo: volta pelo de hoje, com aviso', async () => {
    const x = await cenario();
    await entrada(x, x.ureia, '100', '2');
    const s = await sair(x, [linhaDe(x, x.ureia, '30')]);
    await excluir(x, 'saidas', s);
    await entrada(x, x.ureia, '100', '4.5');
    const volta = await restaurar(x, s);
    assert.equal(volta.avisos[0], 'O custo de Ureia voltou como 3,25 por KG (era 2).');
    assert.match(volta.avisos[1], /custo médio pode não voltar/);
  });

  test('sem saldo: 422 do módulo, nada gravado e o item continua na lixeira; com saldo de novo, volta', async () => {
    const x = await cenario();
    await entrada(x, x.ureia, '100', '2');
    const s = await sair(x, [linhaDe(x, x.ureia, '10'), linhaDe(x, x.ureia, '80')]);
    await excluir(x, 'saidas', s);
    const outra = await sair(x, [linhaDe(x, x.ureia, '50')]);
    const item = await itemDe(x, s);
    const antes = await foto(x);
    await recusa(pedirVolta(item, x.token), 422, 'ESTOQUE_SALDO_INSUFICIENTE');
    assert.equal(await foto(x), antes);
    assert.equal((await itemDe(x, s)).pode_restaurar, true);
    await excluir(x, 'saidas', outra);
    await ok(pedirVolta(item, x.token));
    assert.equal((await poco(x, x.ureia)).atual, 10);
  });

  test('produto com lote: volta dos mesmos lotes escolhidos; lote que saiu com a entrada recusa, e serve de novo quando ela volta', async () => {
    const x = await cenario();
    await entrada(x, x.vacina, '50', '6', { lote_fabricante: 'B', data_validade: '2027-08-01' });
    const a = await entrada(x, x.vacina, '100', '4', { lote_fabricante: 'A', data_validade: '2027-12-31' });
    const lotes = [{ estoque_lote_nota_id: a.itens[0].estoque_lote_nota_id, quantidade: '20' }];
    const s = await sair(x, [linhaDe(x, x.vacina, '20', { lotes })]);
    const consumidos = async (doc) => (await prisma().movimentacaoEstoque.findUnique({ where: { id: doc.itens[0].movimentacao_estoque_id } })).lotes_consumidos;
    await excluir(x, 'saidas', s);
    let volta = await restaurar(x, s);
    assert.deepEqual(volta.avisos, []);
    const nova = await detalhe(x, 'saidas', volta.item.restaurado_como_id);
    assert.deepEqual(conteudo(nova), conteudo(s));
    assert.deepEqual(await consumidos(nova), await consumidos(s));

    await excluir(x, 'saidas', nova);
    await excluir(x, 'entradas', a);
    const item = await itemDe(x, nova);
    const antes = await foto(x);
    await recusa(pedirVolta(item, x.token), 422, 'ESTOQUE_LOTE_INVALIDO', 'lote_indisponivel');
    assert.equal(await foto(x), antes);
    const entradaNova = await detalhe(x, 'entradas', (await restaurar(x, a)).item.restaurado_como_id);
    volta = await ok(pedirVolta(item, x.token));
    assert.deepEqual(volta.avisos, []);
    assert.equal((await consumidos(await detalhe(x, 'saidas', volta.item.restaurado_como_id)))[0].lote_id, entradaNova.itens[0].estoque_lote_nota_id);
    await reconciliacaoLimpa(x);
  });

  test('editar não manda nada para a lixeira; o que volta é a última versão', async () => {
    const x = await cenario();
    await entrada(x, x.ureia, '100', '2');
    const s = await sair(x, [linhaDe(x, x.ureia, '30')]);
    const doc = await ok(chamar('PATCH', `/estoque/saidas/${s.id}`, x.token, { ...corpoSaida(x, [linhaDe(x, x.ureia, '25')]), versao: s.versao, motivo_edicao: 'acerto' }));
    assert.equal(await prisma().itemLixeira.count({ where: { cliente_id: x.c } }), 0);
    await excluir(x, 'saidas', doc);
    const volta = await restaurar(x, doc);
    assert.deepEqual(volta.avisos, []);
    assert.deepEqual(conteudo(await detalhe(x, 'saidas', volta.item.restaurado_como_id)), conteudo(doc));
    assert.equal((await poco(x, x.ureia)).atual, 75);
  });
});

describe('D-PROD-730 — ajuste e permissões', () => {
  test('o ajuste aparece na lixeira sem volta: 409 LIXEIRA_SEM_VOLTA e nada muda', async () => {
    const x = await cenario();
    await entrada(x, x.ureia, '100', '2');
    const a = await ajustar(x, x.ureia, '90');
    await excluir(x, 'ajustes', a);
    const item = await itemDe(x, a);
    assert.deepEqual([item.tipo, item.nome, item.empresa_id, item.como_volta, item.pode_restaurar], ['AjusteEstoque', `Ajuste ${a.numero} · Ureia`, x.e.id, 'sem_volta', false]);
    assert.match(item.porque_nao_volta, /nova contagem/);
    const antes = await foto(x);
    await recusa(pedirVolta(item, x.token), 409, 'LIXEIRA_SEM_VOLTA');
    assert.equal(await foto(x), antes);
    assert.equal((await poco(x, x.ureia)).atual, 100);
  });

  test('cada um vê e restaura só o que pode excluir; sem nenhuma ação, 403; outra organização, 404', async () => {
    const x = await cenario();
    const e = await entrada(x, x.ureia, '100', '2');
    const s = await sair(x, [linhaDe(x, x.ureia, '10')]);
    await excluir(x, 'saidas', s);
    await excluir(x, 'entradas', e);
    const daEntrada = await itemDe(x, e);
    const daSaida = await itemDe(x, s);

    const soVe = await contaCom(x, {});
    assert.equal((await chamar('GET', '/lixeira', soVe)).statusCode, 403);
    assert.equal((await pedirVolta(daEntrada, soVe)).statusCode, 403);
    const soSaida = await contaCom(x, { saida: true });
    assert.deepEqual((await lixeira(x, soSaida)).map((i) => i.tipo), ['SaidaEstoque']);
    assert.equal((await pedirVolta(daEntrada, soSaida)).statusCode, 403);

    const y = await cenario();
    assert.equal((await lixeira(y)).length, 0);
    await recusa(pedirVolta(daEntrada, y.token), 404, 'LIXEIRA_ITEM_NOT_FOUND');
    assert.equal(await prisma().entradaEstoque.count({ where: { cliente_id: x.c } }), 1);

    const soEntrada = await contaCom(x, { entrada: true });
    await ok(pedirVolta(daEntrada, soEntrada));
    await ok(pedirVolta(daSaida, soSaida));
    assert.equal((await poco(x, x.ureia)).atual, 90);
  });
});
