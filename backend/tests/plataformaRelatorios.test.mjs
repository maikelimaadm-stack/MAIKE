/**
 * D-PROD-732 — relatórios contra PostgreSQL real e pelas rotas reais: a conta conferida com SQL, a permissão de quem abre, os
 * guardados, os publicados, os arquivos e o isolamento. "Hoje" da fazenda = 2027-06-15.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { periodoDeComparacaoAteHoje } from '../../compartilhado/plataforma/index.js';
import { lerXlsx } from '../../compartilhado/plataforma/importador/xlsx.js';
import { conferirRelatorio, relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { SALVOS_POR_PESSOA } from '../src/plataforma/porta/relatorios.js';
import { abrirZip } from '../src/plataforma/porta/zipSeguro.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { comPapelNaoDono } from './papelNaoDono.mjs';
import { montarAbastecimento, prisma } from './patrimonioP1AbastecimentoCenario.mjs';

const recibo = () => `op-${randomUUID()}`;
const ligadoAntes = process.env.MAK_STUDIO_LIGADO_PARA;
let app;
let s;
let outro;

const cru = (method, url, token, payload) => app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) });
const chamar = async (method, url, payload, token = s.token) => { const r = await cru(method, url, token, payload); return { status: r.statusCode, corpo: r.body ? r.json() : null }; };
const ok = async (p, status = 200) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.corpo)); return r.corpo; };
const recusa = async (p, status, motivo) => { const r = await p; assert.deepEqual([r.status, r.corpo?.error?.details?.motivo ?? r.corpo?.details?.motivo], [status, motivo], JSON.stringify(r.corpo)); return r.corpo; };
const JULHO = { tipo: 'intervalo', de: '2027-07-01', ate: '2027-07-31' };
const TITULOS = { ...relatorioVazio('Contas por parceiro'), fonte: 'financeiro.titulos', periodo: JULHO, grupos: [{ campo: 'parceiro' }], colunas: [{ id: 'total', nome: 'Total', conta: 'soma', campo: 'valor' }, { id: 'n', conta: 'contagem' }] };
const LISTA = { ...relatorioVazio('Contas'), fonte: 'financeiro.titulos', periodo: JULHO, colunas: [{ id: 'venc', campo: 'vencimento' }, { id: 'quem', campo: 'parceiro' }, { id: 'valor', campo: 'valor', total: 'soma' }], ordenar: [{ coluna: 'valor', sentido: 'decresce' }] };
const LOTES = { ...relatorioVazio('Estoque'), fonte: 'estoque.camadas', grupos: [{ campo: 'produto' }, { campo: 'unidade' }], colunas: [{ id: 'saldo', conta: 'soma', campo: 'quantidade' }] };
const gerar = (documento, extra = {}, token = s.token) => chamar('POST', '/plataforma/relatorios/gerar', { empresa_id: s.e1.id, documento, ...extra }, token);
const exportar = (corpo, token = s.token) => cru('POST', '/plataforma/relatorios/exportar', token, { empresa_id: s.e1.id, ...corpo });
const meus = (documento, token = s.token) => chamar('POST', '/plataforma/relatorios/meus', { documento }, token);

const FINANCEIRO = 'ges-lancamentos-financeiros';
/** Uma pessoa com estas telas; cada uma com estas ações. */
const pessoaCom = (telas) => s.conta({ modulos_permitidos: ['gestao-rural', 'suporte-mapa', ...('mak-studio' in telas ? ['mak-studio'] : [])], permissoes_telas: Object.entries(telas).map(([tela_id, acoes]) => ({ tela_id, ...Object.fromEntries(acoes.map((a) => [a, true])) })) });

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  s = await montarAbastecimento(app);
  outro = await montarAbastecimento(app);
  await s.compraP3(s.e1, s.diesel, s.local2, { quantidade: '10', preco: '7.33' });
  await s.compraP3(s.e1, s.diesel, s.local2, { quantidade: '3', preco: '10.01' });
  await s.compraP3(s.e2, s.diesel2, s.local2, { quantidade: '10', preco: '99' });
  await outro.compraP3(outro.e1, outro.diesel, outro.local2, { quantidade: '1', preco: '5000' });
  process.env.MAK_STUDIO_LIGADO_PARA = '*';
});
after(async () => {
  if (ligadoAntes === undefined) delete process.env.MAK_STUDIO_LIGADO_PARA; else process.env.MAK_STUDIO_LIGADO_PARA = ligadoAntes;
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('gerar', () => {
  test('o total bate com o banco, só desta fazenda e deste cliente', async () => {
    const [certo] = await prisma().$queryRaw`SELECT sum(t.valor)::text AS total, count(*)::text AS n FROM "TituloFinanceiro" t JOIN "OperacaoFinanceira" o ON o.id = t.operacao_id
      WHERE t.cliente_id = ${s.c} AND t.empresa_id = ${s.e1.id} AND t.vencimento >= '2027-07-01' AND t.vencimento < '2027-08-01' AND o.status = 'CONFIRMADO'`;
    const r = await ok(gerar(TITULOS));
    assert.ok(Number(certo.n) >= 2);
    assert.deepEqual([r.total.valores.total, r.total.valores.n, r.total.unidades, r.registros], [Number(certo.total).toFixed(4), certo.n, { total: 'BRL' }, Number(certo.n)]);
    assert.deepEqual([r.periodo, r.hoje, r.escondidas, r.id], [{ de: '2027-07-01', ate: '2027-07-31' }, '2027-06-15', 0, null]);
    const [estoque] = await prisma().$queryRaw`SELECT sum(quantidade_disponivel)::text AS q FROM "EstoqueLoteNota" WHERE cliente_id = ${s.c} AND empresa_id = ${s.e1.id} AND produto_id = ${s.diesel.id}`;
    const e = await ok(gerar({ ...LOTES, se: { campo: 'produto_id', op: 'igual', valor: s.diesel.id } }));
    assert.deepEqual(e.linhas.map((l) => [l.valores.unidade, l.valores.saldo, l.unidades]), [['L', Number(estoque.q).toFixed(4), { saldo: 'L' }]]);
  });

  test('páginas: juntas dão tudo, na mesma ordem, e o total não muda', async () => {
    const tudo = await ok(gerar(LISTA));
    const paginas = [];
    for (let pagina = 1; pagina <= tudo.linhas_no_total; pagina += 1) paginas.push(await ok(gerar(LISTA, { pagina, por_pagina: 1 })));
    assert.deepEqual(paginas.flatMap((p) => p.linhas), tudo.linhas);
    assert.deepEqual([paginas[0].paginas, paginas[0].total], [tudo.linhas_no_total, tudo.total]);
    assert.deepEqual((await ok(gerar(LISTA, { pagina: 999 }))).linhas, []);
    const valores = tudo.linhas.map((l) => Number(l.valores.valor));
    assert.deepEqual(valores, [...valores].sort((a, b) => b - a));
  });

  test('quem abre troca período, comparação e recorte na hora; o resto não', async () => {
    const r = await ok(gerar(TITULOS, { ajustes: { periodo: { tipo: 'intervalo', de: '2027-08-01', ate: '2027-08-31' }, comparar: 'periodo_anterior' } }));
    assert.deepEqual([r.registros, r.comparacao, r.linhas.length > 0], [0, { de: '2027-07-01', ate: '2027-07-31' }, true], 'os de julho aparecem com zero');
    assert.equal((await gerar(TITULOS, { ajustes: { fonte: 'estoque.camadas' } })).status, 400);
    const porEmissao = await ok(gerar(TITULOS, { ajustes: { periodo: { tipo: 'intervalo', de: '2027-01-01', ate: '2027-12-31', campo: 'emissao' } } }));
    assert.ok(porEmissao.registros > 0, 'a tela troca o período sem perder por qual data ele vale');
    const so = await ok(gerar(LOTES, { ajustes: { recorte: { produto_id: s.diesel.id } } }));
    assert.deepEqual(so.linhas.map((l) => l.valores.produto), ['Diesel S10 (L)']);
    assert.deepEqual((await ok(gerar(LOTES, { ajustes: { recorte: { produto_id: outro.diesel.id } } }))).linhas, [], 'o produto de outro cliente não traz nada');
  });

  test('D-PROD-777: o período por outra data, e o mês que ainda corre compara com o mesmo trecho de antes', async () => {
    const quantas = async (periodo) => (await ok(gerar({ ...LISTA, periodo }))).registros;
    assert.deepEqual([await quantas({ ...JULHO, campo: 'emissao' }), await quantas({ tipo: 'mes_atual', campo: 'emissao' })], [0, await quantas(JULHO)], 'emitidas em junho, vencem em julho');
    const r = await recusa(gerar({ ...LISTA, periodo: { ...JULHO, campo: 'valor' } }), 400, 'relatorio_nao_abre');
    assert.equal(r.error?.details?.problemas?.[0]?.caminho ?? r.details.problemas[0].caminho, 'periodo.campo');
    const compara = async (fonte, campo) => ok(gerar({ ...relatorioVazio('x'), fonte, periodo: { tipo: 'mes_atual' }, comparar: 'periodo_anterior', grupos: [{ campo }], colunas: [{ id: 'n', conta: 'contagem' }] }));
    const saidas = await compara('estoque.movimentos', 'produto');
    assert.deepEqual([saidas.periodo, saidas.comparacao], [{ de: '2027-06-01', ate: '2027-06-30' }, { de: '2027-05-01', ate: '2027-05-15' }]);
    assert.deepEqual((await compara('financeiro.titulos', 'parceiro')).comparacao, { de: '2027-05-01', ate: '2027-05-31' }, 'o vencimento do mês inteiro já está escrito');
    const ate = (p, c) => periodoDeComparacaoAteHoje(p, '2027-06-15', c);
    assert.deepEqual([ate({ de: '2027-01-01', ate: '2027-12-31' }), ate({ de: '2027-06-10', ate: '2027-07-10' }), ate({ de: '2027-05-01', ate: '2027-05-31' }), ate({ de: '2027-06-01', ate: '2027-06-30' }, 'mesmo_periodo_ano_anterior')],
      [{ de: '2026-01-01', ate: '2026-06-15' }, { de: '2027-05-10', ate: '2027-05-15' }, { de: '2027-04-01', ate: '2027-04-30' }, { de: '2026-06-01', ate: '2026-06-15' }]);
    assert.deepEqual(periodoDeComparacaoAteHoje({ de: '2027-03-01', ate: '2027-03-31' }, '2027-03-30'), { de: '2027-02-01', ate: '2027-02-28' });
  });

  test('indicador oficial no alto, no mesmo período e igual ao da rota dele', async () => {
    const r = await ok(gerar({ ...LOTES, indicadores: ['estoque.valor'] }));
    const daRota = await ok(chamar('GET', `/plataforma/indicadores/valores?empresa_id=${s.e1.id}&ids=estoque.valor`));
    assert.deepEqual(r.indicadores, daRota.indicadores);
  });

  test('a meta do indicador do alto vale no período e no recorte do relatório, e some quando quem vê escolhe outro (D-PROD-854)', async () => {
    const documento = { ...LOTES, indicadores: ['estoque.valor'], metas: { 'estoque.valor': { valor: '1', quando: 'ate' } } };
    const [i] = (await ok(gerar(documento))).indicadores;
    assert.deepEqual([i.meta.valor, i.meta.quando, i.meta.bateu, i.proprio], ['1', 'ate', !(Number(i.valor) > 1), undefined]);
    assert.equal((await ok(gerar(documento, { ajustes: { recorte: { produto_id: s.diesel.id } } }))).indicadores[0].meta, undefined);
    // O banco devolve as chaves noutra ordem, e o período é o mesmo.
    const trintaDias = { ...documento, fonte: LISTA.fonte, colunas: LISTA.colunas, grupos: LISTA.grupos, ordenar: LISTA.ordenar, se: LISTA.se, indicadores: ['financeiro.a_pagar_no_periodo', 'estoque.valor'], periodo: { dias: 30, tipo: 'ultimos_dias' }, metas: { ...documento.metas, 'financeiro.a_pagar_no_periodo': { valor: '9', quando: 'ate' } } };
    const metasCom = async (ajustes) => (await ok(gerar(trintaDias, { ajustes }))).indicadores.map((x) => Boolean(x.meta));
    assert.deepEqual(await metasCom({}), [true, true]);
    assert.deepEqual(await metasCom({ periodo: { tipo: 'ultimos_dias', dias: 30 } }), [true, true]);
    assert.deepEqual(await metasCom({ periodo: { tipo: 'ultimos_dias', dias: 90 } }), [false, true], 'o que é só a situação de agora não muda com o período');
    const chegar = { ...documento, metas: { 'estoque.valor': { valor: '1', quando: 'a_partir' } } };
    assert.equal((await ok(gerar(chegar))).indicadores[0].meta.bateu, Number(i.valor) >= 1);
    for (const metas of [[], { 'estoque.valor': { valor: '1,5', quando: 'ate' } }, { 'estoque.valor': { valor: '1', quando: 'ate', x: 1 } }, { 'estoque.itens_zerados': { valor: '1', quando: 'ate' } }]) await recusa(gerar({ ...documento, metas }), 400, 'relatorio_nao_abre');
  });

  test('para a conversa: quantas linhas, as primeiras e o total, no idioma da fazenda', async () => {
    const documento = { ...LISTA, grupos: [{ campo: 'vencimento', por: 'mes' }], ordenar: [], colunas: [{ id: 'total', nome: 'Total', conta: 'soma', campo: 'valor' }] };
    const r = await ok(chamar('POST', '/plataforma/relatorios/simular', { empresa_id: s.e1.id, documento }));
    const { total } = await ok(gerar(LISTA));
    const emReais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(total.valores.valor));
    assert.deepEqual([r.linhas[1].valor, r.linhas[2].valor, r.avisos], [`07/2027, Total ${emReais}`, `Total ${emReais}`, []]);
    assert.match(r.linhas[0].valor, /^1 linha, de \d+ registros$/);
  });

  test('erro diz onde; consulta escrita à mão não existe', async () => {
    const r = await recusa(gerar({ ...TITULOS, colunas: [{ id: 'x', conta: 'soma', campo: 'senha_hash' }] }), 400, 'relatorio_nao_abre');
    assert.equal(r.error?.details?.problemas?.[0]?.caminho ?? r.details.problemas[0].caminho, 'colunas[0].campo');
    await recusa(gerar({ ...TITULOS, fonte: 'Usuario' }), 403, 'relatorio_nao_abre');
    await recusa(gerar({ ...TITULOS, fonte: '__proto__' }), 403, 'relatorio_nao_abre');
    await recusa(gerar({ ...TITULOS, onde: '1=1' }), 400, 'relatorio_nao_abre');
    await recusa(gerar({ ...TITULOS, colunas: [{ id: 'x', nome: 'x', formula: { js: 'process.exit()' } }] }), 400, 'relatorio_nao_abre');
    await recusa(gerar(TITULOS, { salvo: 'abc' }), 400, 'relatorio_qual');
    assert.equal((await chamar('POST', '/plataforma/relatorios/gerar', { empresa_id: outro.e1.id, documento: TITULOS })).status, 404);
    assert.equal((await gerar(TITULOS, {}, null)).status, 401);
  });
});

describe('a permissão de quem abre', () => {
  test('cruzado (D-PROD-841): uma coluna por mês, igual na tela e na planilha, e colunas demais explica', async () => {
    const plano = { ...relatorioVazio('Contas'), fonte: 'financeiro.titulos', periodo: { tipo: 'intervalo', de: '2027-01-01', ate: '2027-12-31' }, grupos: [{ campo: 'parceiro' }, { campo: 'vencimento', por: 'mes' }], colunas: [{ id: 'v', nome: 'Valor', conta: 'soma', campo: 'valor' }] };
    const documento = { ...plano, cruzar: 'vencimento_mes' };
    const [a, b] = [await ok(gerar(plano)), await ok(gerar(documento))];
    const meses = [...new Set(a.linhas.map((l) => l.valores.vencimento_mes))].sort();
    assert.ok(meses.length);
    assert.deepEqual(b.colunas.map((c) => c.cruza?.valor ?? (c.cruza ? 'total' : c.id)), ['parceiro', ...meses, 'total']);
    assert.equal(b.total.valores.v, a.total.valores.v);
    for (const l of a.linhas) assert.equal(b.linhas.find((x) => x.valores.parceiro === l.valores.parceiro).valores[`v::"${l.valores.vencimento_mes}"`], l.valores.v);
    const csv = await exportar({ documento, formato: 'csv' });
    assert.equal(csv.statusCode, 200, csv.body);
    assert.ok(meses.every((m) => csv.body.includes(m.split('-').reverse().join('/'))));
    assert.equal((await gerar({ ...documento, cruzar: 'parceiro_x' })).status, 400);
  });
  test('os registros por trás de cada linha dão o número dela, e juntos são todos (D-PROD-852)', async () => {
    const periodo = { tipo: 'intervalo', de: '2027-01-01', ate: '2027-12-31' };
    const documento = { ...relatorioVazio('Contas'), fonte: 'financeiro.titulos', periodo, grupos: [{ campo: 'direcao' }, { campo: 'parceiro' }, { campo: 'vencimento', por: 'mes' }], colunas: [{ id: 'v', nome: 'Valor', conta: 'soma', campo: 'valor' }], subtotais: true, destaques: [{ coluna: 'v', quando: 'a_partir', valor: '1', cor: 'verde' }] };
    const r = await ok(gerar(documento));
    const daLinha = (l, ids) => Object.fromEntries(ids.map((id) => [id, l.valores[id] ?? null]));
    let registros = 0;
    for (const l of r.linhas) {
      const d = await ok(gerar(documento, { dentro: daLinha(l, l.tipo === 'subtotal' ? ['direcao'] : ['direcao', 'parceiro', 'vencimento_mes']) }));
      const nome = (de) => d.colunas.find((c) => c.campo === de)?.id;
      assert.deepEqual([d.total.valores[nome('valor')], d.linhas.length, d.destaques, Boolean(nome('parceiro'))], [l.valores.v, d.registros, undefined, l.tipo === 'subtotal'], JSON.stringify(l.valores));
      if (l.tipo === 'linha') registros += d.registros;
    }
    assert.ok(r.linhas.some((l) => l.tipo === 'subtotal'));
    assert.equal(registros, r.registros);
    const [um] = r.linhas.filter((l) => l.tipo === 'linha');
    // Do cruzado, a célula: a linha e o mês.
    const cruzado = { ...documento, subtotais: false, grupos: documento.grupos.slice(1), cruzar: 'vencimento_mes' };
    assert.equal((await ok(gerar(cruzado, { dentro: { parceiro: um.valores.parceiro } }))).registros > 0, true);
    const csv = await exportar({ documento, dentro: daLinha(um, ['direcao', 'parceiro', 'vencimento_mes']), formato: 'csv' });
    assert.equal(csv.statusCode, 200, csv.body);
    for (const dentro of [{ outro: 'x' }, { parceiro: { a: 1 } }]) assert.equal((await gerar(documento, { dentro })).status, 400);
    assert.equal((await gerar(LISTA, { dentro: {} })).status, 400, 'lista já é o registro');
  });
  test('na lista, cada linha diz qual registro é, para a tela o abrir; no arquivo, não (D-PROD-853)', async () => {
    const r = await ok(gerar(LISTA));
    assert.equal(r.registro_tipo, 'OperacaoFinanceira', 'a parcela abre o lançamento dela');
    const banco = await prisma().operacaoFinanceira.findMany({ where: { empresa_id: s.e1.id }, select: { id: true, numero: true } });
    assert.ok(r.linhas.length && r.linhas.every((l) => banco.some((b) => b.id === l.registro.id && b.numero === l.registro.numero)));
    const lotes = await ok(gerar({ ...LOTES, grupos: [], colunas: [{ id: 'p', campo: 'produto' }] }));
    const entradas = await prisma().movimentacaoEstoque.findMany({ where: { empresa_id: s.e1.id }, select: { id: true } });
    assert.equal(lotes.registro_tipo, 'MovimentacaoEstoque');
    assert.ok(lotes.linhas.length && lotes.linhas.every((l) => !l.registro || entradas.some((e) => e.id === l.registro.id)));
    assert.equal('registro_tipo' in (await ok(gerar(TITULOS))), false, 'agrupado não é de um registro só');
    const csv = await exportar({ documento: LISTA, formato: 'csv' });
    assert.ok(!csv.body.includes(r.linhas[0].registro.id));
  });
  test('sem ver a tela de origem, nada; ver não basta para exportar', async () => {
    const soEstoque = await pessoaCom({ 'sup-estoque': ['visualizar'] });
    await recusa(gerar(TITULOS, {}, soEstoque.token), 403, 'relatorio_nao_abre');
    assert.ok((await ok(gerar(LOTES, {}, soEstoque.token))).linhas.length);
    assert.deepEqual((await ok(chamar('GET', '/plataforma/relatorios/vocabulario', null, soEstoque.token))).dados.filter((d) => d.id.startsWith('financeiro.')), []);
    const negado = await exportar({ documento: LOTES, formato: 'csv' }, soEstoque.token);
    assert.equal(negado.statusCode, 403, negado.body);
    const comExportar = await pessoaCom({ 'sup-estoque': ['visualizar', 'exportar'] });
    assert.equal((await exportar({ documento: LOTES, formato: 'csv' }, comExportar.token)).statusCode, 200);
  });

  test('módulo desligado para a pessoa: nem a lista', async () => {
    process.env.MAK_STUDIO_LIGADO_PARA = outro.adm.usuario.id;
    try {
      await recusa(gerar(TITULOS), 403, 'modulo_desligado');
      await recusa(chamar('GET', `/plataforma/relatorios?empresa_id=${s.e1.id}`), 403, 'modulo_desligado');
      await recusa(meus(TITULOS), 403, 'modulo_desligado');
    } finally { process.env.MAK_STUDIO_LIGADO_PARA = '*'; }
  });
});

describe('guardados e publicados', () => {
  test('guardar, abrir, trocar e excluir; de outra pessoa ou outro cliente, 404', async () => {
    const colega = await pessoaCom({ [FINANCEIRO]: ['visualizar', 'exportar'] });
    const feito = await ok(meus({ ...TITULOS, nome: '  Julho  ' }), 201);
    assert.deepEqual([feito.nome, feito.pronto, feito.resumo[1].valor], ['Julho', true, 'Contas a pagar e a receber, de 01/07/2027 a 31/07/2027']);
    const abrir = (token) => chamar('POST', '/plataforma/relatorios/gerar', { empresa_id: s.e1.id, salvo: feito.id }, token);
    assert.equal((await ok(abrir())).nome, 'Julho');
    const lista = await ok(chamar('GET', `/plataforma/relatorios?empresa_id=${s.e1.id}`));
    assert.deepEqual(lista.meus.map((m) => [m.id, m.abre, m.painel]), [[feito.id, true, null]]);
    // D-PROD-858: e por que cadastros o painel pode ver só um, sem o que ele já separa.
    const estoque = { ...relatorioVazio('Estoque'), fonte: 'estoque.camadas', colunas: [{ id: 'q', conta: 'soma', campo: 'quantidade' }], grupos: [{ campo: 'produto' }, { campo: 'unidade' }] };
    const soDe = async (mais) => { const g = await ok(meus({ ...estoque, ...mais }), 201); const { meus: agora } = await ok(chamar('GET', `/plataforma/relatorios?empresa_id=${s.e1.id}`)); await chamar('DELETE', `/plataforma/relatorios/meus/${g.id}`); return agora.find((m) => m.id === g.id).so_de; };
    const inteiro = await soDe({});
    assert.ok(['produto_id', 'local_id'].every((c) => inteiro.aceita.includes(c)));
    const fixo = await soDe({ recorte: { local_id: 'x1' } });
    assert.deepEqual([fixo.recorte, fixo.aceita.includes('local_id'), fixo.aceita.includes('produto_id')], [{ local_id: 'x1' }, false, true]);
    // D-PROD-800: a lista já diz o que vai no painel, por que campo separa e se é uma linha do tempo.
    const noPainel = async (grupos) => {
      const d = { ...TITULOS, nome: 'Painel', painel: true, grupos, subtotais: false, ordenar: [], colunas: [{ id: 'quantos', conta: 'contagem' }] };
      const g = await ok(meus(d), 201);
      const { meus: agora } = await ok(chamar('GET', `/plataforma/relatorios?empresa_id=${s.e1.id}`));
      assert.equal((await chamar('DELETE', `/plataforma/relatorios/meus/${g.id}`)).status, 204);
      return agora.find((m) => m.id === g.id).painel;
    };
    assert.deepEqual([await noPainel([{ campo: 'parceiro' }]), await noPainel([{ campo: 'vencimento', por: 'mes' }]), await noPainel([])], [{ grupo: 'parceiro', por_tempo: false }, { grupo: 'vencimento', por_tempo: true }, { grupo: null, por_tempo: false }]);
    await recusa(meus({ ...TITULOS, nome: 'Torto', painel: 'sim' }), 400, 'relatorio_invalido');
    assert.deepEqual((await ok(chamar('GET', `/plataforma/relatorios?empresa_id=${s.e1.id}`, null, colega.token))).meus, []);
    await recusa(abrir(colega.token), 404, 'relatorio_nao_encontrado');
    await recusa(chamar('PUT', `/plataforma/relatorios/meus/${feito.id}`, { documento: TITULOS }, colega.token), 404, 'relatorio_nao_encontrado');
    await recusa(chamar('DELETE', `/plataforma/relatorios/meus/${feito.id}`, null, colega.token), 404, 'relatorio_nao_encontrado');
    await recusa(chamar('DELETE', `/plataforma/relatorios/meus/${feito.id}`, null, outro.token), 404, 'relatorio_nao_encontrado');
    await recusa(meus({ ...TITULOS, nome: 'Julho' }), 409, 'nome_repetido');
    assert.equal((await meus({ ...TITULOS, nome: 'Julho' }, colega.token)).status, 201, 'o nome é por pessoa');
    assert.equal((await ok(chamar('PUT', `/plataforma/relatorios/meus/${feito.id}`, { documento: { ...LISTA, nome: 'Agosto' } }))).nome, 'Agosto');
    assert.equal((await chamar('DELETE', `/plataforma/relatorios/meus/${feito.id}`)).status, 204);
    const [apagado] = await prisma().auditLog.findMany({ where: { cliente_id: s.c, acao: 'relatorio.excluir', entidade_id: feito.id } });
    assert.equal(apagado.dados_anteriores.documento.nome, 'Agosto', 'o que saiu fica no histórico');
  });

  test('rascunho incompleto guarda; sem nome, com forma errada ou com caractere impossível, não; o limite por pessoa vale', async () => {
    const p = await pessoaCom({ [FINANCEIRO]: ['visualizar'] });
    assert.equal((await ok(meus(relatorioVazio('Ideia'), p.token), 201)).pronto, false);
    await recusa(meus(relatorioVazio('  '), p.token), 400, 'relatorio_invalido');
    await recusa(meus({ ...TITULOS, script: 'x' }, p.token), 400, 'relatorio_invalido');
    await recusa(meus({ ...TITULOS, nome: 'a\u0000b' }, p.token), 400, 'texto_invalido');
    await prisma().relatorioSalvo.createMany({ data: Array.from({ length: SALVOS_POR_PESSOA - 1 }, (_, i) => ({ cliente_id: s.c, usuario_id: p.id, nome: `R${i}`, documento: {} })) });
    await recusa(meus({ ...TITULOS, nome: 'Mais um' }, p.token), 409, 'muitos_relatorios');
    // Um documento de formato antigo ou estragado não derruba a lista.
    assert.equal((await ok(chamar('GET', `/plataforma/relatorios?empresa_id=${s.e1.id}`, null, p.token))).meus.length, SALVOS_POR_PESSOA);
  });

  test('publicar como definição divide com quem vê os dados; o teste é só de quem testa; a fazenda fora do acesso não abre', async () => {
    const definir = (metodo, url, corpo, status = 200) => ok(chamar(metodo, url, { operation_id: recibo(), ...corpo }), status);
    const alteracoes = [
      { op: 'escolher_dados', fonte: 'financeiro.titulos' }, { op: 'definir_periodo', periodo: JULHO }, { op: 'agrupar', grupos: [{ campo: 'parceiro' }] }, { op: 'coluna', coluna: { id: 'total', nome: 'Total', conta: 'soma', campo: 'valor' } },
    ];
    let { definicao: d } = await definir('POST', '/studio/definicoes', { tipo: 'relatorio', nome: 'Contas da casa', alteracoes }, 201);
    ({ definicao: d } = await definir('POST', `/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'teste' }));
    const ve = await pessoaCom({ [FINANCEIRO]: ['visualizar'] });
    const naoVe = await pessoaCom({ 'sup-estoque': ['visualizar'] });
    const lista = async (token) => (await ok(chamar('GET', `/plataforma/relatorios?empresa_id=${s.e1.id}`, null, token))).publicados.map((r) => [r.id, r.ambiente]);
    const abrir = (token, extra = {}) => chamar('POST', '/plataforma/relatorios/gerar', { empresa_id: s.e1.id, id: d.id, ...extra }, token);
    assert.deepEqual([await lista(), await lista(ve.token)], [[[d.id, 'teste']], []]);
    await recusa(abrir(ve.token), 404, 'relatorio_nao_encontrado');
    await recusa(abrir(ve.token, { ambiente: 'teste' }), 404, 'relatorio_nao_encontrado');
    ({ definicao: d } = await definir('POST', `/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'todos' }));
    assert.deepEqual([await lista(), await lista(ve.token), await lista(naoVe.token)], [[[d.id, 'real']], [[d.id, 'real']], []]);
    const r = await ok(abrir(ve.token));
    assert.deepEqual([r.nome, r.versao, r.linhas.length > 0], ['Contas da casa', 1, true]);
    await recusa(abrir(naoVe.token), 403, 'relatorio_nao_abre');
    await recusa(chamar('POST', '/plataforma/relatorios/gerar', { empresa_id: outro.e1.id, id: d.id }, outro.token), 404, 'relatorio_nao_encontrado');
    ({ definicao: d } = await definir('PUT', `/studio/definicoes/${d.id}/acesso`, { versao: d.versao, empresas: [s.e2.id], testadores: [] }));
    await recusa(abrir(ve.token), 404, 'relatorio_nao_encontrado');
    assert.equal((await chamar('POST', '/plataforma/relatorios/gerar', { empresa_id: s.e2.id, id: d.id }, ve.token)).status, 200);
    const ruim = await definir('POST', '/studio/definicoes', { tipo: 'relatorio', nome: 'Torto', alteracoes: [{ op: 'escolher_dados', fonte: 'nada.disso' }] }, 201);
    assert.equal((await chamar('POST', `/studio/definicoes/${ruim.definicao.id}/publicar`, { operation_id: recibo(), versao: ruim.definicao.versao, para: 'teste' })).status, 400);
  });
});

