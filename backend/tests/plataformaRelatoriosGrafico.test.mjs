/** D-PROD-799 — o gráfico do relatório, sem banco: a conferência, os pontos, o que não cabe e o que não se desenha. */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { OUTROS, TIPOS_DE_GRAFICO, aplicarNoRelatorio, conferirRelatorio, montarGrafico, montarRelatorio, paraQuemAbre, relatorioVazio, resumirRelatorio, seSomaNoGrafico, vocabularioDoRelatorio } from '../../compartilhado/plataforma/relatorios/index.js';

const VENDAS = {
  nome: 'Vendas', modulo: 'studio', natureza: 'cadastro', periodo_livre: true, data: null, datas: ['dia'], registro: 'V', chave: null,
  campos: [
    { id: 'dia', nome: 'Dia', tipo: 'data' }, { id: 'especie', nome: 'Espécie', tipo: 'texto' }, { id: 'cliente', nome: 'Cliente', tipo: 'texto' }, { id: 'moeda', nome: 'Moeda', tipo: 'texto' },
    { id: 'm3', nome: 'Volume', tipo: 'decimal', casas: 2, grandeza: 'volume', unidade: 'm3' }, { id: 'perda', nome: 'Perda', tipo: 'decimal', casas: 2, grandeza: 'volume', unidade: 'm3' },
    { id: 'valor', nome: 'Valor', tipo: 'decimal', casas: 2, grandeza: 'dinheiro', unidade_de: 'moeda' },
  ],
};
const existe = { fontes: { vendas: VENDAS }, fatos: {}, operacoes: {}, pessoas: null, indicadores: {} };
const v = (dia, especie, m3, o = {}) => ({ dia, especie, cliente: 'A', m3, perda: '1', valor: '10', moeda: 'BRL', ...o });
const doc = (grafico, o = {}) => ({ ...relatorioVazio('G'), fonte: 'vendas', grupos: [{ campo: 'especie' }], colunas: [{ id: 'm3', conta: 'soma', campo: 'm3' }, { id: 'n', conta: 'contagem' }, { id: 'med', conta: 'media', campo: 'm3' }, { id: 'perda', conta: 'soma', campo: 'perda' }, { id: 'rs', conta: 'soma', campo: 'valor' }], grafico, ...o });
const erros = (d) => conferirRelatorio(d, { existe }).problemas.map((p) => `${p.caminho}:${p.codigo}`);
const desenhar = (d, linhas) => { assert.deepEqual(erros(d), []); return montarGrafico(d, montarRelatorio(d, { linhas }, { existe, hoje: '2027-06-15' })); };
const g = (tipo, ...colunas) => ({ tipo, colunas });
const pontos = (r) => r.pontos.map((p) => [p.valor, ...r.series.map((s) => p.valores[s.id])]);

describe('conferência', () => {
  test('sem gráfico, nada muda; com gráfico, pede grupo, número e uma medida só', () => {
    assert.deepEqual(erros(doc(undefined)), []);
    assert.deepEqual(erros(doc(null)), []);
    for (const tipo of TIPOS_DE_GRAFICO) assert.deepEqual(erros(doc(g(tipo, 'm3'))), []);
    assert.deepEqual(erros(doc(g('colunas', 'm3', 'perda'))), []);
    assert.deepEqual(erros(doc(g('colunas', 'm3', 'rs'))), ['grafico.colunas:grafico'], 'volume e dinheiro não dividem um eixo');
    assert.deepEqual(erros(doc(g('pizza', 'med'))), ['grafico.colunas:grafico'], 'média não se parte em fatias');
    assert.deepEqual(erros(doc(g('pizza', 'm3', 'perda'))), ['grafico.colunas:grafico']);
    assert.deepEqual(erros(doc(g('colunas', 'sumiu'))), ['grafico.colunas[0]:campo_desconhecido']);
    assert.deepEqual(erros(doc(g('colunas'))), ['grafico.colunas:falta']);
    assert.deepEqual(erros(doc(g('colunas', 'm3'), { grupos: [] })), ['grafico:grafico']);
    assert.deepEqual(erros(doc(g('colunas', 'm3', 'perda'), { grupos: [{ campo: 'especie' }, { campo: 'cliente' }] })), ['grafico.colunas:grafico']);
  });
  test('o que não tem a forma certa nem guarda', () => {
    for (const ruim of ['x', [], { tipo: 'torta', colunas: ['m3'] }, { tipo: 'linha', colunas: 'm3' }, { tipo: 'linha', colunas: ['m3', 'm3'] }, { tipo: 'linha', colunas: ['m3'], cor: 'azul' }]) assert.equal(conferirRelatorio(doc(ruim), { existe }).guardavel, false, JSON.stringify(ruim));
  });
});

