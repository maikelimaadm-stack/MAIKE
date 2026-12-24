/**
 * Conferência dos relatórios e dos indicadores contra as telas oficiais, com PostgreSQL de verdade e pelas rotas reais: os mesmos
 * lançamentos, com correção, exclusão, estorno e virada de dia, têm de dar o mesmo número nos dois lados. "Hoje" = 2027-06-15.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { corpoAbastecimento, montarAbastecimento } from './patrimonioP1AbastecimentoCenario.mjs';
import { somarUa } from '../src/shared/pecuaria/unidadeAnimal.js';
import { acoes, docCom, docSem, montarTenant, opId, prisma } from './gestaoP3Cenario.mjs';

const ligadoAntes = process.env.MAK_STUDIO_LIGADO_PARA;
let app; let A; let s;
before(async () => {
  process.env.MAK_STUDIO_LIGADO_PARA = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  A = acoes(app);
  s = await montarTenant(app, { fuso: 'America/Cuiaba' });
});
after(async () => {
  if (ligadoAntes === undefined) delete process.env.MAK_STUDIO_LIGADO_PARA; else process.env.MAK_STUDIO_LIGADO_PARA = ligadoAntes;
  await limparBanco();
  await app.close();
  await encerrar();
});

const n4 = (v) => Number(Number(v).toFixed(4));
const somar = (lista, campo) => n4(lista.reduce((t, l) => t + Number(l[campo] ?? 0), 0));
const ANO = { tipo: 'intervalo', de: '2027-01-01', ate: '2027-12-31' };
const get = (url, x = s) => A.ok(A.req('GET', url, x.token));
const post = (url, corpo, status = 200, x = s) => A.ok(A.req('POST', url, x.token, { operation_id: opId(), ...corpo }), status);
/** O relatório pela rota; `lista` traz os campos de cada registro. */
const gerar = (fonte, extra, x = s) => A.ok(A.req('POST', '/plataforma/relatorios/gerar', x.token, { empresa_id: x.e1.id, por_pagina: 200, documento: { ...relatorioVazio('Confere'), fonte, ...extra } }));
const lista = async (fonte, campos, extra = {}, x = s) => (await gerar(fonte, { colunas: campos.map((campo) => ({ id: campo, campo })), ...extra }, x)).linhas.map((l) => l.valores);
const indicadores = async (ids, q = {}, x = s) => Object.fromEntries((await get(`/plataforma/indicadores/valores?${new URLSearchParams({ empresa_id: x.e1.id, ids: ids.join(','), ...q })}`, x)).indicadores.map((i) => [i.id.split('.')[1], i.valor === null ? null : Number(i.valor)]));

