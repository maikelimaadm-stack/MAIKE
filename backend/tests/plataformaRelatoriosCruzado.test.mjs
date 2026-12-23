/** D-PROD-841 — o relatório cruzado: um grupo vira colunas. A conta com dados escolhidos, e o que a forma aceita. */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { aplicarNoRelatorio, conferirRelatorio, montarGrafico, montarRelatorio, relatorioVazio, resumirRelatorio, tabelaDoRelatorio } from '../../compartilhado/plataforma/relatorios/index.js';
import { trabalhoDe } from '../src/plataforma/relatorios/gerar.js';

const campos = [{ id: 'dia', nome: 'Data', tipo: 'data' }, { id: 'bem', nome: 'Máquina', tipo: 'texto' }, { id: 'tipo', nome: 'Tipo', tipo: 'opcao', opcoes: ['PROPRIO', 'TERCEIRO'] }, { id: 'custo', nome: 'Custo', tipo: 'decimal', casas: 2, grandeza: 'dinheiro', unidade_de: 'moeda' },
  { id: 'moeda', nome: 'Moeda', tipo: 'texto' }, { id: 'qtd', nome: 'Quantidade', tipo: 'decimal', casas: 2, unidade_de: 'un' }, { id: 'un', nome: 'Unidade', tipo: 'texto' }];
const existe = { fontes: { f: { nome: 'Abastecimentos', modulo: 'x', natureza: 'estado', data: 'dia', datas: ['dia'], campos } }, indicadores: {}, fatos: {}, operacoes: {} };
const l = (dia, bem, custo, resto = {}) => ({ dia, bem, tipo: 'PROPRIO', custo, moeda: 'BRL', qtd: '1', un: 'L', ...resto });
const LINHAS = [l('2027-01-05', 'Trator', '100'), l('2027-01-20', 'trator', '50'), l('2027-02-03', 'Trator', '30'), l('2027-02-10', 'Pá', '10'), l(null, 'Pá', '5')];
const DOC = { ...relatorioVazio('Custo'), fonte: 'f', grupos: [{ campo: 'bem' }, { campo: 'dia', por: 'mes' }], colunas: [{ id: 'c', nome: 'Custo', conta: 'soma', campo: 'custo' }], cruzar: 'dia_mes' };
const montar = (doc, linhas = LINHAS, anteriores = null) => { assert.deepEqual(conferirRelatorio(doc, { existe }).problemas, []); return montarRelatorio(doc, { linhas, anteriores }, { existe, hoje: '2027-06-15' }); };
const emTexto = (r) => { const [, ...t] = [0, ...[...r.linhas, r.total].filter(Boolean)]; return t.map((x) => r.colunas.map((c) => (x.valores[c.id] ?? null))); };
const saida = (r) => tabelaDoRelatorio(r, { casasDaMoeda: () => 2, moeda: 'BRL', instante: String, locale: 'pt-BR' });