test('D-PROD-800: mostrar no painel entra e sai pela mesma alteração', () => {
  const com = aplicarNoRelatorio(doc(undefined), [{ op: 'mostrar', painel: true }]).definicao;
  assert.deepEqual([com.painel, erros(com)], [true, []]);
  assert.equal('painel' in aplicarNoRelatorio(com, [{ op: 'mostrar', painel: false }]).definicao, false);
  assert.deepEqual(aplicarNoRelatorio(com, [{ op: 'mostrar', totais: false }]).definicao.painel, true, 'mexer noutra coisa não tira');
});

describe('pontos', () => {
  test('cada ponto é o valor da tabela, na ordem dela', () => {
    const linhas = [v('2027-06-01', 'Teca', '3'), v('2027-06-02', 'Teca', '2'), v('2027-06-02', 'Pinus', '9')];
    const r = desenhar(doc(g('barras', 'm3', 'perda'), { ordenar: [{ coluna: 'm3', sentido: 'decresce' }] }), linhas);
    assert.deepEqual([r.series.map((s) => s.nome), pontos(r), r.fora, r.motivo], [['Volume (soma)', 'Perda (soma)'], [['Pinus', '9.00', '1.00'], ['Teca', '5.00', '2.00']], 0, null]);
    assert.equal(desenhar(doc(undefined), linhas), null);
  });

  test('por mês, o tempo anda para a frente e o mês vazio aparece: zero na soma, sem valor na média', () => {
    const linhas = [v('2027-03-10', 'Teca', '3'), v('2026-12-02', 'Teca', '2')];
    const porMes = { grupos: [{ campo: 'dia', por: 'mes' }], ordenar: [{ coluna: 'dia_mes', sentido: 'decresce' }] };
    assert.deepEqual(pontos(desenhar(doc(g('linha', 'm3'), porMes), linhas)), [['2026-12', '2.00'], ['2027-01', '0.00'], ['2027-02', '0.00'], ['2027-03', '3.00']]);
    assert.deepEqual(pontos(desenhar(doc(g('linha', 'med'), porMes), linhas)).map((x) => x[1]), ['2.00', null, null, '3.00']);
    assert.deepEqual(pontos(desenhar(doc(g('colunas', 'n'), { grupos: [{ campo: 'dia', por: 'ano' }] }), linhas)), [['2026', '1'], ['2027', '1']]);
    assert.deepEqual(desenhar(doc(g('colunas', 'n'), { grupos: [{ campo: 'dia' }] }), linhas).pontos.length, 2, 'dias demais para preencher: só os que têm registro');
  });

  test('a unidade que entrou sozinha no agrupamento não vira cor nem segundo grupo', () => {
    const comMoeda = { grupos: [{ campo: 'especie' }, { campo: 'moeda' }], ordenar: [] };
    const linhas = [v('2027-06-01', 'Teca', '3'), v('2027-06-02', 'Teca', '2', { moeda: 'USD' }), v('2027-06-02', 'Pinus', '9')];
    const r = desenhar(doc(g('colunas', 'm3', 'perda'), comMoeda), linhas);
    assert.deepEqual([r.separa, new Map(pontos(r).map((x) => [x[0], x[1]])).get('Teca')], [null, '5.00'], 'o volume das duas moedas se junta');
    assert.equal(desenhar(doc(g('colunas', 'rs'), comMoeda), linhas).motivo, 'UNIDADES_MISTURADAS', 'o dinheiro, não');
  });

  test('dois grupos: o segundo separa as cores, e o que passa das cores se junta em Outros', () => {
    const linhas = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].flatMap((cliente, i) => [v('2027-06-01', 'Teca', String(10 - i), { cliente }), v('2027-06-01', 'Pinus', '1', { cliente })]);
    const d = (coluna) => doc(g('colunas', coluna), { grupos: [{ campo: 'especie' }, { campo: 'cliente' }] });
    const r = desenhar(d('m3'), linhas);
    assert.deepEqual([r.separa, r.series.map((s) => s.nome)], ['cliente', ['a', 'b', 'c', 'd', 'e', OUTROS]]);
    assert.deepEqual(r.pontos.map((p) => [p.valor, p.valores[OUTROS]]), [['Pinus', '3.00'], ['Teca', '12.00']]);
    const media = desenhar(d('med'), linhas);
    assert.deepEqual([media.series.length, media.fora], [6, 2], 'média não se junta: fica de fora, e diz quantas');
  });

  test('pizza: da maior para a menor, com o resto em Outros; negativo não tem fatia', () => {
    const linhas = Array.from({ length: 9 }, (_, i) => v('2027-06-01', `E${i}`, String(i)));
    const r = desenhar(doc(g('pizza', 'm3')), linhas);
    assert.deepEqual(pontos(r), [['E8', '8.00'], ['E7', '7.00'], ['E6', '6.00'], ['E5', '5.00'], ['E4', '4.00'], [OUTROS, '6.00']]);
    assert.equal(desenhar(doc(g('pizza', 'm3')), [v('2027-06-01', 'a', '-1'), v('2027-06-01', 'b', '2')]).motivo, 'VALOR_NEGATIVO');
    assert.equal(desenhar(doc(g('pizza', 'm3')), [v('2027-06-01', 'a', '0')]).motivo, 'SEM_DADOS');
  });

  test('o que passa do eixo fica de fora e é contado; moedas diferentes não se desenham; sem linha, diz', () => {
    const muitas = Array.from({ length: 45 }, (_, i) => v('2027-06-01', `E${i}`, String(i + 1)));
    const r = desenhar(doc(g('colunas', 'm3'), { ordenar: [{ coluna: 'm3', sentido: 'decresce' }] }), muitas);
    assert.deepEqual([r.pontos.length, r.fora, r.pontos[0].valor], [40, 5, 'E44']);
    assert.equal(desenhar(doc(g('colunas', 'rs')), [v('2027-06-01', 'a', '1'), v('2027-06-01', 'b', '1', { moeda: 'USD' })]).motivo, 'UNIDADES_MISTURADAS');
    assert.equal(desenhar(doc(g('colunas', 'rs')), [v('2027-06-01', 'a', '1')]).unidade, 'BRL');
    assert.equal(desenhar(doc(g('colunas', 'm3')), []).motivo, 'SEM_DADOS');
  });
});