describe('financeiro', () => {
  const E = () => s.e1;
  const excluir = (d) => post(`/operacoes-financeiras/${d.id}/excluir`, { empresa_id: E().id, versao: d.versao, motivo: 'lançado errado' });
  const retificar = (d, doc) => post(`/operacoes-financeiras/${d.id}/retificar`, { ...doc, versao: d.versao, motivo: 'corrigir' });
  /** O que as telas mostram: a lista de lançamentos e o detalhe de cada confirmado. */
  const telas = async () => {
    const { items } = await get(`/operacoes-financeiras?empresa_id=${E().id}&limit=100`);
    const vivos = items.filter((i) => i.status === 'CONFIRMADO');
    return { vivos, detalhes: await Promise.all(vivos.map((i) => A.detalhe(s.token, i.id, E().id))) };
  };
  const conferir = async (quando) => {
    const { vivos, detalhes } = await telas();
    const de = (direcao, l) => l.filter((i) => i.direcao === direcao);
    const titulos = await lista('financeiro.titulos', ['direcao', 'valor', 'liquidado', 'saldo', 'situacao'], { periodo: ANO });
    const baixas = await lista('financeiro.baixas', ['direcao', 'valor'], { periodo: ANO });
    const partes = await lista('financeiro.por_natureza', ['direcao', 'valor', 'centro_custo'], { periodo: ANO });
    const itens = await lista('financeiro.itens', ['direcao', 'valor', 'quantidade'], { periodo: ANO });
    const i = await indicadores(['financeiro.a_pagar', 'financeiro.a_receber', 'financeiro.pago', 'financeiro.recebido'], { periodo: 'intervalo', de: ANO.de, ate: ANO.ate });
    for (const [direcao, lado, compra, aberto, feito] of [['PAGAR', 'GASTO', 'COMPRA', i.a_pagar, i.pago], ['RECEBER', 'RECEITA', 'VENDA', i.a_receber, i.recebido]]) {
      const [daLista, doDetalhe] = [de(direcao, vivos), de(direcao, detalhes)];
      const total = somar(daLista, 'valor_total');
      const baixado = somar(doDetalhe.flatMap((d) => d.titulos.flatMap((t) => t.liquidacoes.filter((l) => l.tipo === 'LIQUIDACAO' && !l.estornada))), 'valor');
      assert.deepEqual(
        { titulos: somar(de(direcao, titulos), 'valor'), saldo: somar(de(direcao, titulos), 'saldo'), aberto, baixas: somar(de(direcao, baixas), 'valor'), feito, partes: somar(de(lado, partes), 'valor'), itens: somar(de(compra, itens), 'valor') },
        { titulos: total, saldo: somar(daLista, 'saldo_aberto'), aberto: somar(daLista, 'saldo_aberto'), baixas: baixado, feito: baixado, partes: total, itens: somar(doDetalhe.flatMap((d) => d.itens), 'valor_liquido') },
        `${quando}, ${direcao}`,
      );
    }
    return { partes, titulos };
  };

  test('parcelado em três centros de custo, baixa parcial, estorno, correção, exclusão e volta da lixeira', async () => {
    const tresCentros = {
      condicao: 'PARCELADO', valor_bruto: '1000.00', valor_desconto: '100.00', valor_acrescimo: '17.35', rateio_modo: 'PERCENTUAL',
      rateios: [{ natureza_id: E().desp.id, centro_custo_id: E().cc.id, percentual: '33.333333' }, { natureza_id: E().desp2.id, centro_custo_id: E().cc2.id, percentual: '33.333333' }, { natureza_id: E().desp3.id, percentual: '33.333334' }],
      parcelas: [['2027-06-14', '305.78'], ['2027-06-15', '305.78'], ['2027-07-31', '305.79']].map(([vencimento, valor]) => ({ vencimento, valor })),
    };
    const conta = await A.criarConfirmar(s.token, docSem(E(), tresCentros));
    const venda = await A.criarConfirmar(s.token, docSem(E(), { direcao: 'RECEBER', valor_bruto: '900.10' }));
    await A.criar(s.token, docSem(E(), { valor_bruto: '77.00' }));
    await conferir('confirmado');

    const [p1, p2] = conta.titulos;
    const baixar = async (t, valor, data) => A.ok(A.liquidarReq(s.token, t.id, E().id, { valor, data }), 201);
    await baixar(p1, '100.10', '2027-06-01');
    await baixar(p1, '205.68', '2027-06-15');
    await baixar(p2, '50.00', '2027-05-31');
    await baixar(venda.titulos[0], '300.03', '2027-06-14');
    await conferir('com baixas');
    const abertos = async () => indicadores(['financeiro.a_pagar_vencido', 'financeiro.a_pagar_no_periodo', 'financeiro.pago']);
    // A de 14/06 está quitada, a de 15/06 vence hoje: nada vencido; no mês falta a parte da segunda; em maio foram 50.
    assert.deepEqual(await abertos(), { a_pagar_vencido: 0, a_pagar_no_periodo: 255.78, pago: 305.78 });

    const doDetalhe = (await A.detalhe(s.token, conta.id, E().id)).titulos[0].liquidacoes.find((l) => l.valor === '205.68');
    await A.ok(A.estornarReq(s.token, doDetalhe.id, E().id), 201);
    await conferir('baixa estornada');
    assert.deepEqual(await abertos(), { a_pagar_vencido: 205.68, a_pagar_no_periodo: 461.46, pago: 100.1 });

    // Corrigir a conta sem baixa: o valor antigo não pode ficar ao lado do novo.
    const outra = await A.criarConfirmar(s.token, docSem(E(), { valor_bruto: '500.00' }));
    const corrigida = await retificar(outra, docSem(E(), { valor_bruto: '650.55', rateios: [{ natureza_id: E().desp2.id, centro_custo_id: E().cc.id, valor: '650.55' }] }));
    await conferir('corrigida');
    await excluir(await A.detalhe(s.token, corrigida.id, E().id));
    await conferir('excluída');
    const item = (await get('/lixeira')).itens.find((x) => x.tipo.startsWith('OperacaoFinanceira'));
    await A.ok(A.req('POST', `/lixeira/${item.id}/restaurar`, s.token));
    const { partes } = await conferir('de volta da lixeira');
    assert.equal(somar(partes.filter((x) => x.direcao === 'GASTO'), 'valor'), 1567.9);
    const cancelada = await A.criarConfirmar(s.token, docSem(E(), { valor_bruto: '66.00' }));
    await A.ok(A.cancelarReq(s.token, cancelada.id, E().id));
    await conferir('cancelada');
  });

  test('dividido por item, corrigido para um rateio só', async () => {
    const servico = (descricao, valor_unitario, natureza_id, centro_custo_id) => ({ tipo_item: 'SERVICO', unidade: 'UN', quantidade: '3', valor_unitario, descricao, rateios: [{ natureza_id, centro_custo_id, percentual: '70' }, { natureza_id: E().desp3.id, percentual: '30' }] });
    const doc = {
      ...docSem(E()), conteudo: 'COM_PRODUTOS', valor_bruto: undefined, rateio_modo: 'PERCENTUAL', rateio_escopo: 'POR_ITEM', rateios: [],
      itens: [servico('FRETE', '33.33', E().desp2.id, E().cc.id), servico('ENERGIA', '10.01', E().desp3.id, E().cc2.id)], parcelas: [{ vencimento: '2027-07-10', valor: '130.02' }],
    };
    const conta = await A.criarConfirmar(s.token, doc);
    await conferir('por item');
    const geral = { ...doc, rateio_escopo: 'GERAL', rateios: [{ natureza_id: E().desp.id, percentual: '100' }], itens: doc.itens.map((i) => ({ ...i, rateios: undefined })) };
    await retificar(conta, geral);
    await conferir('de volta ao geral');
  });

  test('compra de vários itens com desconto na linha, frete no documento e fora dele, corrigida; venda de vários lotes', async () => {
    const compra = (quantidade, extra = {}) => {
      const d = docCom(E(), s.local, [{ produto: E().sal, quantidade, valor_unitario: '2.333333' }, { produto: E().racao, unidade: 'SACO', quantidade: '10', valor_unitario: '61.90' }, { produto: E().milho, quantidade: '333', valor_unitario: '0.97', local: s.local2 }], extra);
      d.itens[0].desconto = { tipo: 'PERCENTUAL', percentual: '7.5' };
      d.itens[1].acrescimo = { tipo: 'VALOR', valor: '3.01' };
      return { ...d, valor_desconto: '11.11', despesas: [{ tipo: 'FRETE', valor: '120.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' }, { tipo: 'DESCARGA', valor: '55.55', criterio: 'VALOR', cobranca: 'FORA_DO_DOCUMENTO' }] };
    };
    const lancar = async (d) => {
      const r = await A.req('POST', '/operacoes-financeiras', s.token, { ...d, operation_id: opId() });
      if (r.statusCode === 201) return A.confirmar(s.token, r.json(), E().id);
      throw new Error(r.body);
    };
    const comTotal = (d, valor) => ({ ...d, parcelas: [{ vencimento: '2027-07-10', valor }] });
    const feita = await lancar(comTotal(compra('100'), '1269.74'));
    await conferir('compra');
    await retificar(feita, comTotal(compra('120'), '1312.91'));
    await conferir('compra corrigida');
    await lancar(docCom(E(), s.local, [{ produto: E().sal, quantidade: '30', valor_unitario: '4.10' }], { direcao: 'RECEBER' }));
    await conferir('venda');
    await conferirEstoque('compra corrigida e venda', s);
  });

  test('parceiro, produto e depósito que mudaram de nome continuam um só, com o nome de hoje', async () => {
    const [{ parceiro_id }] = await prisma().operacaoFinanceira.findMany({ where: { cliente_id: s.c, empresa_id: E().id, status: 'CONFIRMADO' }, select: { parceiro_id: true }, take: 1 });
    const { nome: velho } = await prisma().fornecedor.findUnique({ where: { id: parceiro_id } });
    await prisma().fornecedor.update({ where: { id: parceiro_id }, data: { nome: 'AGRO NOVA' } });
    await prisma().produto.update({ where: { id: E().sal.id }, data: { nome_produto: 'SAL PROTEINADO' } });
    await prisma().localEstoque.update({ where: { id: s.local.id }, data: { nome: 'GALPAO NOVO' } });
    await A.criarConfirmar(s.token, docSem(E(), { valor_bruto: '80.00' }));
    const nomes = async (fonte, campo) => [...new Set((await lista(fonte, [campo], { periodo: ANO })).map((l) => l[campo]))];
    for (const f of ['financeiro.titulos', 'financeiro.baixas', 'financeiro.itens', 'financeiro.por_natureza']) {
      const quais = await nomes(f, 'parceiro');
      assert.deepEqual([quais.includes('AGRO NOVA'), quais.includes(velho)], [true, false], `${f}: ${quais}`);
    }
    const itens = await nomes('financeiro.itens', 'item');
    assert.deepEqual([itens.includes('SAL PROTEINADO'), itens.includes('FRETE'), itens.some((i) => i.startsWith('SAL') && i !== 'SAL PROTEINADO')], [true, true, false], String(itens));
    assert.ok((await nomes('financeiro.itens', 'local')).includes('GALPAO NOVO'));
  });
});