describe('a conta', () => {
  test('uma linha por máquina, uma coluna por mês, e os totais dos dois lados', () => {
    const r = montar(DOC);
    assert.deepEqual(r.colunas.map((c) => c.cruza?.valor ?? (c.cruza?.total ? 'total' : c.cruza ? null : c.id)), ['bem', '2027-01', '2027-02', null, 'total']);
    assert.deepEqual(emTexto(r), [['Pá', null, '10.00', '5.00', '15.00'], ['Trator', '150.00', '30.00', null, '180.00'], [null, '150.00', '40.00', '5.00', '195.00']]);
    assert.equal(new Set(r.colunas.map((c) => c.id)).size, 5);
  });
  test('a média da linha e a do total são de todos os registros, e não a média das médias', () => {
    const r = montar({ ...DOC, colunas: [{ id: 'm', nome: 'Média', conta: 'media', campo: 'custo' }] });
    assert.deepEqual(emTexto(r).map((x) => x.at(-1)), ['7.50', '60.00', '39.00']);
  });
  test('com mais de um número, cada mês tem os dois; a conta entre colunas e a parte do total também cruzam', () => {
    const r = montar({ ...DOC, colunas: [...DOC.colunas, { id: 'n', nome: 'Quantos', conta: 'contagem' }, { id: 'p', nome: 'Por vez', formula: { op: 'dividir', args: [{ campo: 'c' }, { campo: 'n' }] } }] }, LINHAS.slice(0, 4));
    assert.deepEqual(r.colunas.map((c) => c.cruza?.coluna ?? c.id), ['bem', 'c', 'n', 'p', 'c', 'n', 'p', 'c', 'n', 'p']);
    assert.deepEqual(emTexto(r)[1], ['Trator', '150.00', '2', '75.0000', '30.00', '1', '30.0000', '180.00', '3', '60.0000']);
    const parte = montar({ ...DOC, colunas: [...DOC.colunas, { id: 'x', percentual: 'c' }] }, LINHAS.slice(0, 4));
    assert.equal(parte.total.valores.x, '100.0');
    assert.equal(parte.linhas[1].valores[parte.colunas[2].id], '78.9');
  });
  test('a ordem e o limite são das linhas, pelo total delas; a última linha soma tudo', () => {
    const r = montar({ ...DOC, ordenar: [{ coluna: 'c', sentido: 'decresce' }, { coluna: 'dia_mes', sentido: 'decresce' }], limite: 1 });
    assert.deepEqual([r.linhas.length, r.linhas[0].valores.bem, r.cortadas, r.total.valores.c], [1, 'Trator', 1, '195.00']);
    const sem = montar({ ...DOC, totais: false });
    assert.deepEqual([sem.total, sem.colunas.some((c) => c.cruza?.total)], [null, false]);
  });
  test('litro com quilo não se junta: a célula diz por quê, e a unidade pode ser a coluna', () => {
    const linhas = [l('2027-01-05', 'Trator', '1', { qtd: '10' }), l('2027-01-06', 'Trator', '1', { qtd: '4', un: 'KG' })];
    const doc = { ...DOC, grupos: [{ campo: 'bem' }, { campo: 'dia', por: 'mes' }, { campo: 'un' }], colunas: [{ id: 'q', nome: 'Qtd', conta: 'soma', campo: 'qtd' }] };
    const porMes = montar(doc, linhas);
    assert.deepEqual(porMes.linhas.map((x) => [x.valores.un, x.valores.q]), [['KG', '4.00'], ['L', '10.00']]);
    assert.equal(porMes.total.motivos.q, 'UNIDADES_MISTURADAS');
    const porUnidade = montar({ ...doc, grupos: [{ campo: 'bem' }, { campo: 'un' }], cruzar: 'un' }, linhas);
    assert.deepEqual([porUnidade.linhas[0].valores['q::"kg"'], porUnidade.linhas[0].valores['q::"l"'], porUnidade.linhas[0].motivos.q], ['4.00', '10.00', 'UNIDADES_MISTURADAS']);
  });
  test('compara com o período anterior, e quem só existia antes também aparece', () => {
    const doc = { ...DOC, grupos: [{ campo: 'bem' }, { campo: 'tipo' }], cruzar: 'tipo', periodo: { tipo: 'mes_atual' }, comparar: 'periodo_anterior', colunas: [...DOC.colunas, { id: 'v', variacao: 'c' }] };
    const r = montar(doc, [l('2027-02-01', 'Trator', '30')], [l('2027-01-01', 'Trator', '20'), l('2027-01-01', 'Pá', '9', { tipo: 'TERCEIRO' })]);
    assert.deepEqual(r.linhas.map((x) => x.valores.bem), ['Pá', 'Trator']);
    assert.equal(r.linhas[1].valores['v::"proprio"'], '50.0');
  });
  test('colunas demais: diz quantas são e o que fazer', () => {
    const muitas = Array.from({ length: 70 }, (_, i) => l(`20${String(10 + i).padStart(2, '0')}-01-01`, 'T', '1'));
    assert.throws(() => montar(DOC, muitas), (e) => e.codigo === 'CRUZAMENTO_GRANDE' && /70 valores, e cabem 60/.test(e.message));
    assert.equal(montar({ ...DOC, grupos: [{ campo: 'bem' }, { campo: 'dia', por: 'ano' }], cruzar: 'dia_ano' }, muitas.slice(0, 40)).colunas.length, 42);
  });
  test('sem registro nenhum: sem linhas, sem colunas de mês e sem quebrar', () => {
    const r = montar(DOC, []);
    assert.deepEqual([r.linhas.length, r.colunas.length], [0, 2]);
  });
});