describe('montar', () => {
  const aplicar = (d, ...a) => { const r = aplicarNoRelatorio(d, a); assert.ok(r.ok, JSON.stringify(r)); return r.definicao; };
  test('pôr, trocar e tirar; tirar a coluna, o grupo ou a lista leva o gráfico junto', () => {
    const d = aplicar(doc(undefined), { op: 'definir_grafico', grafico: g('colunas', 'm3', 'perda') });
    assert.deepEqual(aplicar(d, { op: 'remover_coluna', id: 'perda' }).grafico, g('colunas', 'm3'));
    assert.equal('grafico' in aplicar(d, { op: 'remover_coluna', id: 'perda' }, { op: 'remover_coluna', id: 'm3' }), false);
    assert.equal('grafico' in aplicar(d, { op: 'agrupar', grupos: [] }), false);
    assert.equal('grafico' in aplicar(d, { op: 'escolher_dados', fonte: 'outra' }), false);
    assert.equal('grafico' in aplicar(d, { op: 'definir_grafico', grafico: null }), false);
    assert.ok(resumirRelatorio(d, existe).some((l) => l.rotulo === 'Gráfico' && l.valor === 'colunas, de Volume (soma) e Perda (soma)'));
    assert.deepEqual(vocabularioDoRelatorio({ existe }).graficos, TIPOS_DE_GRAFICO);
  });
  test('quem não vê a coluna abre sem ela; sem nenhuma, fica a tabela', () => {
    const sem = (...ids) => ({ ...existe, fontes: { vendas: { ...VENDAS, campos: VENDAS.campos.filter((c) => !ids.includes(c.id)) } } });
    const d = doc(g('colunas', 'm3', 'perda'));
    assert.deepEqual(paraQuemAbre(d, sem('perda')).doc.grafico, g('colunas', 'm3'));
    const so = paraQuemAbre(doc(g('colunas', 'perda')), sem('perda')).doc;
    assert.equal(so.grafico, null);
    assert.equal(conferirRelatorio(so, { existe: sem('perda') }).ok, true);
  });
});