/** Todas as páginas de uma lista por cursor. */
const paginas = async (url, x = s) => {
  const tudo = [];
  for (let cursor = ''; ;) {
    const p = await get(`${url}&limit=100${cursor}`, x);
    tudo.push(...p.items);
    if (!p.next_cursor) return tudo;
    cursor = `&cursor=${encodeURIComponent(p.next_cursor)}`;
  }
};
/** `{ chave: [soma de cada campo] }`, para comparar dois lados pelo mesmo nome. */
const porChave = (linhas, chave, ...campos) => {
  const r = {};
  for (const l of linhas) { const c = chave(l); r[c] ??= campos.map(() => 0); campos.forEach((x, i) => { r[c][i] = n4(r[c][i] + Number(l[x] ?? 0)); }); }
  return Object.fromEntries(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)));
};

/** Os movimentos, o saldo por depósito e o valor em estoque das telas do Estoque. */
const conferirEstoque = async (quando, x) => {
  const movs = await paginas(`/estoque/movimentos?empresa_id=${x.e1.id}`, x);
  const fonte = await lista('estoque.movimentos', ['data', 'produto', 'categoria', 'tipo', 'quantidade', 'unidade', 'valor'], { periodo: ANO }, x);
  const daTela = porChave(movs, (m) => `${m.data}|${m.produto_nome}|${m.produto_categoria}|${m.tipo}|${m.unidade}`, 'quantidade', 'valor_total');
  assert.deepEqual(porChave(fonte, (l) => `${l.data}|${l.produto}|${l.categoria}|${l.tipo}|${l.unidade}`, 'quantidade', 'valor'), daTela, `${quando}: movimentos`);
  const saldos = await paginas(`/estoque/saldo?empresa_id=${x.e1.id}`, x);
  const grupos = (await gerar('estoque.camadas', { grupos: ['produto', 'categoria', 'local', 'unidade'].map((campo) => ({ campo })), colunas: [{ id: 'saldo', conta: 'soma', campo: 'quantidade' }, { id: 'valor', conta: 'soma', campo: 'valor' }] }, x)).linhas.map((l) => l.valores);
  const esperado = porChave(saldos, (i) => `${i.produto_nome}|${i.categoria}|${i.local_estoque_nome}|${i.unidade}`, 'quantidade', 'valor');
  assert.deepEqual(porChave(grupos, (l) => `${l.produto}|${l.categoria ?? 'Sem categoria'}|${l.local}|${l.unidade}`, 'saldo', 'valor'), esperado, `${quando}: saldo`);
  assert.equal(grupos.length, saldos.length, `${quando}: uma linha para cada produto em cada depósito`);
  const relatorio = await get(`/estoque/relatorio/estoque-atual?empresa_id=${x.e1.id}`, x);
  assert.equal((await indicadores(['estoque.valor'], {}, x)).valor, Number(Number(relatorio.total.valor).toFixed(2)), `${quando}: valor em estoque`);
  // O cadastro do produto guarda o saldo dele à parte: tem de ser a soma dos depósitos.
  const produtos = await lista('cadastros.produtos', ['nome', 'saldo'], {}, x);
  assert.deepEqual(porChave(produtos.filter((p) => Number(p.saldo) !== 0), (p) => p.nome, 'saldo'), porChave(saldos, (i) => i.produto_nome, 'quantidade'), `${quando}: saldo no cadastro`);
  return { movs, saldos };
};

