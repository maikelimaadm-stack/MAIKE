/** D-PROD-841 — o relatório cruzado: um grupo vira colunas. A conta com dados escolhidos, e o que a forma aceita. */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { aplicarNoRelatorio, conferirRelatorio, montarGrafico, montarRelatorio, planoDoGrafico, relatorioVazio, resumirRelatorio, tabelaDoRelatorio } from '../../compartilhado/plataforma/relatorios/index.js';
import { simularRelatorio } from '../src/plataforma/relatorios/simular.js';
import { exportarRelatorio } from '../src/plataforma/relatorios/exportar.js';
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
  test('o mês em que nada aconteceu também é uma coluna; o que não cabe inteiro fica só com os que têm valor (D-PROD-844)', () => {
    const datas = (por, dias) => montar({ ...DOC, grupos: [{ campo: 'bem' }, { campo: 'dia', por }], cruzar: por === 'dia' ? 'dia' : `dia_${por}` }, dias.map((d) => l(d, 'Pá', '1'))).colunas.filter((c) => c.cruza && !c.cruza.total).map((c) => c.cruza.valor);
    assert.deepEqual(datas('mes', ['2026-11-05', '2027-02-01', null]), ['2026-11', '2026-12', '2027-01', '2027-02', null]);
    assert.deepEqual(datas('ano', ['2024-01-01', '2027-01-01']), ['2024', '2025', '2026', '2027']);
    assert.deepEqual(datas('dia', ['2027-02-27', '2027-03-02']), ['2027-02-27', '2027-02-28', '2027-03-01', '2027-03-02']);
    assert.deepEqual(datas('dia', ['2026-01-01', '2027-01-01']), ['2026-01-01', '2027-01-01']);
    assert.deepEqual([datas('mes', ['0026-07-01', '2026-06-01', '2026-07-01']), datas('ano', ['0202-01-01', '2025-01-01', '2026-01-01'])], [['0026-07', '2026-06', '2026-07'], ['0202', '2025', '2026']], 'um ano digitado errado não some com as colunas de verdade');
    const r = montar(DOC, [l('2027-01-05', 'Pá', '1'), l('2027-03-05', 'Pá', '2')]);
    assert.deepEqual(emTexto(r), [['Pá', '1.00', null, '2.00', '3.00'], [null, '1.00', null, '2.00', '3.00']]);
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
  test('"as 2 primeiras" são linhas, e não células: o gráfico desenha as mesmas da tabela, com todos os meses', () => {
    const linhas = ['A', 'B', 'C'].flatMap((bem, b) => ['01', '02', '03'].map((m, i) => l(`2027-${m}-05`, bem, String([99, 58, 1][b] - i))));
    const doc = { ...DOC, ordenar: [{ coluna: 'c', sentido: 'decresce' }], limite: 2, grafico: { tipo: 'colunas', colunas: ['c'] } };
    const r = montar(doc, linhas);
    const g = montarGrafico(doc, planoDoGrafico(doc, { linhas, anteriores: null }, { existe, hoje: '2027-06-15' }, r));
    assert.deepEqual(g.pontos.map((p) => [p.valor, Object.values(p.valores)]), [['A', ['99.00', '98.00', '97.00']], ['B', ['58.00', '57.00', '56.00']]]);
    // Um mês em dólar muda a conta de uma célula, e não derruba o relatório.
    const comDolar = [...linhas.filter((x) => x.bem !== 'C'), l('2027-04-05', 'A', '5', { moeda: 'USD' })];
    assert.ok(planoDoGrafico(doc, { linhas: comDolar }, { existe, hoje: '2027-06-15' }, montar({ ...doc, limite: 5 }, comDolar)).linhas.length);
  });
  test('no cartão da conversa, cada linha diz o total dela; sem total, cada valor diz o mês', async () => {
    const fonte = { id: 'f', nome: 'Abastecimentos', modulo: 'x', natureza: 'fato', data: 'dia', datas: ['dia'], exige: [['A', 'visualizar']], campos, ler: async () => LINHAS };
    const porta = {
      existePara: () => existe, oQueExiste: () => ({ catalogo: new Map([['f', fonte]]), indicadores: new Map() }), recusa: (c, m) => new Error(`${c} ${m}`), periodo: () => ({ de: '2027-01-01', ate: '2027-06-15' }),
      emLeitura: (_p, _e, fn) => fn({ tx: {}, empresaId: 'e', hoje: '2027-06-15', moeda: 'BRL' }), regional: async () => ({ formatar: (_c, v) => String(v) }),
    };
    const simular = async (documento) => (await simularRelatorio({ porta, pessoa: { clienteId: 'c', permite: () => true }, empresaId: 'e', documento })).linhas.map((x) => x.valor).slice(1);
    assert.deepEqual(await simular(DOC), ['Pá, Custo 15.00; Trator, Custo 180.00', 'Custo 195.00']);
    assert.deepEqual(await simular({ ...DOC, totais: false }), ['Pá, 02/2027: Custo 10.00, sem data: Custo 5.00; Trator, 01/2027: Custo 150.00, 02/2027: Custo 30.00']);
  });
  test('o gráfico é o de sempre: o primeiro grupo no eixo, o segundo nas cores', () => {
    const doc = { ...DOC, grafico: { tipo: 'colunas', colunas: ['c'] } };
    assert.deepEqual(conferirRelatorio(doc, { existe }).problemas, []);
    const g = montarGrafico(doc, planoDoGrafico(doc, { linhas: LINHAS }, { existe, hoje: '2027-06-15' }, montar(doc)));
    assert.equal(g.separa, 'dia_mes');
    assert.equal(trabalhoDe(doc, 10), 4 * trabalhoDe({ ...doc, cruzar: undefined }, 10));
  });
});

test('na planilha, a folha "Sobre" conta uma vez só o que ficou sem valor', () => {
  const linhas = [...LINHAS, l('2027-01-08', 'Pá', null), l('2027-02-08', 'Pá', null)];
  const r = { nome: 'Custo', doc: DOC, moeda: 'BRL', hoje: '2027-06-15', registros: linhas.length, indicadores: [], regional: { nome: 'Fazenda', locale: 'pt-BR', formatar: (_c, v) => String(v) }, ...montar(DOC, linhas) };
  let folhas = null;
  exportarRelatorio({ porta: { casasDaMoeda: () => 2, recusa: (c) => new Error(c), fazerZip: (partes) => { folhas = JSON.stringify(partes); return Buffer.from('x'); } }, r, existe, formato: 'xlsx' });
  assert.equal(folhas.match(/Sem valor em/g)?.length, 1);
  assert.match(folhas, /2 registros ficaram fora/);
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