describe('para a tela montar (D-PROD-738)', () => {
  test('quem monta vê os rascunhos e o que está fora do ar; arquivado, de outra fazenda ou de outro cliente, não; quem não monta, nada', async () => {
    const definir = (metodo, url, corpo, status = 200) => ok(chamar(metodo, url, { operation_id: recibo(), ...corpo }), status);
    const montados = async (token, empresa = s.e1.id) => (await ok(chamar('GET', `/plataforma/relatorios?empresa_id=${empresa}`, null, token))).montados;
    const nasce = async (nome, documento = TITULOS) => (await definir('POST', '/studio/definicoes', { documento: { ...documento, nome } }, 201)).definicao;
    const [ideia, velho] = [await nasce('Ideia nova'), await nasce('Ideia velha')];
    await definir('PUT', `/studio/definicoes/${velho.id}/situacao`, { versao: velho.versao, situacao: 'arquivado' });
    const [achado] = (await montados()).filter((m) => m.nome.startsWith('Ideia'));
    assert.deepEqual([achado.id, achado.nome, achado.situacao, achado.versao_real, achado.fonte, achado.periodo, achado.abre], [ideia.id, 'Ideia nova', 'rascunho', null, 'financeiro.titulos', JULHO, true]);
    assert.ok(!(await montados()).some((m) => m.id === velho.id));
    // O arquivado não se perde: aparece na lista dele e volta como estava, sem publicar nada sozinho.
    const arquivados = async (token = s.token, empresa = s.e1.id) => (await ok(chamar('GET', `/plataforma/relatorios/arquivados?empresa_id=${empresa}`, null, token))).arquivados;
    const [guardado] = await arquivados();
    assert.deepEqual([guardado.id, guardado.nome, guardado.painel, guardado.versao_teste], [velho.id, 'Ideia velha', false, null]);
    assert.deepEqual([await arquivados(outro.token, outro.e1.id), await arquivados((await pessoaCom({ [FINANCEIRO]: ['visualizar'] })).token)], [[], []]);
    await definir('PUT', `/studio/definicoes/${velho.id}/situacao`, { versao: guardado.versao, situacao: 'rascunho' });
    assert.deepEqual([(await arquivados()).length, (await montados()).find((m) => m.id === velho.id)?.situacao], [0, 'rascunho']);
    const soVe = await pessoaCom({ [FINANCEIRO]: ['visualizar'] });
    assert.deepEqual([await montados(soVe.token), await montados(outro.token, outro.e1.id)], [[], []]);
    let d = await nasce('Só da outra fazenda');
    ({ definicao: d } = await definir('PUT', `/studio/definicoes/${d.id}/acesso`, { versao: d.versao, empresas: [s.e2.id], testadores: [] }));
    assert.deepEqual([(await montados()).some((m) => m.id === d.id), (await montados(s.token, s.e2.id)).some((m) => m.id === d.id)], [false, true]);
  });

  test('o montador entrega só o que a pessoa vê, e o que ela pode fazer; a tela confere igual ao servidor', async () => {
    const tudo = await ok(chamar('GET', '/plataforma/relatorios/montador'));
    assert.deepEqual([tudo.pode, Object.keys(tudo.existe)], [{ ver: true, montar: true, publicar: true }, ['fontes', 'indicadores']]);
    assert.equal(conferirRelatorio(TITULOS, { existe: tudo.existe }).ok, true);
    const ve = await pessoaCom({ [FINANCEIRO]: ['visualizar'] });
    const dela = await ok(chamar('GET', '/plataforma/relatorios/montador', null, ve.token));
    assert.deepEqual([dela.pode, Boolean(dela.existe.fontes['financeiro.titulos']), dela.existe.fontes['estoque.camadas'], dela.existe.indicadores['estoque.valor']], [{ ver: false, montar: false, publicar: false }, true, undefined, undefined]);
    assert.equal(conferirRelatorio(LOTES, { existe: dela.existe }).ok, false);
    // Publicar não pede montar: é a mesma regra da rota que publica.
    const soPublica = await pessoaCom({ [FINANCEIRO]: ['visualizar'], 'mak-studio': ['visualizar', 'publicar'] });
    assert.deepEqual((await ok(chamar('GET', '/plataforma/relatorios/montador', null, soPublica.token))).pode, { ver: true, montar: false, publicar: true });
    process.env.MAK_STUDIO_LIGADO_PARA = outro.adm.usuario.id;
    try { await recusa(chamar('GET', '/plataforma/relatorios/montador'), 403, 'modulo_desligado'); } finally { process.env.MAK_STUDIO_LIGADO_PARA = '*'; }
  });
});