describe('estoque', () => {
  let x; let sal; let racao; let vacina; let compra; let perda;
  const linha = (produto, quantidade, extra = {}) => ({ produto_id: produto.id, local_estoque_id: x.local.id, unidade: 'KG', quantidade, ...extra });
  const entrar = (data_entrada, itens, extra = {}) => post('/estoque/entradas', { empresa_id: x.e1.id, motivo_id: compra, data_entrada, itens, ...extra }, 201, x);
  const sair = (data_saida, itens) => post('/estoque/saidas', { empresa_id: x.e1.id, motivo_id: perda, data_saida, itens }, 201, x);
  const excluir = (tipo, d) => post(`/estoque/${tipo}/${d.id}/excluir`, { empresa_id: x.e1.id, versao: d.versao, motivo: 'engano' }, 200, x);
  const conferir = (quando) => conferirEstoque(quando, x);
  before(async () => {
    x = await montarTenant(app, { fuso: 'America/Cuiaba' });
    ({ sal, racao } = x.e1);
    vacina = await prisma().produto.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, numero_produto: '901', nome_produto: 'VACINA', unidade_principal_estoque: 'L', controla_lote: true, controla_validade: true } });
    compra = (await get('/estoque/motivos-entrada', x)).items.find((m) => m.nome === 'Compra').id;
    perda = (await get('/estoque/motivos-saida', x)).items.find((m) => m.nome === 'Perda').id;
  });

  test('entrada com frete, saída de vários lotes, transferência, ajuste, correção, exclusão, volta da lixeira', async () => {
    const lote = (quantidade, lote_fabricante, data_validade, custo_unitario) => linha(vacina, quantidade, { unidade: 'L', lote_fabricante, data_validade, custo_unitario });
    await entrar('2027-05-31', [linha(sal, '100', { custo_unitario: '2.123456' }), lote('10', 'A', '2027-06-14', '8.5'), lote('7', 'B', '2027-06-15', '9.1')], { despesas: [{ tipo: 'FRETE', valor: '33.33', criterio: 'VALOR' }] });
    await entrar('2027-06-01', [linha(sal, '77.7777', { custo_unitario: '3.99' })]);
    const segunda = await entrar('2027-06-01', [linha(racao, '4', { unidade: 'SACO', custo_unitario: '61.9' })]);
    await conferir('entradas');
    assert.equal((await indicadores(['estoque.vencidos'], {}, x)).vencidos, 1, 'o que vence hoje ainda não venceu');
    const saida = await sair('2027-06-10', [linha(vacina, '12', { unidade: 'L' }), linha(sal, '120.5')]);
    await conferir('saída');
    await post('/movimentacoes-estoque/comandos/transferencia-locais', { empresa_id: x.e1.id, produto_id: sal.id, local_origem_id: x.local.id, local_destino_id: x.local2.id, quantidade: 20.25, data_movimentacao: '2027-06-12' }, 201, x);
    const { movs } = await conferir('transferência');
    const enviada = movs.find((m) => m.tipo_detalhado === 'transferencia_enviada');
    await post(`/movimentacoes-estoque/${enviada.id}/cancelar-transferencia`, { empresa_id: x.e1.id, motivo: 'engano' }, 200, x);
    await conferir('transferência desfeita');
    await excluir('saidas', saida);
    await conferir('saída excluída');
    const item = (await get('/lixeira', x)).itens.find((i) => i.registro_id === saida.id);
    await A.ok(A.req('POST', `/lixeira/${item.id}/restaurar`, x.token));
    await conferir('saída de volta');
    const d = await get(`/estoque/entradas/${segunda.id}?empresa_id=${x.e1.id}`, x);
    const itens = [linha(racao, '6', { unidade: 'SACO', custo_unitario: '61.9' })];
    await A.ok(A.req('PATCH', `/estoque/entradas/${segunda.id}`, x.token, { empresa_id: x.e1.id, operation_id: opId(), versao: d.versao, motivo_edicao: 'eram seis', motivo_id: compra, data_entrada: '2027-06-01', itens }));
    await conferir('entrada corrigida');
    const contagem = await post('/estoque/ajustes', { empresa_id: x.e1.id, itens: [{ produto_id: sal.id, local_estoque_id: x.local.id, unidade: 'KG', quantidade_contada: '30' }] }, 201, x);
    await conferir('contagem');
    await excluir('ajustes', contagem);
    await conferir('contagem excluída');
  });

  test('o produto e o depósito que mudaram de nome continuam um só, com o nome de hoje, como nas telas', async () => {
    await A.ok(A.req('PATCH', `/produtos/${sal.id}`, x.token, { nome_produto: 'SAL PROTEINADO', categoria: 'NUTRICAO' }));
    await A.ok(A.req('PATCH', `/locais-estoque/${x.local.id}`, x.token, { nome: 'GALPAO NOVO' }));
    await entrar('2027-06-15', [linha(sal, '5', { custo_unitario: '4' })]);
    await conferir('com nome novo');
  });
});