describe('onde não há conta, não há zero', () => {
  const porMes = { grupos: [{ campo: 'dia', por: 'mes' }] };
  const linhas = [v('2027-01-05', 'Teca', '100'), v('2027-02-05', 'Teca', '40'), v('2027-03-05', 'Teca', '50')];
  test('o mês que "só as primeiras" cortou fica sem valor', () => {
    assert.deepEqual(pontos(desenhar(doc(g('colunas', 'm3'), { ...porMes, limite: 2, ordenar: [{ coluna: 'm3', sentido: 'decresce' }] }), linhas)), [['2027-01', '100.00'], ['2027-02', null], ['2027-03', '50.00']]);
  });
  test('moeda misturada e valor que ninguém preencheu ficam vazios, como na tabela', () => {
    const misto = [...linhas, v('2027-02-06', 'Teca', '1', { moeda: 'USD' })];
    assert.deepEqual(pontos(desenhar(doc(g('colunas', 'rs'), porMes), misto)), [['2027-01', '10.00'], ['2027-02', null], ['2027-03', '10.00']]);
    assert.deepEqual(pontos(desenhar(doc(g('colunas', 'm3'), porMes), [linhas[0], v('2027-02-05', 'Teca', null), linhas[2]])).map((p) => p[1]), ['100.00', null, '50.00']);
  });
  test('o acumulado não cai a zero no mês sem registro, nem se parte em fatias', () => {
    const d = doc(g('linha', 'ac'), porMes);
    d.colunas = [...d.colunas, { id: 'ac', acumulado: 'm3' }];
    assert.deepEqual(pontos(desenhar(d, [linhas[0], linhas[2]])), [['2027-01', '100.00'], ['2027-02', null], ['2027-03', '150.00']]);
    assert.deepEqual(erros({ ...d, grafico: g('pizza', 'ac') }), ['grafico.colunas:grafico']);
  });
  test('preço médio escrito como fórmula não se soma; a diferença de duas somas, sim', () => {
    const f = (formula) => { const d = doc(g('pizza', 'f')); return { ...d, colunas: [...d.colunas, { id: 'f', nome: 'Conta', formula }] }; };
    const [m3, n, perda] = ['m3', 'n', 'perda'].map((campo) => ({ campo }));
    const soma = (formula) => seSomaNoGrafico(f(formula).colunas, 'f');
    assert.deepEqual([{ op: 'dividir', args: [m3, n] }, { op: 'multiplicar', args: [m3, n] }, { op: 'somar', args: [m3, { valor: '1' }] }, { op: 'absoluto', args: [m3] }, { op: 'arredondar', args: [m3], casas: 1 }].map(soma), [false, false, false, false, false]);
    assert.deepEqual([{ op: 'subtrair', args: [m3, perda] }, { op: 'dividir', args: [m3, { valor: '2' }] }, { op: 'multiplicar', args: [{ valor: '2' }, { op: 'negativo', args: [m3] }] }].map(soma), [true, true, true]);
    assert.deepEqual(erros(f({ op: 'dividir', args: [m3, n] })), ['grafico.colunas:grafico']);
  });
  test('maiúscula não faz outra barra', () => {
    const r = desenhar(doc(g('colunas', 'm3'), { grupos: [{ campo: 'especie' }, { campo: 'cliente' }] }), [v('2027-01-05', 'Sal', '10'), v('2027-01-05', 'SAL', '20', { cliente: 'B' })]);
    assert.deepEqual(pontos(r), [['SAL', '20.00', '10.00']]);
  });
});
