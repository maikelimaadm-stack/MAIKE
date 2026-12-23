/**
 * D-PROD-840 — o indicador que a pessoa cria de um relatório, contra PostgreSQL e pelas rotas reais: o número é o do relatório,
 * com a permissão de quem abre, e serve para a automação. "Hoje" da fazenda = 2027-06-15.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { aplicarNaAutomacao, automacaoVazia, conferirAutomacao, encontrar } from '../../compartilhado/plataforma/automacoes/index.js';
import { aplicarNoRelatorio, colunasDoIndicador, conferirRelatorio, montarRelatorio, relatorioVazio, resumirRelatorio } from '../../compartilhado/plataforma/relatorios/index.js';
import { lerSituacoes } from '../src/plataforma/automacoes/situacoes.js';
import { calcularIndicadores } from '../src/plataforma/indicadores/calcularIndicadores.js';
import { indicadoresDosRelatorios } from '../src/plataforma/indicadores/indicadorDaPessoa.js';
import { existePara } from '../src/plataforma/porta/existePara.js';
import { oQueVe } from '../src/plataforma/porta/visibilidade.js';
import { portaMaike } from '../src/plataforma/porta/portaMaike.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { montarAbastecimento, prisma } from './patrimonioP1AbastecimentoCenario.mjs';

const ligadoAntes = process.env.MAK_STUDIO_LIGADO_PARA;
let app;
let s;
let outro;
const chamar = async (method, url, payload, token = s.token) => { const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) }); return { status: r.statusCode, corpo: r.body ? r.json() : null }; };
const ok = async (p, status = 200) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.corpo)); return r.corpo; };
const JULHO = { tipo: 'intervalo', de: '2027-07-01', ate: '2027-07-31' };
const CONTAS = { ...relatorioVazio('Contas do mês'), fonte: 'financeiro.titulos', periodo: JULHO, grupos: [{ campo: 'parceiro' }], colunas: [
  { id: 'total', nome: 'Total', conta: 'soma', campo: 'valor' }, { id: 'n', nome: 'Quantas', conta: 'contagem' }, { id: 'media', nome: 'Por conta', formula: { op: 'dividir', args: [{ campo: 'total' }, { campo: 'n' }] } },
  { id: 'parte', percentual: 'total' }, { id: 'soma', acumulado: 'total' }] };
const com = (doc, coluna, meta) => ({ ...doc, indicador: { coluna, ...(meta ? { meta } : {}) } });
const listar = (token) => ok(chamar('GET', `/plataforma/indicadores?empresa_id=${s.e1.id}`, null, token)).then((r) => r.indicadores);
const valores = (ids, q = '', token = s.token) => ok(chamar('GET', `/plataforma/indicadores/valores?empresa_id=${s.e1.id}&ids=${ids}${q}`, null, token)).then((r) => r.indicadores);
const totalDe = async (documento, coluna) => (await ok(chamar('POST', '/plataforma/relatorios/gerar', { empresa_id: s.e1.id, documento }))).total.valores[coluna];
const guardar = async (documento, token) => (await ok(chamar('POST', '/plataforma/relatorios/meus', { documento }, token), 201)).relatorio ?? null;
const pessoaCom = (telas) => s.conta({ modulos_permitidos: ['gestao-rural', 'suporte-mapa'], permissoes_telas: telas.map((tela_id) => ({ tela_id, visualizar: true })) });
const publicar = async (documento, nome) => {
  const def = (method, url, corpo, status) => ok(chamar(method, url, { operation_id: `op-${randomUUID()}`, ...corpo }), status);
  let { definicao: d } = await def('POST', '/studio/definicoes', { documento: { ...documento, nome } }, 201);
  ({ definicao: d } = await def('POST', `/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'teste' }));
  ({ definicao: d } = await def('POST', `/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'todos' }));
  return d;
};

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  s = await montarAbastecimento(app);
  outro = await montarAbastecimento(app);
  await s.compraP3(s.e1, s.diesel, s.local2, { quantidade: '10', preco: '7.33' });
  await s.compraP3(s.e1, s.diesel, s.local2, { quantidade: '3', preco: '10.01' });
  process.env.MAK_STUDIO_LIGADO_PARA = '*';
});
after(async () => {
  if (ligadoAntes === undefined) delete process.env.MAK_STUDIO_LIGADO_PARA; else process.env.MAK_STUDIO_LIGADO_PARA = ligadoAntes;
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('a definição', () => {
  const existe = () => portaMaike.existePara();
  const problemas = (doc) => conferirRelatorio(doc, { existe: existe() }).problemas.map((p) => [p.caminho, p.impede]);
  test('só vira indicador a coluna que tem um total; a conta entre colunas vai junto', () => {
    assert.deepEqual(colunasDoIndicador(CONTAS, existe()).map((c) => c.id), ['total', 'n', 'media']);
    assert.deepEqual(problemas(com(CONTAS, 'media')), []);
    assert.deepEqual(problemas(com(CONTAS, 'parte')), [['indicador.coluna', 'publicacao']]);
    assert.deepEqual(problemas(com(CONTAS, 'nada')), [['indicador.coluna', 'publicacao']]);
    const lista = { ...CONTAS, grupos: [], colunas: [{ id: 'valor', campo: 'valor', total: 'soma' }, { id: 'quem', campo: 'parceiro', total: 'contagem' }, { id: 'venc', campo: 'vencimento' }] };
    assert.deepEqual(colunasDoIndicador(lista, existe()).map((c) => c.id), ['valor', 'quem'], 'sem total não há um número só');
    const seEntre = { ...CONTAS, colunas: [...CONTAS.colunas, { id: 'se', nome: 'Se', formula: { op: 'se', condicao: { campo: 'n', op: 'maior', valor: '1' }, args: [{ campo: 'total' }, { campo: 'total' }] } }] };
    assert.deepEqual(conferirRelatorio(seEntre, { existe: existe() }).problemas, []);
    assert.ok(!colunasDoIndicador(seEntre, existe()).some((c) => c.id === 'se'));
  });
  test('a forma é fechada, e tirar a coluna tira o indicador', () => {
    for (const [doc, onde] of [[{ ...CONTAS, indicador: 'total' }, 'indicador'], [{ ...CONTAS, indicador: { coluna: 'total', x: 1 } }, 'indicador'], [com(CONTAS, 'total', { valor: '5,5', quando: 'ate' }), 'indicador.meta'], [com(CONTAS, 'total', { valor: '5', quando: 'talvez' }), 'indicador.meta']]) assert.deepEqual(problemas(doc), [[onde, 'rascunho']]);
    const aplicar = (doc, ...a) => { const r = aplicarNoRelatorio(doc, a); assert.ok(r.ok, JSON.stringify(r)); return r.definicao; };
    const d = aplicar(CONTAS, { op: 'definir_indicador', indicador: { coluna: 'n', meta: { valor: '10', quando: 'ate' } } });
    assert.equal(resumirRelatorio(d, existe()).find((x) => x.rotulo === 'Indicador').valor, 'o total de Quantas, com meta: até 10');
    assert.equal('indicador' in aplicar(d, { op: 'remover_coluna', id: 'n' }), false);
    assert.equal('indicador' in aplicar(d, { op: 'definir_indicador', indicador: null }), false);
    assert.equal('indicador' in aplicar(d, { op: 'escolher_dados', fonte: 'estoque.camadas' }), false);
  });
});

describe('a conta, com dados escolhidos', () => {
  const campos = [{ id: 'dia', nome: 'Dia', tipo: 'data' }, { id: 'quem', nome: 'Quem', tipo: 'texto' }, { id: 'valor', nome: 'Valor', tipo: 'decimal', casas: 2, grandeza: 'dinheiro', unidade_de: 'moeda' }, { id: 'moeda', nome: 'Moeda', tipo: 'texto' },
    { id: 'qtd', nome: 'Quantidade', tipo: 'decimal', casas: 2, unidade_de: 'un' }, { id: 'un', nome: 'Unidade', tipo: 'texto' }, { id: 'bem_id', nome: 'Máquina', tipo: 'codigo', cadastro: 'patrimonio.bens' }].map((c) => ({ caminho: c.id, ...c }));
  let linhas = [];
  const fonte = { id: 't.gastos', modulo: 'estoque', nome: 'Gastos', natureza: 'fato', data: 'dia', ver: [], telas: [], chave: ['dia'], campos,
    ler: async ({ periodo, recorte }) => linhas.filter((l) => Object.entries(recorte ?? {}).every(([k, v]) => l[k] === v) && (!periodo || ((!periodo.de || l.dia >= periodo.de) && l.dia <= periodo.ate))) };
  const catalogo = new Map([[fonte.id, fonte]]);
  const pessoa = { clienteId: 'c', permite: () => true, fatos: () => [], podeFazer: () => false, modulos: () => [] };
  const MES = { tipo: 'mes_atual' };
  const doc = (coluna, resto = {}) => ({ ...relatorioVazio('Gastos'), fonte: fonte.id, periodo: MES, colunas: [coluna], indicador: { coluna: coluna.id }, ...resto });
  const linha = (l) => ({ dia: '2026-12-05', quem: 'A', valor: '0', moeda: 'BRL', qtd: '0', un: 'L', bem_id: 'b1', ...l });
  const calcular = async (documentos, o = {}) => {
    const existe = existePara({ catalogo, indicadores: new Map() }, pessoa);
    for (const d of documentos) assert.deepEqual(conferirRelatorio(d, { existe }).problemas, []);
    const indicadores = indicadoresDosRelatorios(documentos.map((documento, i) => ({ id: `x${i}`, documento })), 'publicado', { existe, catalogo });
    const r = await calcularIndicadores({ tx: {}, clienteId: 'c', empresaId: 'e', hoje: '2026-12-23', moeda: 'BRL', casasDaMoeda: () => 2, catalogo, permite: () => true, indicadores, ids: [...indicadores.keys()], ...o });
    const relatorio = montarRelatorio({ ...documentos[0], indicador: undefined }, { linhas }, { existe, hoje: '2026-12-23' });
    return { itens: r.indicadores, i: r.indicadores[0], total: relatorio.total.valores[documentos[0].colunas[0].id] };
  };

  test('responde o mesmo que o total do relatório: zero em outra unidade, contagem e texto vazio', async () => {
    linhas = [linha({ qtd: '150' }), linha({ qtd: '0', un: 'KG' })];
    let r = await calcular([doc({ id: 'q', campo: 'qtd', total: 'soma' })]);
    assert.deepEqual([Number(r.i.valor), r.i.unidade, Number(r.total)], [150, 'L', 150]);
    linhas = [linha({ qtd: '0', un: 'KG' }), linha({ qtd: '150' })];
    assert.equal((await calcular([doc({ id: 'q', campo: 'qtd', total: 'soma' })])).i.unidade, 'L', 'a unidade é a de quem tem valor');
    linhas = [linha({ qtd: '10' }), linha({ qtd: '5', un: 'KG' })];
    r = await calcular([doc({ id: 'q', campo: 'qtd', total: 'soma' })]);
    assert.deepEqual([r.i.valor, r.i.motivo, r.total], [null, 'UNIDADES_MISTURADAS', null]);
    r = await calcular([doc({ id: 'q', nome: 'Q', conta: 'contagem_distinta', campo: 'qtd' }, { grupos: [{ campo: 'quem' }] })]);
    assert.deepEqual([Number(r.i.valor), r.i.unidade, Number(r.total)], [2, null, 2]);
    linhas = [linha({ quem: '' }), linha({ quem: 'A' })];
    r = await calcular([doc({ id: 'p', campo: 'quem', total: 'contagem' })]);
    assert.deepEqual([Number(r.i.valor), Number(r.total)], [1, 1]);
  });
  test('um relatório que começa no ano 1026 fica sem comparação, e não derruba os outros', async () => {
    linhas = [linha({ valor: '40' }), linha({ valor: '10', dia: '2026-11-05' })];
    const { itens } = await calcular([doc({ id: 'v', campo: 'valor', total: 'soma' }), doc({ id: 'v', campo: 'valor', total: 'soma' }, { periodo: { tipo: 'intervalo', de: '1026-12-01', ate: '2026-12-23' } })], { comparar: 'periodo_anterior' });
    assert.deepEqual(itens.map((i) => [Number(i.valor), i.comparacao && Number(i.comparacao.valor)]), [[40, 10], [50, null]]);
  });
  test('não compara litro com quilo, nem a meta com outro número que não o dela', async () => {
    linhas = [linha({ qtd: '10' }), linha({ qtd: '100', un: 'KG', dia: '2026-11-05' })];
    const { i } = await calcular([doc({ id: 'q', campo: 'qtd', total: 'soma' })], { comparar: 'periodo_anterior' });
    assert.deepEqual([Number(i.valor), i.comparacao.valor, i.comparacao.motivo, i.comparacao.variacao_percentual], [10, null, 'UNIDADES_MISTURADAS', null]);
    linhas = [linha({ valor: '4000' }), linha({ valor: '300', bem_id: 'b2' })];
    const comMeta = (meta) => [{ ...doc({ id: 'v', campo: 'valor', total: 'soma' }), indicador: { coluna: 'v', meta } }];
    assert.deepEqual((await calcular(comMeta({ valor: '4100', quando: 'ate' }))).i.meta, { valor: '4100', quando: 'ate', percentual: '104.9', bateu: false });
    assert.equal((await calcular(comMeta({ valor: '4100', quando: 'ate' }), { recorte: { bem_id: 'b1' } })).i.meta, null, 'a meta é da fazenda, e não de uma máquina');
    linhas = [linha({ valor: '-150' })];
    assert.deepEqual((await calcular(comMeta({ valor: '-100', quando: 'a_partir' }))).i.meta, { valor: '-100', quando: 'a_partir', percentual: null, bateu: false });
  });
  test('a origem do aviso leva os dados: mudar a lista ou o campo do relatório muda a origem', () => {
    const existe = existePara({ catalogo, indicadores: new Map() }, pessoa);
    const origem = (d) => [...oQueVe({ catalogo, indicadores: indicadoresDosRelatorios([{ id: 'x', documento: d }], 'publicado', { existe, catalogo }) }, pessoa).indicadores][0];
    const soma = { id: 'v', campo: 'valor', total: 'soma' };
    assert.match(origem(doc(soma)), /^indicador:proprio\.d_x#[0-9a-f]{12}$/);
    assert.equal(origem(doc(soma)), origem({ ...doc(soma), nome: 'Outro nome', indicador: { coluna: 'v', meta: { valor: '9', quando: 'ate' } } }), 'o nome e a meta não mudam de onde vem');
    assert.notEqual(origem(doc(soma)), origem(doc({ id: 'v', campo: 'qtd', total: 'soma' })));
    assert.notEqual(origem(doc(soma)), origem(doc(soma, { se: { campo: 'quem', op: 'igual', valor: 'A' } })), 'o filtro também conta o que há por trás');
  });
  test('quantos é inteiro, e a meta pode ter casas', () => {
    const existe = { fontes: {}, fatos: {}, operacoes: {}, indicadores: { x: { nome: 'Quantos', modulo: 'm', tipo: 'inteiro', casas: 0, com_periodo: false, recortes: [], proprio: true, meta: { valor: '1.5', quando: 'a_partir' } } } };
    const d = { ...automacaoVazia('A'), quando: { tipo: 'horario', hora: 7 }, olhar: { indicador: 'x' }, se: { campo: 'valor', op: 'maior', valor: { campo: 'meta' } }, entao: [{ id: 'a', tipo: 'avisar', titulo: 'Passou de {meta}', texto: '{valor}', categoria: 'informacao', prioridade: 'normal', juntar: false, para: { quem: 'eu' } }] };
    assert.deepEqual(conferirAutomacao(d, { existe }).problemas, []);
    assert.deepEqual([1, 2].map((valor) => encontrar(d, [{ _id: 'indicador', valor: String(valor), meta: '1.5' }], { existe, hoje: '2026-12-23' }).length), [0, 1]);
  });
  test('documento torto feito à mão é recusado, e não quebra', () => {
    const existe = existePara({ catalogo, indicadores: new Map() }, pessoa);
    assert.equal(conferirRelatorio({ ...doc({ id: 'v', campo: 'valor', total: 'soma' }), colunas: [null] }, { existe }).ok, false);
  });
});

describe('o valor', () => {
  test('é o total do relatório, com o período dele e a meta; outro período não se compara com a meta', async () => {
    await guardar({ ...com(CONTAS, 'total', { valor: '100', quando: 'ate' }) });
    await guardar({ ...com(CONTAS, 'media'), nome: 'Conta média' });
    const meus = (await listar()).filter((i) => i.proprio);
    assert.deepEqual(meus.map((i) => [i.nome, i.modulo, i.periodo_padrao, i.relatorio.de, i.meta]).sort(), [['Conta média', 'financeiro', JULHO, 'salvo', null], ['Contas do mês', 'financeiro', JULHO, 'salvo', { valor: '100', quando: 'ate' }]]);
    const [total, media] = await valores([...meus].sort((a, b) => b.nome.length - a.nome.length).map((i) => i.id).join(','));
    const doRelatorio = await totalDe(CONTAS, 'total');
    assert.deepEqual([total.situacao, Number(total.valor), total.casas, total.moeda, total.periodo], ['OK', Number(doRelatorio), 2, 'BRL', { de: '2027-07-01', ate: '2027-07-31' }]);
    assert.ok(Math.abs(Number(media.valor) - Number(await totalDe(CONTAS, 'media'))) < 0.01);
    assert.deepEqual(total.meta, { valor: '100', quando: 'ate', percentual: Number(doRelatorio).toFixed(1), bateu: Number(doRelatorio) <= 100 });
    const [agosto] = await valores(total.id, '&periodo=intervalo&de=2027-08-01&ate=2027-08-31&comparar=periodo_anterior');
    assert.deepEqual([agosto.meta, Number(agosto.comparacao.valor)], [null, Number(doRelatorio)], 'o vencimento já está escrito: compara com julho inteiro');
  });
  test('o filtro, o recorte e a lista sem período também; pelo que já vem escolhido não se separa', async () => {
    const lotes = { ...relatorioVazio('Diesel em estoque'), fonte: 'estoque.camadas', recorte: { produto_id: s.diesel.id }, se: { campo: 'quantidade', op: 'maior', valor: '0' }, grupos: [{ campo: 'unidade' }], colunas: [{ id: 'saldo', nome: 'Saldo', conta: 'soma', campo: 'quantidade' }] };
    await guardar(com(lotes, 'saldo'));
    const i = (await listar()).find((x) => x.nome === 'Diesel em estoque');
    assert.deepEqual([i.periodo_padrao, i.recortes.map((r) => r.campo)], [null, ['local_id']]);
    const [r] = await valores(i.id);
    const [certo] = await prisma().$queryRaw`SELECT sum(quantidade_disponivel)::text AS q FROM "EstoqueLoteNota" WHERE cliente_id = ${s.c} AND empresa_id = ${s.e1.id} AND produto_id = ${s.diesel.id} AND quantidade_disponivel > 0`;
    assert.deepEqual([Number(r.valor), r.unidade, r.periodo], [Number(certo.q), 'L', null]);
    await guardar({ ...com(lotes, 'saldo'), nome: 'Tudo', recorte: {} });
    const [tudo] = await valores((await listar()).find((x) => x.nome === 'Tudo').id);
    assert.deepEqual([tudo.situacao, tudo.motivo], ['SEM_VALOR', 'UNIDADES_MISTURADAS'], 'litro com quilo não dá um número');
    const [so] = await valores(i.id, `&local_id=${s.local2.id}`);
    assert.ok(Number(so.valor) <= Number(r.valor));
    assert.equal((await chamar('GET', `/plataforma/indicadores/valores?empresa_id=${s.e1.id}&ids=${i.id}&produto_id=${s.diesel.id}`)).status, 400);
  });
  test('o de todos chega a quem vê os dados; o só meu, a mais ninguém', async () => {
    const d = await publicar(com(CONTAS, 'n'), 'Contas da casa');
    const id = `proprio.d_${d.id}`;
    const doFinanceiro = await pessoaCom(['ges-lancamentos-financeiros']);
    const doEstoque = await pessoaCom(['ges-estoque']);
    assert.deepEqual((await listar(doFinanceiro.token)).filter((i) => i.proprio).map((i) => i.id), [id]);
    assert.deepEqual((await listar(doEstoque.token)).filter((i) => i.proprio), []);
    assert.equal((await valores(id, '', doFinanceiro.token))[0].situacao, 'OK');
    assert.equal((await chamar('GET', `/plataforma/indicadores/valores?empresa_id=${s.e1.id}&ids=${id}`, null, doEstoque.token)).status, 400);
    const alheio = await chamar('GET', `/plataforma/indicadores?empresa_id=${outro.e1.id}`, null, outro.token);
    assert.deepEqual(alheio.corpo.indicadores.filter((i) => i.proprio), []);
    assert.equal((await chamar('GET', `/plataforma/indicadores?empresa_id=${outro.e1.id}`)).status, 404);
    assert.ok((await ok(chamar('GET', '/plataforma/indicadores'))).indicadores.every((i) => !i.proprio), 'sem a fazenda, só os do sistema');
    const { existe } = await ok(chamar('GET', '/plataforma/relatorios/montador'));
    assert.deepEqual(Object.keys(existe.indicadores).filter((k) => k.startsWith('proprio.')), [id], 'o só meu não entra em automação nem no relatório de todos');
  });
  test('a automação avisa quando passa da meta', async () => {
    const d = await publicar(com(CONTAS, 'total', { valor: '50', quando: 'ate' }), 'Gasto com meta');
    const contexto = { requestId: 'req-1', aparelhoId: null, auth: { clienteId: s.c, usuarioId: s.adm.usuario.id, login: s.adm.usuario.login } };
    const pessoa = await portaMaike.pessoaComModulos(contexto, s.e1.id);
    const existe = portaMaike.existePara(pessoa);
    const r = aplicarNaAutomacao(automacaoVazia('Passou'), [{ op: 'no_horario', hora: 7 }, { op: 'olhar_indicador', indicador: `proprio.d_${d.id}`, periodo: JULHO }, { op: 'definir_condicao', condicao: { campo: 'valor', op: 'maior', valor: { campo: 'meta' } } }, { op: 'avisar', aviso: { categoria: 'financeiro', prioridade: 'normal', titulo: 'Passou da meta', texto: '{valor} de {meta}' } }]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(conferirAutomacao(r.definicao, { existe }).problemas, []);
    const ler = (doc) => portaMaike.emLeitura(pessoa, s.e1.id, (f) => lerSituacoes({ doc, existe, porta: portaMaike, pessoa, f }));
    assert.equal((await ler(r.definicao)).situacoes.length, 1);
    assert.equal((await ler({ ...r.definicao, se: { campo: 'valor', op: 'menor', valor: { campo: 'meta' } } })).situacoes.length, 0);
    // A meta de julho não serve para o ano: quem cita a meta fica no período do relatório.
    const noAno = { ...r.definicao, olhar: { ...r.definicao.olhar, periodo: { tipo: 'ano_atual' } } };
    assert.deepEqual(conferirAutomacao(noAno, { existe }).problemas.map((p) => p.codigo), ['meta']);
    assert.deepEqual(conferirAutomacao({ ...noAno, se: { campo: 'valor', op: 'maior', valor: '50' }, entao: noAno.entao.map((a) => ({ ...a, texto: '{valor}' })) }, { existe }).problemas, []);
  });
});