describe('máquinas e atividades', () => {
  let x; let pasto; let tipo; let joao;
  const P = () => prisma();
  const criar = (url, corpo) => A.ok(A.req('POST', url, x.token, corpo), 201);
  before(async () => {
    x = await montarAbastecimento(app);
    const daFazenda = { cliente_id: x.c, empresa_id: x.e1.id };
    const setor = await P().setor.create({ data: { ...daFazenda, numero_setor: 'ST-1', nome: 'SEDE' } });
    pasto = await P().areaPastagem.create({ data: { ...daFazenda, setor_id: setor.id, setor_nome: 'SEDE', numero_area: 'PT-1', nome: 'PASTO 3', tamanho_hectares: 60, tipo_cultura: 'Pastagem' } });
    const grupo = await criar('/grupos-atividade', { nome_grupo: 'Trato' });
    tipo = await criar('/tipos-atividade', { nome: 'Adubação', grupo_atividade_id: grupo.id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto: true, pede_maquina: true, pede_mao_de_obra: true });
    await P().bemPatrimonial.update({ where: { id: x.trator.id }, data: { custo_uso_unitario: '150.35' } });
    joao = await P().fornecedor.create({ data: { ...daFazenda, numero_cadastro: 'P-9', tipo_pessoa: 'Física', nome: 'JOAO', tipos: ['funcionario'], funcionario_tipo: 'MENSALISTA', funcionario_custo_hora: '20.33' } });
  });
  const restaurar = async (id) => { const item = (await get('/lixeira', x)).itens.find((i) => i.registro_id === id); return A.ok(A.req('POST', `/lixeira/${item.id}/restaurar`, x.token)); };

  const abastecimentos = async (quando) => {
    const tela = (await paginas(`/patrimonio-abastecimentos?empresa_id=${x.e1.id}`, x)).filter((a) => a.status === 'CONFIRMADO');
    const fonte = await lista('patrimonio.abastecimentos', ['data', 'bem', 'produto', 'quantidade', 'custo', 'uso'], { periodo: ANO }, x);
    const chave = (l) => `${l.data ?? l.data_operacional}|${l.bem.nome ?? l.bem}|${l.produto.nome ?? l.produto}`;
    assert.deepEqual(porChave(fonte, chave, 'quantidade', 'custo', 'uso'), porChave(tela, chave, 'quantidade', 'custo_total', 'medidor_delta'), quando);
    const doMes = tela.filter((a) => a.data_operacional.startsWith('2027-06'));
    assert.equal((await indicadores(['patrimonio.custo_combustivel'], {}, x)).custo_combustivel, Number(somar(doMes, 'custo_total').toFixed(2)), `${quando}: custo do mês`);
    const intervalos = (await Promise.all([x.trator, x.caminhonete].map((bem) => get(`/patrimonio-abastecimentos-consumo?empresa_id=${x.e1.id}&bem_id=${bem.id}`, x)))).flatMap((r) => r.intervalos);
    const consumo = await lista('patrimonio.consumo', ['medida', 'quantidade', 'uso'], { periodo: ANO }, x);
    const ritmo = ({ medida, quantidade, uso }) => (medida === 'KM_POR_LITRO' ? uso / quantidade : quantidade / uso).toFixed(4);
    assert.deepEqual(consumo.map(ritmo).sort(), intervalos.filter((i) => i.situacao === 'CALCULADO').map((i) => i.valor).sort(), `${quando}: consumo`);
    return tela;
  };
  test('abastecimento na virada do mês, corrigido, cancelado e de fora do estoque', async () => {
    const abastecer = (extra) => A.ok(A.req('POST', '/patrimonio-abastecimentos', x.token, corpoAbastecimento(x, extra)), 201);
    const deFora = { origem: 'EXTERNO', local_estoque_id: undefined, bem_id: x.caminhonete.id, tanque_id: x.caminhonete.tanques[0].id, produto_id: x.gasolina.id };
    await abastecer({ ...deFora, data_operacional: '2027-05-31', medidor_leitura: '35300', quantidade: '40', custo_total: '251.37' });
    await abastecer({ ...deFora, data_operacional: '2027-06-01', medidor_leitura: '35600', quantidade: '30.5', custo_total: '199.99' });
    await abastecer({ data_operacional: '2027-06-05', medidor_leitura: '1550', quantidade: '20' });
    const b = await abastecer({ data_operacional: '2027-06-10', medidor_leitura: '1561.5', quantidade: '45.5' });
    await abastecimentos('lançados');
    await A.ok(A.req('PATCH', `/patrimonio-abastecimentos/${b.id}`, x.token, { empresa_id: x.e1.id, versao: b.versao, operation_id: opId(), quantidade: '54.5', medidor_leitura: '1560' }));
    const c = await abastecer({ data_operacional: '2027-06-15', medidor_leitura: '1570', quantidade: '30.1' });
    assert.equal((await abastecimentos('corrigido')).length, 5);
    await post(`/patrimonio-abastecimentos/${c.id}/cancelar`, { empresa_id: x.e1.id, versao: c.versao, motivo: 'era outro trator' }, 200, x);
    assert.equal((await abastecimentos('cancelado')).length, 4);
  });

  const manutencoes = async (quando) => {
    const tela = await get(`/manutencoes-bem?empresa_id=${x.e1.id}`, x);
    const fonte = await lista('patrimonio.manutencoes', ['mao_de_obra', 'terceiro', 'horas_parada'], { periodo: ANO }, x);
    const pecas = await lista('patrimonio.pecas', ['produto', 'quantidade', 'custo'], { periodo: ANO }, x);
    assert.deepEqual(['mao_de_obra', 'terceiro', 'horas_parada'].map((c) => somar(fonte, c)), ['valor_mao_de_obra', 'valor_terceiro', 'horas_parada'].map((c) => somar(tela, c)), quando);
    assert.deepEqual(porChave(pecas, (l) => l.produto, 'quantidade', 'custo'), porChave(tela.flatMap((m) => m.itens), (i) => i.produto_nome, 'quantidade_estoque', 'custo'), `${quando}: peças`);
    assert.equal((await indicadores(['patrimonio.horas_paradas'], {}, x)).horas_paradas, somar(tela.filter((m) => m.data.startsWith('2027-06')), 'horas_parada'), `${quando}: horas paradas do mês`);
    return tela;
  };
  test('manutenção com peças, corrigida, excluída e de volta', async () => {
    const peca = (produto, quantidade) => ({ produto_id: produto.id, local_estoque_id: x.local.id, quantidade, unidade: produto.unidade_principal_estoque === 'L' ? 'L' : 'KG' });
    const lancar = (data, extra) => post('/manutencoes-bem', { empresa_id: x.e1.id, bem_id: x.trator.id, tipo: 'CORRETIVA', descricao: 'correia', data, ...extra }, 201, x);
    await lancar('2027-05-31', { valor_mao_de_obra: '10', horas_parada: '3' });
    const m = await lancar('2027-06-09', { valor_mao_de_obra: '150.5', valor_terceiro: '20', horas_parada: '6.5', itens: [peca(x.arla, '3'), peca(x.emSaco, '2.5')] });
    await manutencoes('lançada');
    await A.ok(A.req('PATCH', `/manutencoes-bem/${m.id}`, x.token, { operation_id: opId(), valor_mao_de_obra: '99.9', horas_parada: '7', itens: [peca(x.arla, '4')] }));
    await manutencoes('corrigida');
    assert.equal((await A.req('DELETE', `/manutencoes-bem/${m.id}`, x.token)).statusCode < 300, true);
    assert.equal((await manutencoes('excluída')).length, 1);
    await restaurar(m.id);
    assert.equal((await manutencoes('de volta')).length, 2);
  });

  test('atividade com insumo, máquina e gente: o custo é o da tela, até o centavo, também corrigida e excluída', async () => {
    const lancar = (extra = {}) => post('/processos-area/avulsos', {
      empresa_id: x.e1.id, area_id: pasto.id, tipo_atividade_id: tipo.id, data: '2027-06-15', quantidade: 20, operador_id: joao.id,
      produtos: [{ produto_id: x.dieselKg.id, local_estoque_id: x.local.id, unidade: 'KG', quantidade: '4.5' }], maquinas: [{ bem_id: x.gerador.id }], mao_de_obra: [{ parceiro_id: joao.id, unidade: 'HORA', quantidade: '7.5' }], ...extra,
    }, 201, x);
    const maquina = (leitura_inicial, leitura_final) => [{ bem_id: x.trator.id, leitura_inicial, leitura_final, operador_id: joao.id, area_feita: '20' }];
    const conferir = async (quando) => {
      const tela = await get(`/processos-area/avulsos?empresa_id=${x.e1.id}`, x);
      const custos = await Promise.all(['atividades.produtos', 'atividades.maquinas', 'atividades.pessoas'].map(async (f) => somar(await lista(f, ['custo'], { periodo: ANO }, x), 'custo')));
      assert.deepEqual(custos, ['produtos', 'maquinas', 'mao_de_obra'].map((c) => somar(tela.map((a) => a.custo), c)), quando);
      assert.equal(somar(await lista('atividades.lancamentos', ['quantidade', 'medido_em'], { periodo: ANO }, x), 'quantidade'), somar(tela, 'quantidade'), `${quando}: área`);
      assert.equal((await indicadores(['atividades.area_trabalhada'], {}, x)).area_trabalhada, somar(tela, 'quantidade') || null, `${quando}: área trabalhada`);
      return tela;
    };
    await lancar({ maquinas: maquina('1570', '1578.5') });
    const dois = await lancar({ maquinas: maquina('1578.5', '1587') });
    await conferir('duas atividades');
    await A.ok(A.req('PATCH', `/processos-area/avulsos/${dois.id}`, x.token, { operation_id: opId(), quantidade: 15.5, produtos: [], mao_de_obra: [{ parceiro_id: joao.id, unidade: 'HORA', quantidade: '2.5' }] }));
    await conferir('corrigida');
    await A.ok(A.req('DELETE', `/processos-area/avulsos/${dois.id}`, x.token), 204);
    await conferir('excluída');
    await restaurar(dois.id);
    assert.equal((await conferir('de volta')).length, 2);
  });

  test('serviço com diário da máquina: insumo, combustível, dia e manutenção batem com a atividade e com o histórico dela', async () => {
    const simples = await post('/processos-area/avulsos', { empresa_id: x.e1.id, area_id: pasto.id, tipo_atividade_id: tipo.id, data: '2027-06-15', quantidade: 10 }, 201, x);
    const bem = await P().bemPatrimonial.findUnique({ where: { id: x.trator.id } });
    const servico = await criar('/processos-area/maquinas-servico', { servico_id: simples.id, area_id: pasto.id, tipo_atividade_id: tipo.id, bem_id: bem.id, operador_id: joao.id });
    const lancar = (tipoDoDiario, extra) => post('/processos-area/diario-maquina', { maquina_servico_id: servico.id, tipo: tipoDoDiario, data: '2027-06-15', operador_id: joao.id, ...extra }, 201, x);
    await lancar('insumos', { volume_l: '400', local_estoque_id: x.local.id, produtos: [{ produto_id: x.arla.id, quantidade: '3.5', unidade: 'L' }, { produto_id: x.emSaco.id, quantidade: '1.25', unidade: 'KG' }] });
    const dobrado = await lancar('insumos', { volume_l: '400', local_estoque_id: x.local.id, produtos: [{ produto_id: x.arla.id, quantidade: '9', unidade: 'L' }] });
    await lancar('manutencao', { descricao: 'mangueira', horas_parada: '1.75', custo: '80.05' });
    await lancar('abastecimento', { litros: '12.5', produto_id: x.diesel.id, local_estoque_id: x.local.id, leitura: '1587' });
    const JUNHO = { tipo: 'mes_atual' };
    const conferir = async (quando) => {
      const historico = await get(`/processos-area/maquinas/${bem.id}/historico?empresa_id=${x.e1.id}&de=2027-06-01&ate=2027-06-30`, x);
      const { combustivel, manutencao } = historico.resumo;
      const i = await indicadores(['patrimonio.custo_combustivel'], { bem_id: bem.id }, x);
      const horas = await indicadores(['patrimonio.horas_paradas'], { bem_id: bem.id }, x);
      assert.deepEqual([i.custo_combustivel, horas.horas_paradas], [Number(combustivel.custo), Number(Number(manutencao.horas_parada).toFixed(1))], `${quando}: histórico da máquina`);
      const avulsos = await get(`/processos-area/avulsos?empresa_id=${x.e1.id}`, x);
      assert.equal(somar(await lista('atividades.produtos', ['custo'], { periodo: JUNHO }, x), 'custo'), somar(avulsos.map((a) => a.custo), 'produtos'), `${quando}: insumos`);
    };
    await conferir('lançado');
    await A.ok(A.req('DELETE', `/processos-area/diario-maquina/${dobrado.id}`, x.token));
    await conferir('sem o repetido');
    await abastecimentos('com o do diário');
    await conferirEstoque('máquinas', x);
  });

  test('o pasto que mudou de nome continua um só em todos os relatórios de atividade', async () => {
    await A.ok(A.req('PATCH', `/areas-pastagem/${pasto.id}`, x.token, { nome: 'PASTO NOVO' }));
    await post('/processos-area/avulsos', { empresa_id: x.e1.id, area_id: pasto.id, tipo_atividade_id: tipo.id, data: '2027-06-15', quantidade: 3 }, 201, x);
    const daTela = (await get(`/processos-area/avulsos?empresa_id=${x.e1.id}`, x)).filter((a) => a.area_id === pasto.id);
    const { linhas } = await gerar('atividades.lancamentos', { periodo: ANO, grupos: [{ campo: 'pasto' }, { campo: 'medido_em' }], colunas: [{ id: 'feito', conta: 'soma', campo: 'quantidade' }] }, x);
    assert.deepEqual(linhas.map((l) => [l.valores.pasto, Number(l.valores.feito)]), [['PASTO NOVO', somar(daTela, 'quantidade')]]);
    for (const f of ['atividades.produtos', 'atividades.maquinas', 'atividades.pessoas']) assert.deepEqual([...new Set((await lista(f, ['pasto'], { periodo: ANO }, x)).map((l) => l.pasto))], ['PASTO NOVO'], f);
    await P().tipoAtividade.update({ where: { id: tipo.id }, data: { nome: 'ROCADA NOVA' } });
    for (const f of ['atividades.lancamentos', 'atividades.produtos', 'atividades.maquinas', 'atividades.pessoas']) assert.deepEqual([...new Set((await lista(f, ['atividade'], { periodo: ANO }, x)).map((l) => l.atividade))], ['ROCADA NOVA'], f);
  });
});