describe('sair do sistema e o gráfico', () => {
  test('o título é o mês; com dois números, diz qual', () => {
    assert.deepEqual(saida(montar(DOC)).cabecalho, ['Máquina', '01/2027 (BRL)', '02/2027 (BRL)', 'Sem data (BRL)', 'Total (BRL)']);
    assert.deepEqual(saida(montar({ ...DOC, colunas: [...DOC.colunas, { id: 'n', conta: 'contagem' }] }, LINHAS.slice(0, 1))).cabecalho, ['Máquina', '01/2027: Custo (BRL)', '01/2027: Quantos', 'Total: Custo (BRL)', 'Total: Quantos']);
  });
  test('o gráfico é o de sempre: o primeiro grupo no eixo, o segundo nas cores', () => {
    const doc = { ...DOC, grafico: { tipo: 'colunas', colunas: ['c'] } };
    assert.deepEqual(conferirRelatorio(doc, { existe }).problemas, []);
    const g = montarGrafico(doc, montarRelatorio({ ...doc, cruzar: undefined }, { linhas: LINHAS }, { existe, hoje: '2027-06-15' }));
    assert.equal(g.separa, 'dia_mes');
    assert.equal(trabalhoDe(doc, 10), 4 * trabalhoDe({ ...doc, cruzar: undefined }, 10));
  });
});

describe('a forma', () => {
  const codigos = (d) => conferirRelatorio(d, { existe }).problemas.map((p) => [p.caminho, p.impede]);
  test('pede outro grupo, sem subtotal nem acumulado, e até três números', () => {
    assert.deepEqual(codigos({ ...DOC, grupos: [{ campo: 'dia', por: 'mes' }] }), [['cruzar', 'publicacao']]);
    assert.deepEqual(codigos({ ...DOC, cruzar: 'tipo' }), [['cruzar', 'publicacao']]);
    assert.deepEqual(codigos({ ...DOC, cruzar: 3 }), [['cruzar', 'rascunho']]);
    assert.deepEqual(codigos({ ...DOC, subtotais: true }), [['subtotais', 'publicacao']]);
    assert.deepEqual(codigos({ ...DOC, colunas: [...DOC.colunas, { id: 'a', acumulado: 'c' }] }), [['colunas', 'publicacao']]);
    assert.deepEqual(codigos({ ...DOC, colunas: [1, 2, 3, 4].map((n) => ({ id: `c${n}`, conta: 'soma', campo: 'custo' })) }), [['colunas', 'publicacao']]);
  });
  test('tirar o grupo tira o cruzamento, e o resumo diz', () => {
    const aplicar = (d, ...a) => { const r = aplicarNoRelatorio(d, a); assert.ok(r.ok, JSON.stringify(r)); return r.definicao; };
    const plano = { ...DOC };
    delete plano.cruzar;
    const d = aplicar({ ...plano, subtotais: true }, { op: 'cruzar', grupo: 'dia_mes' });
    assert.deepEqual([d.cruzar, d.subtotais], ['dia_mes', false]);
    assert.equal(resumirRelatorio(d, existe).find((x) => x.rotulo === 'Cruza').valor, 'uma coluna para cada data, por mês');
    assert.equal('cruzar' in aplicar(d, { op: 'agrupar', grupos: [{ campo: 'bem' }] }), false);
    assert.equal('cruzar' in aplicar(d, { op: 'agrupar', grupos: [{ campo: 'dia', por: 'mes' }] }), false, 'sobrou só o que era coluna: volta a ser linha');
    assert.equal(aplicar(d, { op: 'agrupar', grupos: [{ campo: 'tipo' }, { campo: 'dia', por: 'mes' }] }).cruzar, 'dia_mes');
    assert.deepEqual(aplicar({ ...plano, ordenar: [{ coluna: 'dia_mes', sentido: 'cresce' }, { coluna: 'c', sentido: 'decresce' }] }, { op: 'cruzar', grupo: 'dia_mes' }).ordenar, [{ coluna: 'c', sentido: 'decresce' }]);
    assert.equal('cruzar' in aplicar(d, { op: 'cruzar', grupo: null }), false);
    assert.equal('cruzar' in aplicar(d, { op: 'escolher_dados', fonte: 'outra' }), false);
  });
});