describe('a revisão independente, pelas rotas', () => {
  test('3 e 9: documento fundo demais nem entra; um guardado estragado não derruba a lista; filtro pela metade guarda e responde', async () => {
    let fundo = '1';
    for (let i = 0; i < 3000; i += 1) fundo = [fundo];
    const ruim = { ...LISTA, colunas: [{ id: 'f', nome: 'F', formula: { op: 'somar', args: fundo } }] };
    await recusa(gerar(ruim), 400, 'relatorio_nao_abre');
    await recusa(meus(ruim), 400, 'relatorio_invalido');
    const p = await pessoaCom({ [FINANCEIRO]: ['visualizar'] });
    const estragados = [{}, [], 'x', { ...LISTA, colunas: [null] }, { ...LISTA, grupos: 5 }];
    await prisma().relatorioSalvo.createMany({ data: estragados.map((documento, i) => ({ cliente_id: s.c, usuario_id: p.id, nome: `E${i}`, documento })) });
    const lista = await ok(chamar('GET', `/plataforma/relatorios?empresa_id=${s.e1.id}`, null, p.token));
    assert.deepEqual(lista.meus.map((m) => m.abre), estragados.map(() => false));
    for (const m of lista.meus) assert.equal((await chamar('GET', `/plataforma/relatorios/meus/${m.id}`, null, p.token)).status, 200);
    const meio = await ok(meus({ ...LISTA, nome: 'Pela metade', se: { e: 5 } }, p.token), 201);
    assert.deepEqual([meio.pronto, meio.resumo.find((l) => l.rotulo === 'Filtro').valor], [false, '(incompleta)']);
    assert.deepEqual((await ok(chamar('GET', `/plataforma/relatorios/meus/${meio.id}`, null, p.token))).documento.nome, 'Pela metade');
  });

  test('8: tipo trocado em qualquer campo do corpo volta como recusa', async () => {
    const T = { toString: 1 };
    for (const c of [{ id: T, campo: 'valor' }, { id: 'x', campo: T }, { id: 'x', percentual: T }, { id: 'x', nome: 'x', formula: { op: T } }]) await recusa(gerar({ ...LISTA, colunas: [c], ordenar: [] }), 400, 'relatorio_nao_abre');
    for (const se of [{ campo: T, op: 'igual', valor: '1' }, { campo: 'valor', op: T, valor: '1' }]) await recusa(gerar({ ...LISTA, se }), 400, 'relatorio_nao_abre');
  });

  test('14 e 16: o arquivo diz o período de cada indicador e quantos não saíram; o resumo não conta o nome do que ela não vê', async () => {
    const p = await pessoaCom({ [FINANCEIRO]: ['visualizar', 'exportar'], 'sup-estoque': ['visualizar'] });
    const documento = { ...LISTA, indicadores: ['financeiro.a_pagar_no_periodo', 'estoque.valor'] };
    const r = await exportar({ documento, formato: 'xlsx' }, p.token);
    assert.equal(r.statusCode, 200, r.body);
    const texto = JSON.stringify(lerXlsx(abrirZip(r.rawPayload)).abas[1].linhas);
    assert.match(texto, /, 01\/07\/2027 a 31\/07\/2027"/);
    assert.match(texto, /1, por falta de permissão para exportar/);
    assert.doesNotMatch(texto, /Valor em estoque/);
    const guardado = await ok(meus({ ...relatorioVazio('Curioso'), fonte: 'patrimonio.manutencoes', colunas: [{ id: 'x', campo: 'mao_de_obra' }] }, p.token), 201);
    assert.doesNotMatch(JSON.stringify(guardado.resumo), /Manuten|Mão/);
  });

  test('10: trabalho demais é recusado antes de começar', async () => {
    const { trabalhoDe, TRABALHO_MAXIMO } = await import('../src/plataforma/relatorios/gerar.js');
    const formula = (n) => (n ? { op: 'somar', args: [formula(n - 1), { campo: 'valor' }] } : { campo: 'valor' });
    const pesado = { ...LISTA, colunas: Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, nome: 'x', formula: formula(9) })) };
    assert.ok(trabalhoDe(pesado, 50_000) > TRABALHO_MAXIMO);
    assert.ok(trabalhoDe({ ...LISTA, colunas: Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, campo: 'valor' })) }, 100_000) < TRABALHO_MAXIMO, 'o uso de gente cabe');
  });
});