describe('rebanho', () => {
  let x; let setor; let A1; let B1;
  const BOI = 'Boi 25 a 36 meses'; const GARROTE = 'Garrote 13 a 24 meses'; const VACA = 'Vaca + 36 meses';
  before(async () => {
    x = await montarTenant(app, { fuso: 'America/Cuiaba' });
    const daFazenda = { cliente_id: x.c, empresa_id: x.e1.id };
    setor = await prisma().setor.create({ data: { ...daFazenda, numero_setor: '1', nome: 'SEDE' } });
    const area = (n, nome) => prisma().areaPastagem.create({ data: { ...daFazenda, setor_id: setor.id, setor_nome: 'SEDE', numero_area: n, nome, tamanho_hectares: '50.5', tipo_cultura: 'Pastagem' } });
    [A1, B1] = [await area('1', 'PASTO A'), await area('2', 'PASTO B')];
  });
  const entrar = (data_entrada, linhas, extra = {}) => A.ok(A.req('POST', '/lotes', x.token, { empresa_id: x.e1.id, setor_id: setor.id, area_destino_id: A1.id, data_entrada, tipo: 'Compra', linhas, ...extra }), 201);
  const mexer = async (comando, tipo, data_movimentacao, linhas) => (await post(`/movimentacoes-mapa/comandos/${comando}`, { tipo, empresa_id: x.e1.id, area_id: A1.id, data_movimentacao, linhas }, 201, x)).movimentacao;
  const excluir = (movimento) => post(`/movimentacoes-mapa/${movimento.id}/exclusao`, { motivo: 'lançado errado' }, 200, x);
  const restaurar = async (id) => { const item = (await get('/lixeira', x)).itens.find((i) => i.registro_id === id); return A.ok(A.req('POST', `/lixeira/${item.id}/restaurar`, x.token)); };
  const JUNHO = { tipo: 'mes_ate_hoje' };
  /** O que as telas mostram: os grupos do mapa, o saldo de cada dia e as entradas. `mortes` e `nascidos`: os lançados em junho. */
  const conferir = async (quando, { mortes, nascidos }) => {
    const { itens } = await get(`/rebanho/posicoes?empresa_id=${x.e1.id}`, x);
    const chave = (g) => `${g.pasto ?? g.area_atual_nome}|${g.categoria_oficial ?? g.categoria}`;
    assert.deepEqual(porChave(await lista('rebanho.grupos', ['pasto', 'categoria_oficial', 'cabecas'], {}, x), chave, 'cabecas'), porChave(itens, chave, 'quantidade_cabecas'), `${quando}: grupos`);
    const agora = await indicadores(['rebanho.cabecas', 'rebanho.ua'], {}, x);
    const { ua, cabecas } = somarUa(itens);
    assert.deepEqual(agora, { cabecas, ua: Number(ua.toFixed(2)) }, `${quando}: cabeças e UA`);
    const { totais } = await get(`/rebanho/saldos?empresa_id=${x.e1.id}&datas=${Array.from({ length: 15 }, (_, i) => `2027-06-${String(i + 1).padStart(2, '0')}`).join(',')}`, x);
    const doMes = await indicadores(['rebanho.media', 'rebanho.mortes', 'rebanho.nascimentos'], { periodo: 'mes_atual' }, x);
    assert.deepEqual(doMes, { media: Number((totais.reduce((t, d) => t + d.total, 0) / 15).toFixed(1)), mortes, nascimentos: nascidos }, `${quando}: junho`);
    // O livro inteiro, em cada relatório que o conta, dá as cabeças de hoje.
    const movimentos = await lista('rebanho.movimentos', ['pasto', 'categoria_oficial', 'cabecas'], { periodo: ANO }, x);
    const semZero = (r) => Object.fromEntries(Object.entries(r).filter(([, [v]]) => v !== 0));
    assert.deepEqual(semZero(porChave(movimentos, chave, 'cabecas')), porChave(itens, chave, 'quantidade_cabecas'), `${quando}: movimentos`);
    const acontecimentos = (await lista('rebanho.acontecimentos', ['tipo', 'sentido', 'cabecas'], { periodo: JUNHO }, x)).map((l) => ({ ...l, cabecas: l.sentido === 'SAIU' ? -l.cabecas : l.cabecas }));
    assert.deepEqual(porChave(acontecimentos.filter((l) => l.tipo !== 'PESAGEM'), (l) => l.tipo, 'cabecas'), porChave(await lista('rebanho.movimentos', ['tipo', 'cabecas'], { periodo: JUNHO }, x), (l) => l.tipo, 'cabecas'), `${quando}: acontecimentos`);
    assert.equal(acontecimentos.filter((l) => l.tipo === 'MORTE').reduce((t, l) => t - l.cabecas, 0), mortes, `${quando}: mortes`);
    const compras = await lista('rebanho.entradas', ['numero', 'cabecas', 'arrobas', 'peso_pago', 'peso_chegada', 'quebra', 'valor', 'custo', 'custo_por_cabeca', 'custo_por_arroba'], { periodo: ANO }, x);
    const entradas = (await get(`/lotes?empresa_id=${x.e1.id}`, x)).filter((l) => !l.excluido_em);
    const conta = (v) => (v === null || v === undefined ? null : Number(Number(v).toFixed(2)));
    assert.deepEqual(
      compras.map((c) => [c.numero, Number(c.cabecas), ...[c.arrobas, c.peso_pago, c.peso_chegada, c.quebra, c.valor, c.custo, c.custo_por_cabeca, c.custo_por_arroba].map(conta)]).sort(),
      entradas.map(({ numero_entrada, contas: k }) => [numero_entrada, k.cabecas, ...[k.arrobas, k.peso_origem_total_kg ?? k.peso_chegada_total_kg, k.peso_chegada_total_kg, k.quebra_kg, k.preco_total, k.custo_total, k.custo_por_cabeca, k.custo_por_arroba].map(conta)]).sort(), `${quando}: compras`,
    );
    return itens;
  };
  test('compra, transferência, morte na virada do mês, abate, nascimento, mudança de categoria, exclusão e volta', async () => {
    const boi = { categoria: BOI, sexo: 'Macho', cabecas: 40, peso_medio_kg: 400.1234, peso_origem_medio_kg: 410 };
    await entrar('2027-05-20', [boi, { categoria: GARROTE, sexo: 'Macho', cabecas: 21, peso_medio_kg: 300, peso_origem_medio_kg: 305 }], { preco_forma: 'por_arroba', preco_valor: 251.37, valor_frete: 1234.56, valor_comissao: 100 });
    await entrar('2027-05-21', [{ categoria: VACA, sexo: 'Fêmea', cabecas: 10, peso_medio_kg: 450 }]);
    await entrar('2027-06-02', [{ ...boi, cabecas: 7 }], { preco_forma: 'por_cabeca', preco_valor: 3333.33, valor_outras_despesas: 10.01 });
    const itens = await conferir('entradas', { mortes: 0, nascidos: 0 });
    const boiNoA = itens.find((g) => g.categoria === BOI).id;
    await post('/rebanho/comandos/transferencia', { empresa_id: x.e1.id, area_destino_id: B1.id, data_movimentacao: '2027-06-03', itens: [{ posicao_id: boiNoA, quantidade: 12 }] }, 201, x);
    await conferir('transferência', { mortes: 0, nascidos: 0 });
    // A de 31/05 é do mês passado; a de hoje é deste.
    await mexer('baixa-rebanho', 'Morte', '2027-05-31', [{ categoria: GARROTE, quantidade: 1, causa_morte: 'Doença' }]);
    const morte = await mexer('baixa-rebanho', 'Morte', '2027-06-15', [{ categoria: BOI, quantidade: 2, causa_morte: 'Doença' }, { categoria: GARROTE, quantidade: 3, causa_morte: 'Doença' }]);
    await conferir('mortes', { mortes: 5, nascidos: 0 });
    await excluir(morte);
    await conferir('morte excluída', { mortes: 0, nascidos: 0 });
    await restaurar(morte.id);
    await conferir('morte de volta', { mortes: 5, nascidos: 0 });
    await mexer('baixa-rebanho', 'Abate', '2027-06-15', [{ categoria: BOI, quantidade: 4, destino: 'Consumo Próprio' }]);
    await mexer('manejo-rebanho', 'Nascimento', '2027-06-15', [{ sexo: 'Macho', categoria_mae: VACA, quantidade: 3, peso_medio_kg: 35.7 }, { sexo: 'Fêmea', categoria_mae: VACA, quantidade: 2 }]);
    await conferir('abate e nascimento', { mortes: 5, nascidos: 5 });
    const mudanca = await mexer('manejo-rebanho', 'Mudança de Categoria', '2027-06-15', [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 6 }]);
    await conferir('mudança de categoria', { mortes: 5, nascidos: 5 });
    await excluir(mudanca);
    await conferir('mudança desfeita', { mortes: 5, nascidos: 5 });
  });
  test('compra corrigida, excluída e de volta', async () => {
    const quarta = await entrar('2027-06-10', [{ categoria: VACA, sexo: 'Fêmea', cabecas: 11, peso_medio_kg: 431.5 }], { preco_forma: 'total', preco_valor: 40000.01, area_destino_id: B1.id });
    await conferir('quarta', { mortes: 5, nascidos: 5 });
    await A.ok(A.req('POST', `/lotes/${quarta.id}/correcao-entrada`, x.token, { operation_id: opId(), motivo: 'eram nove', estado_esperado: { updated_date: (await get(`/lotes/${quarta.id}`, x)).updated_date }, campos: { quantidade: 9, preco_valor: 35000.5 } }));
    await conferir('corrigida', { mortes: 5, nascidos: 5 });
    assert.ok((await A.req('DELETE', `/lotes/${quarta.id}`, x.token)).statusCode < 300);
    await conferir('excluída', { mortes: 5, nascidos: 5 });
    await restaurar(quarta.id);
    await conferir('de volta', { mortes: 5, nascidos: 5 });
  });
});

describe('tarefas', () => {
  test('vencidas são as atrasadas da lista, também com pausada, concluída, cancelada, excluída e a de volta', async () => {
    const lancar = (titulo, data_prevista, status = 'Pendente') => A.ok(A.req('POST', '/lancamentos-tarefa', s.token, { empresa_id: s.e1.id, titulo, data_prevista, status }), 201);
    for (const [titulo, dia, status] of [['ontem', '2027-06-14'], ['hoje', '2027-06-15'], ['pausada', '2027-06-01', 'Pausada'], ['feita', '2027-06-01', 'Concluída'], ['cancelada', '2027-06-01', 'Cancelada'], ['sem prazo', null]]) await lancar(titulo, dia, status);
    const apagada = await lancar('apagada', '2027-05-31');
    const conferir = async (quantas) => {
      const daTela = (await get('/lancamentos-tarefa')).filter((t) => t.empresa_id === s.e1.id);
      assert.deepEqual([(await indicadores(['tarefas.vencidas'])).vencidas, daTela.filter((t) => t.atrasada).length], [quantas, quantas]);
      assert.equal((await lista('tarefas.lancamentos', ['titulo'])).length, daTela.length);
    };
    await conferir(3);
    assert.ok((await A.req('DELETE', `/lancamentos-tarefa/${apagada.id}`, s.token)).statusCode < 300);
    await conferir(2);
  });
});