describe('exportar', () => {
  test('CSV e planilha com todas as linhas e o mesmo total da tela; quem levou fica no histórico', async () => {
    const tela = await ok(gerar(LISTA));
    const csv = await exportar({ documento: LISTA, formato: 'csv' });
    assert.equal(csv.statusCode, 200, csv.body);
    assert.match(csv.headers['content-type'], /^text\/csv/);
    assert.equal(csv.headers['content-disposition'], 'attachment; filename="contas-2027-06-15.csv"');
    const linhas = csv.body.split('\r\n');
    assert.equal(linhas[0], '\ufeffVencimento;Parceiro;Valor (BRL)');
    assert.equal(linhas.length, tela.linhas_no_total + 3);
    assert.equal(linhas.at(-2), `Total;;${Number(tela.total.valores.valor).toFixed(2).replace('.', ',')}`);
    const xlsx = await exportar({ documento: LISTA, formato: 'xlsx' });
    const { abas } = lerXlsx(abrirZip(xlsx.rawPayload));
    assert.deepEqual(abas.map((a) => [a.nome, a.linhas.length > 1]), [['Relatório', true], ['Sobre', true]]);
    assert.equal(abas[0].linhas.length, tela.linhas_no_total + 2);
    assert.match(JSON.stringify(abas[1].linhas), /01\/07\/2027 a 31\/07\/2027/);
    const levou = await prisma().auditLog.findMany({ where: { cliente_id: s.c, acao: 'relatorio.exportar' }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(levou.slice(-2).map((a) => [a.dados_novos.formato, a.dados_novos.fonte, a.dados_novos.linhas]), [['csv', 'financeiro.titulos', tela.linhas_no_total], ['xlsx', 'financeiro.titulos', tela.linhas_no_total]]);
  });

  test('nome cadastrado como fórmula sai como texto', async () => {
    await prisma().estoqueLoteNota.updateMany({ where: { cliente_id: s.c, produto_id: s.arla.id }, data: { produto_nome: '=HYPERLINK("http://x")' } });
    const csv = await exportar({ documento: { ...LOTES, grupos: [], colunas: [{ id: 'p', campo: 'produto' }], se: { campo: 'produto_id', op: 'igual', valor: s.arla.id } }, formato: 'csv' });
    assert.match(csv.body, /\r\n"'=HYPERLINK\(""http:\/\/x""\)"\r\n/);
  });
});

test('com o papel de produção (não é dono das tabelas): guardar, listar, abrir, trocar e excluir', async () => {
  await comPapelNaoDono(async () => {
    const r = await ok(meus({ ...TITULOS, nome: 'Papel' }), 201);
    assert.equal((await ok(chamar('POST', '/plataforma/relatorios/gerar', { empresa_id: s.e1.id, salvo: r.id }))).nome, 'Papel');
    await ok(chamar('PUT', `/plataforma/relatorios/meus/${r.id}`, { documento: { ...LISTA, nome: 'Papel' } }));
    assert.equal((await exportar({ salvo: r.id, formato: 'xlsx' })).statusCode, 200);
    assert.equal((await chamar('DELETE', `/plataforma/relatorios/meus/${r.id}`)).status, 204);
  }, { exigirRls: ['RelatorioSalvo'] });
});