describe('virada do dia na fazenda (Cuiabá, quatro horas atrás do relógio do servidor)', () => {
  const AGORA = process.env.MAIKE_TESTE_AGORA;
  after(() => { process.env.MAIKE_TESTE_AGORA = AGORA; });
  test('às 23h30 do último dia do mês ainda é este mês; à meia e meia, o que vencia ontem venceu', async () => {
    const x = await montarTenant(app, { fuso: 'America/Cuiaba' });
    const conta = await A.criarConfirmar(x.token, docSem(x.e1, { data_emissao: '2027-06-10', valor_bruto: '120.00', parcelas: [{ vencimento: '2027-06-30', valor: '120.00' }] }));
    const ver = async (instante) => {
      process.env.MAIKE_TESTE_AGORA = instante;
      const i = await indicadores(['financeiro.a_pagar_vencido', 'financeiro.a_pagar_no_periodo', 'financeiro.pago'], {}, x);
      const r = await gerar('financeiro.titulos', { periodo: { tipo: 'mes_atual' }, colunas: [{ id: 'valor', conta: 'soma', campo: 'valor' }] }, x);
      return [r.hoje, r.periodo.ate, i.a_pagar_vencido, i.a_pagar_no_periodo, i.pago, Number(r.linhas[0]?.valores.valor ?? 0)];
    };
    assert.deepEqual(await ver('2027-07-01T03:30:00.000Z'), ['2027-06-30', '2027-06-30', 0, 120, 0, 120]);
    await A.ok(A.liquidarReq(x.token, conta.titulos[0].id, x.e1.id, { valor: '50.00', data: '2027-06-30' }), 201);
    assert.deepEqual(await ver('2027-07-01T03:59:59.000Z'), ['2027-06-30', '2027-06-30', 0, 70, 50, 120]);
    assert.deepEqual(await ver('2027-07-01T04:00:00.000Z'), ['2027-07-01', '2027-07-31', 70, 0, 0, 0]);
  });
});
