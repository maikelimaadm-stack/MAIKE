/**
 * D-PROD-732 — o relatório sem banco: conferência, alterações, contas, subtotais, comparação, permissão de quem abre e os
 * arquivos. Tudo em `compartilhado/plataforma/relatorios`, que roda igual no servidor e no aparelho.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { lerXlsx } from '../../compartilhado/plataforma/importador/xlsx.js';
import {
  ALTERACOES_DO_RELATORIO, TIPO_DE_DEFINICAO_RELATORIO, aplicarNoRelatorio, camposUsados, compararRelatorios, conferirRelatorio, criarConstrutorDoRelatorio, escreverCsv, montarRelatorio, paraQuemAbre, partesDoXlsx,
  relatorioVazio, resumirRelatorio, semFormula, tabelaDoRelatorio,
} from '../../compartilhado/plataforma/relatorios/index.js';
import { nomeDaOpcao } from '../../compartilhado/plataforma/opcoes.js';
import { fazerZip } from '../src/plataforma/porta/fazerZip.js';
import { abrirZip } from '../src/plataforma/porta/zipSeguro.js';

const HOJE = '2027-06-15';
const TITULOS = {
  nome: 'Contas', modulo: 'financeiro', natureza: 'fato', data: 'vencimento', registro: 'T', chave: null,
  campos: [
    { id: 'vencimento', nome: 'Vencimento', tipo: 'data' }, { id: 'direcao', nome: 'Pagar ou receber', tipo: 'opcao', opcoes: ['PAGAR', 'RECEBER'] },
    { id: 'parceiro_id', nome: 'Parceiro (código)', tipo: 'texto', cadastro: 'parceiro' }, { id: 'parceiro', nome: 'Parceiro', tipo: 'texto' }, { id: 'moeda', nome: 'Moeda', tipo: 'texto' },
    { id: 'valor', nome: 'Valor', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', unidade_de: 'moeda' }, { id: 'pago', nome: 'Pago', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', unidade_de: 'moeda' },
  ],
};
const ESTOQUE = {
  nome: 'Saídas', modulo: 'estoque', natureza: 'fato', data: 'dia', registro: 'S', chave: null,
  campos: [
    { id: 'dia', nome: 'Dia', tipo: 'data' }, { id: 'hora', nome: 'Quando', tipo: 'instante' }, { id: 'produto', nome: 'Produto', tipo: 'texto' }, { id: 'quantidade', nome: 'Quantidade', tipo: 'decimal', casas: 4, unidade_de: 'unidade' },
    { id: 'unidade', nome: 'Unidade', tipo: 'opcao', opcoes: ['KG', 'L'] }, { id: 'custo', nome: 'Custo', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', unidade_de: 'moeda' }, { id: 'moeda', nome: 'Moeda', tipo: 'texto' },
    { id: 'area', nome: 'Área', tipo: 'decimal', casas: 4, grandeza: 'area' }, { id: 'conferida', nome: 'Conferida', tipo: 'booleano' },
  ],
};
const existe = {
  fontes: { titulos: TITULOS, saidas: ESTOQUE, saldo: { ...ESTOQUE, nome: 'Saldo', natureza: 'retrato', data: null } }, fatos: {}, operacoes: {}, pessoas: null,
  indicadores: { 'a.b': { nome: 'Indicador', modulo: 'x', tipo: 'decimal', com_periodo: true, recortes: ['parceiro_id'] }, 'a.c': { nome: 'Outro', modulo: 'x', tipo: 'decimal', com_periodo: true, recortes: [] } },
};
const ctx = { existe };
const MES = { tipo: 'mes_atual' };
const doc = (mais = {}) => ({ ...relatorioVazio('Teste'), fonte: 'titulos', periodo: MES, ...mais });
const codigos = (d, e = ctx) => conferirRelatorio(d, e).problemas.map((p) => `${p.caminho}:${p.codigo}`);
const montar = (d, linhas, anteriores = null) => { const r = conferirRelatorio(d, ctx); assert.deepEqual(r.problemas, []); return montarRelatorio(d, { linhas, anteriores }, { existe, hoje: HOJE }); };
const t = (parceiro, valor, extra = {}) => ({ parceiro, valor, moeda: 'BRL', direcao: 'PAGAR', vencimento: '2027-06-10', pago: '0', ...extra });
const col = (r, id) => r.linhas.map((l) => l.valores[id]);

describe('conferência', () => {
  test('D-PROD-808: o "entre" trocado é de quem monta; o relatório já publicado segue abrindo', () => {
    const trocado = doc({ colunas: [{ id: 'valor', campo: 'valor' }], se: { campo: 'valor', op: 'entre', valor: ['10', '1'] } });
    assert.ok(codigos(trocado).some((c) => c.endsWith(':valor_invalido')), codigos(trocado).join());
    assert.deepEqual(codigos(trocado, { existe, publicado: true }), []);
  });

  test('vazio não publica, mas guarda; o que não tem a forma certa nem guarda', () => {
    const vazio = conferirRelatorio(relatorioVazio(''), ctx);
    assert.deepEqual([vazio.ok, vazio.guardavel], [false, true]);
    assert.deepEqual(vazio.problemas.map((p) => p.caminho), ['nome', 'fonte', 'colunas']);
    for (const ruim of [null, {}, { ...doc(), tipo: 'automacao' }, { ...doc(), sql: 'select 1' }, { ...doc(), colunas: 'x' }, { ...doc(), limite: 0 }, { ...doc(), totais: 'sim' }, { ...doc(), periodo: { tipo: 'sempre' } }, { ...doc(), recorte: { parceiro_id: "x' OR 1=1" } }, doc({ colunas: [{ id: 'A b', campo: 'valor' }] }), doc({ colunas: [{ id: 'a', campo: 'valor', formula: {} }] })]) {
      assert.equal(conferirRelatorio(ruim, ctx).guardavel, false, JSON.stringify(ruim));
    }
  });

  test('cada erro diz onde está', () => {
    const c = (colunas, mais) => codigos(doc({ colunas, ...mais }));
    const g = { grupos: [{ campo: 'parceiro' }] };
    assert.deepEqual(c([{ id: 'x', campo: 'nada' }]), ['colunas[0].campo:campo_desconhecido']);
    assert.deepEqual(c([{ id: 'x', campo: 'parceiro', total: 'soma' }]), ['colunas[0].total:conta']);
    assert.deepEqual(c([{ id: 'x', campo: 'valor' }], g), ['colunas[0]:grupo']);
    assert.deepEqual(c([{ id: 'x', conta: 'soma', campo: 'parceiro' }], g), ['colunas[0].conta:conta']);
    assert.deepEqual(c([{ id: 'x', conta: 'media_ponderada', campo: 'valor' }], g), ['colunas[0].peso:campo_desconhecido']);
    assert.deepEqual(c([{ id: 'x', campo: 'valor' }, { id: 'y', percentual: 'x' }]), ['colunas[1]:grupo']);
    assert.deepEqual(c([{ id: 'y', percentual: 'x' }, { id: 'x', conta: 'soma', campo: 'valor' }], g), ['colunas[0].percentual:campo_desconhecido'], 'só de coluna anterior');
    assert.deepEqual(c([{ id: 'x', conta: 'soma', campo: 'valor' }, { id: 'y', variacao: 'x' }], g), ['colunas[1]:comparar']);
    assert.deepEqual(c([{ id: 'x', conta: 'contagem' }], { grupos: [{ campo: 'parceiro', por: 'mes' }] }), ['grupos[0].por:grupo']);
    assert.deepEqual(c([{ id: 'x', conta: 'contagem' }], { grupos: [{ campo: 'vencimento', por: 'mes' }], comparar: 'periodo_anterior' }), ['grupos[0]:comparar']);
    assert.deepEqual(c([{ id: 'x', campo: 'valor' }], { subtotais: true }), ['subtotais:grupo']);
    assert.deepEqual(c([{ id: 'x', campo: 'valor' }], { ordenar: [{ coluna: 'z', sentido: 'cresce' }] }), ['ordenar[0]:campo_desconhecido']);
    assert.deepEqual(c([{ id: 'x', conta: 'soma', campo: 'valor' }, { id: 'a', acumulado: 'x' }], { ...g, ordenar: [{ coluna: 'a', sentido: 'cresce' }] }), ['ordenar[0]:ordenar']);
    assert.deepEqual(c([{ id: 'x', campo: 'valor' }], { periodo: null }), ['periodo:periodo'], 'fato sem período não varre a vida toda');
    assert.deepEqual(c([{ id: 'x', campo: 'valor' }], { indicadores: ['a.b', 'a.c'], recorte: { parceiro_id: 'p1' } }), ['indicadores[1]:recorte']);
    assert.deepEqual(codigos(doc({ fonte: 'saidas', grupos: [{ campo: 'hora' }], colunas: [{ id: 'x', conta: 'contagem' }] })), ['grupos[0]:grupo']);
    assert.deepEqual(codigos(doc({ fonte: 'saldo', colunas: [{ id: 'x', campo: 'produto' }] })), ['periodo:periodo'], 'situação de agora não tem período');
  });

  test('quilo com litro: a soma pede a unidade nos grupos; a contagem, não', () => {
    const s = (mais) => codigos(doc({ fonte: 'saidas', ...mais }));
    assert.deepEqual(s({ grupos: [{ campo: 'produto' }], colunas: [{ id: 'q', conta: 'soma', campo: 'quantidade' }] }), ['grupos:unidade']);
    assert.deepEqual(s({ grupos: [{ campo: 'produto' }, { campo: 'unidade' }], colunas: [{ id: 'q', conta: 'soma', campo: 'quantidade' }] }), []);
    assert.deepEqual(s({ grupos: [{ campo: 'produto' }], colunas: [{ id: 'q', conta: 'contagem_distinta', campo: 'quantidade' }] }), []);
  });

  test('conta entre colunas não junta real com hectare', () => {
    const base = { fonte: 'saidas', grupos: [{ campo: 'produto' }] };
    const cols = [{ id: 'custo', conta: 'soma', campo: 'custo' }, { id: 'area', conta: 'soma', campo: 'area' }];
    const f = (op) => ({ id: 'f', nome: 'F', formula: { op, args: [{ campo: 'custo' }, { campo: 'area' }] } });
    assert.deepEqual(codigos(doc({ ...base, colunas: [...cols, f('somar')] })), ['colunas[2].formula:unidade_incompativel']);
    assert.deepEqual(codigos(doc({ ...base, colunas: [...cols, f('dividir')] })), []);
  });
});

describe('a conta', () => {
  test('lista: ordem (vazio no fim, número pelo valor, acento junto), total de tudo e só as primeiras', () => {
    const d = doc({ colunas: [{ id: 'p', campo: 'parceiro' }, { id: 'v', campo: 'valor', total: 'soma' }, { id: 'n', campo: 'pago', total: 'contagem' }], ordenar: [{ coluna: 'v', sentido: 'decresce' }], limite: 2 });
    const r = montar(d, [t('A', '9'), t('B', '100.10'), t('C', null), t('D', '20.2')]);
    assert.deepEqual(col(r, 'v'), ['100.1000', '20.2000']);
    assert.deepEqual([r.cortadas, r.total.valores.v, r.total.valores.n, r.total.unidades], [2, '129.3000', '4', { v: 'BRL' }]);
    const nomes = montar(doc({ colunas: [{ id: 'p', campo: 'parceiro' }], ordenar: [{ coluna: 'p', sentido: 'cresce' }] }), ['Zeca', null, 'água', 'Lote 10', 'Lote 9', 'Agro'].map((p) => t(p, '1')));
    assert.deepEqual(col(nomes, 'p'), ['Agro', 'água', 'Lote 9', 'Lote 10', 'Zeca', null]);
  });

  test('conta por linha, com total da conta', () => {
    const d = doc({ colunas: [{ id: 'falta', nome: 'Falta', formula: { op: 'subtrair', args: [{ campo: 'valor' }, { campo: 'pago' }] }, total: 'soma' }] });
    const r = montar(d, [t('A', '10', { pago: '2.5' }), t('B', '0.1', { pago: '0.3' }), t('C', '5', { pago: null })]);
    assert.deepEqual([col(r, 'falta'), r.linhas[2].motivos, r.total.valores.falta], [['7.5000', '-0.2000', null], { falta: 'VALOR_AUSENTE' }, '7.3000']);
  });

  test('grupos: soma, média, ponderada, distinta, extremos, percentual, acumulado e conta entre colunas; o total sai das linhas', () => {
    const d = doc({
      grupos: [{ campo: 'parceiro' }], ordenar: [{ coluna: 'soma', sentido: 'decresce' }],
      colunas: [
        { id: 'soma', conta: 'soma', campo: 'valor' }, { id: 'media', conta: 'media', campo: 'valor' }, { id: 'pond', conta: 'media_ponderada', campo: 'pago', peso: 'valor' }, { id: 'n', conta: 'contagem' },
        { id: 'dias', conta: 'contagem_distinta', campo: 'vencimento' }, { id: 'ultimo', conta: 'maximo', campo: 'vencimento' }, { id: 'pct', percentual: 'soma' }, { id: 'acc', acumulado: 'soma' },
        { id: 'por', nome: 'Por título', formula: { op: 'dividir', args: [{ campo: 'soma' }, { campo: 'n' }] }, casas: 3 },
      ],
    });
    const r = montar(d, [t('A', '1', { pago: '10' }), t('A', '2', { pago: '40', vencimento: '2027-06-12' }), t('B', '7', { pago: '1' })]);
    assert.deepEqual(r.linhas.map((l) => l.valores), [
      { parceiro: 'B', soma: '7.0000', media: '7.0000', pond: '1.0000', n: '1', dias: '1', ultimo: '2027-06-10', pct: '70.0', acc: '7.0000', por: '7.000' },
      { parceiro: 'A', soma: '3.0000', media: '1.5000', pond: '30.0000', n: '2', dias: '2', ultimo: '2027-06-12', pct: '30.0', acc: '10.0000', por: '1.500' },
    ]);
    // Média do total: 10/3, não a média das médias (4,25). Dias diferentes: 2, não 3.
    assert.deepEqual(r.total.valores, { soma: '10.0000', media: '3.3333', pond: '9.7000', n: '3', dias: '2', ultimo: '2027-06-12', pct: '100.0', acc: '10.0000', por: '3.333' });
    assert.deepEqual(r.colunas.map((c) => c.nome), ['Parceiro', 'Valor (soma)', 'Valor (média)', 'Pago (média ponderada)', 'Quantos', 'Vencimento (quantos diferentes)', 'Vencimento (maior)', 'Valor (soma) (% do total)', 'Valor (soma) (acumulado)', 'Por título']);
  });

  test('valor grande e centavo não perdem casa', () => {
    const r = montar(doc({ grupos: [{ campo: 'direcao' }], colunas: [{ id: 's', conta: 'soma', campo: 'valor' }] }), [t('A', '9007199254740993.0001'), t('A', '0.0001'), ...Array.from({ length: 10 }, () => t('A', '0.1'))]);
    assert.equal(r.linhas[0].valores.s, '9007199254740994.0002');
  });

  test('subtotal do primeiro grupo; data por mês; blocos na ordem pedida', () => {
    const d = doc({ grupos: [{ campo: 'vencimento', por: 'mes' }, { campo: 'parceiro' }], subtotais: true, colunas: [{ id: 's', conta: 'soma', campo: 'valor' }, { id: 'm', conta: 'media', campo: 'valor' }], ordenar: [{ coluna: 's', sentido: 'decresce' }] });
    const linhas = [t('A', '1', { vencimento: '2027-05-01' }), t('B', '5', { vencimento: '2027-05-31' }), t('A', '4'), t('A', '4'), t('C', '1')];
    const r = montar(d, linhas);
    assert.deepEqual(r.linhas.map((l) => [l.tipo, l.valores.vencimento_mes, l.valores.parceiro ?? null, l.valores.s, l.valores.m]), [
      ['linha', '2027-06', 'A', '8.0000', '4.0000'], ['linha', '2027-06', 'C', '1.0000', '1.0000'], ['subtotal', '2027-06', null, '9.0000', '3.0000'],
      ['linha', '2027-05', 'B', '5.0000', '5.0000'], ['linha', '2027-05', 'A', '1.0000', '1.0000'], ['subtotal', '2027-05', null, '6.0000', '3.0000'],
    ]);
    const so3 = montar({ ...d, limite: 3 }, linhas);
    assert.deepEqual([so3.linhas.length, so3.cortadas, so3.linhas[4].valores.s], [5, 1, '6.0000'], 'o subtotal continua sendo de tudo');
  });

  test('acumulado no subtotal: até onde se chegou no fim do bloco, com o que se calcula sobre ele, nos dois períodos', () => {
    const d = doc({ comparar: 'periodo_anterior', grupos: [{ campo: 'direcao' }, { campo: 'parceiro' }], subtotais: true, colunas: [{ id: 's', conta: 'soma', campo: 'valor' }, { id: 'ac', acumulado: 's' }, { id: 'pc', nome: 'Até aqui', percentual: 'ac' }, { id: 'an', anterior: 'ac' }, { id: 'va', variacao: 'ac' }] });
    const receber = { direcao: 'RECEBER' };
    const r = montar(d, [t('A', '1'), t('B', '4'), t('A', '5', receber)], [t('A', '2'), t('A', '2', receber)]);
    assert.deepEqual(r.linhas.map((l) => [l.tipo, l.valores.ac, l.valores.pc, l.valores.an, l.valores.va]), [
      ['linha', '1.0000', '10.0', '2.0000', '-50.0'], ['linha', '5.0000', '50.0', '2.0000', '150.0'], ['subtotal', '5.0000', '50.0', '2.0000', '150.0'],
      ['linha', '10.0000', '100.0', '4.0000', '150.0'], ['subtotal', '10.0000', '100.0', '4.0000', '150.0'],
    ]);
    assert.deepEqual([r.linhas[2].unidades.ac, r.total.valores.ac], ['BRL', '10.0000']);
    const misto = montar(d, [t('A', '1'), t('B', '4', { moeda: 'USD' })], []);
    assert.deepEqual([misto.linhas[2].valores.ac, misto.linhas[2].motivos.ac], [null, 'MOEDAS_MISTURADAS']);
  });

  test('comparação: antes, variação, grupo que sumiu e grupo novo', () => {
    const d = doc({ comparar: 'periodo_anterior', grupos: [{ campo: 'parceiro' }], colunas: [{ id: 's', conta: 'soma', campo: 'valor' }, { id: 'a', anterior: 's' }, { id: 'v', variacao: 's' }] });
    const r = montar(d, [t('A', '15'), t('N', '3')], [t('A', '10'), t('Z', '4')]);
    assert.deepEqual(r.linhas.map((l) => [l.valores.parceiro, l.valores.s, l.valores.a, l.valores.v, l.motivos.v ?? null]), [
      ['A', '15.0000', '10.0000', '50.0', null], ['N', '3.0000', '0.0000', null, 'DIVISAO_POR_ZERO'], ['Z', '0.0000', '4.0000', '-100.0', null],
    ]);
    assert.deepEqual([r.total.valores.s, r.total.valores.a, r.total.valores.v], ['18.0000', '14.0000', '28.6']);
  });

  test('real com dólar e quilo com litro nunca viram um número', () => {
    const d = doc({ comparar: 'periodo_anterior', grupos: [{ campo: 'parceiro' }], colunas: [{ id: 's', conta: 'soma', campo: 'valor' }, { id: 'p', percentual: 's' }, { id: 'ac', acumulado: 's' }, { id: 'v', variacao: 's' }, { id: 'f', nome: 'Falta', formula: { op: 'subtrair', args: [{ campo: 's' }, { campo: 's' }] } }] });
    const r = montar(d, [t('A', '1'), t('B', '1', { moeda: 'USD' }), t('C', '1'), t('C', '1', { moeda: 'USD' })], [t('A', '1', { moeda: 'USD' })]);
    const [a, b, c] = r.linhas;
    assert.deepEqual([a.valores.s, a.unidades.s, b.unidades.s, c.valores.s, c.motivos], ['1.0000', 'BRL', 'USD', null, { s: 'MOEDAS_MISTURADAS', p: 'MOEDAS_MISTURADAS', ac: 'MOEDAS_MISTURADAS', v: 'MOEDAS_MISTURADAS', f: 'MOEDAS_MISTURADAS' }]);
    assert.deepEqual([a.motivos, r.total.valores.s, r.total.motivos.s], [{ p: 'MOEDAS_MISTURADAS', ac: 'MOEDAS_MISTURADAS', v: 'MOEDAS_MISTURADAS' }, null, 'MOEDAS_MISTURADAS']);
    const zero = montar(doc({ grupos: [{ campo: 'parceiro' }], colunas: [{ id: 's', conta: 'soma', campo: 'valor' }, { id: 'f', nome: 'Ou zero', formula: { op: 'se_vazio', args: [{ campo: 's' }, { valor: '0' }] } }] }), [t('C', '1'), t('C', '1', { moeda: 'USD' })]);
    assert.deepEqual([zero.linhas[0].valores.f, zero.linhas[0].motivos.f], [null, 'MOEDAS_MISTURADAS'], '"se estiver vazio, use zero" não esconde a mistura (D-PROD-846)');
    const s = (produto, quantidade, unidade) => ({ dia: '2027-06-01', produto, quantidade, unidade, custo: '0', moeda: 'BRL', area: null });
    const e = montar(doc({ fonte: 'saidas', grupos: [{ campo: 'produto' }, { campo: 'unidade' }], colunas: [{ id: 'q', conta: 'soma', campo: 'quantidade' }, { id: 'ac', acumulado: 'q' }] }), [s('Sal', '1', 'KG'), s('Sal', '2', 'KG'), s('Diesel', '5', 'L')]);
    assert.deepEqual([col(e, 'q'), e.linhas[1].unidades.q, col(e, 'ac'), e.total.valores.q, e.total.motivos.q], [['5.0000', '3.0000'], 'KG', [null, null], null, 'UNIDADES_MISTURADAS']);
  });

  test('sem nenhuma linha: a soma é zero, a média não tem valor, a lista é vazia', () => {
    const d = doc({ colunas: [{ id: 's', conta: 'soma', campo: 'valor' }, { id: 'm', conta: 'media', campo: 'valor' }, { id: 'n', conta: 'contagem' }] });
    const r = montar(d, []);
    assert.deepEqual([r.linhas.length, r.linhas[0].valores, r.linhas[0].motivos, r.total], [1, { s: '0.0000', m: null, n: '0' }, { m: 'VALOR_AUSENTE' }, null]);
    assert.deepEqual(montar(doc({ colunas: [{ id: 'p', campo: 'parceiro' }] }), []).linhas, []);
  });

  test('não mexe nas linhas nem na definição recebidas', () => {
    const d = Object.freeze(doc({ grupos: [{ campo: 'parceiro' }], colunas: [{ id: 's', conta: 'soma', campo: 'valor' }] }));
    const linhas = [Object.freeze(t('B', '1')), Object.freeze(t('A', '1'))];
    montar(d, Object.freeze(linhas));
    assert.equal(linhas[0].parceiro, 'B');
  });
});

describe('a revisão independente', () => {
  const g = (colunas, mais = {}) => doc({ grupos: [{ campo: 'parceiro' }], colunas, ...mais });
  const S = { id: 's', nome: 'S', conta: 'soma', campo: 'valor' };
  const c = (campo) => ({ campo });

  test('1: a conta usa qualquer coluna de antes: anterior, variação, percentual e acumulado, no total também', () => {
    const d = g([
      S, { id: 'a', anterior: 's' }, { id: 'dif', nome: 'Diferença', formula: { op: 'subtrair', args: [c('s'), { op: 'se_vazio', args: [c('a'), { valor: '0' }] }] } }, { id: 'v', variacao: 's' }, { id: 'meia', nome: 'M', formula: { op: 'dividir', args: [c('v'), { valor: '2' }] } },
      { id: 'p', percentual: 's' }, { id: 'pa', anterior: 'p' }, { id: 'pv', variacao: 'p' }, { id: 'ac', acumulado: 's' }, { id: 'abc', nome: 'Até aqui', percentual: 'ac' }, { id: 'resto', nome: 'R', formula: { op: 'subtrair', args: [{ valor: '100' }, c('abc')] } },
    ], { comparar: 'periodo_anterior', ordenar: [{ coluna: 's', sentido: 'decresce' }] });
    const r = montar(d, [t('A', '15'), t('B', '5')], [t('A', '10'), t('B', '30')]);
    const ver = (id) => [...col(r, id), r.total.valores[id]].map((v) => (v === null ? null : Number(v)));
    assert.deepEqual(['dif', 'v', 'meia', 'p', 'pa', 'pv', 'ac', 'abc', 'resto'].map(ver), [
      [5, -25, -20], [50, -83.3, -50], [25, -41.67, -25], [75, 25, 100], [25, 75, 100], [200, -66.7, 0], [15, 20, 20], [75, 100, 100], [25, 0, 0],
    ]);
    assert.deepEqual(codigos({ ...d, ordenar: [{ coluna: 'resto', sentido: 'cresce' }] }), ['ordenar[0]:ordenar'], 'o que sai do acumulado também depende da ordem');
  });

  test('2: indicador de período sem período no relatório seria de outro período', () => {
    const filtro = { campo: 'vencimento', op: 'entre', valor: ['2027-07-01', '2027-07-31'] };
    assert.deepEqual(codigos(doc({ periodo: null, se: filtro, colunas: [{ id: 'v', campo: 'valor' }], indicadores: ['a.b'] })), ['indicadores[0]:periodo']);
  });

  test('3 e 8: fundo demais ou tipo trocado em qualquer parte é recusado, nunca derruba', () => {
    let fundo = '1';
    for (let i = 0; i < 5000; i += 1) fundo = [fundo];
    for (const ruim of [doc({ colunas: [{ id: 'f', nome: 'F', formula: { op: 'somar', args: fundo } }] }), doc({ se: { e: fundo } })]) assert.deepEqual([conferirRelatorio(ruim, ctx).guardavel, codigos(ruim)], [false, [':limite']]);
    const T = { toString: 1 };
    const bom = g([S, { id: 'p', percentual: 's' }], { se: { campo: 'direcao', op: 'igual', valor: 'PAGAR' }, ordenar: [{ coluna: 's', sentido: 'cresce' }], indicadores: ['a.b'] });
    const valores = [T, null, 5, true, 'x', [], [T], {}, { __proto__: null }];
    const trocar = (no, caminho) => {
      if (!no || typeof no !== 'object') return;
      for (const k of Object.keys(no)) for (const v of valores) {
        const novo = structuredClone(bom);
        let alvo = novo;
        for (const parte of caminho) alvo = alvo[parte];
        alvo[k] = v;
        const r = conferirRelatorio(novo, ctx);
        if (r.guardavel) { resumirRelatorio(novo, existe); paraQuemAbre(novo, existe); }
        if (r.ok) montarRelatorio(novo, { linhas: [t('A', '1')] }, { existe, hoje: HOJE });
      }
      for (const k of Object.keys(no)) trocar(no[k], [...caminho, k]);
    };
    trocar(bom, []);
    for (const id of ['constructor', 's__moeda', ['a']]) assert.equal(conferirRelatorio(doc({ colunas: [{ id, campo: 'valor' }] }), ctx).guardavel, false);
  });

  test('4: média de inteiro tem casas, no grupo e no total da lista', () => {
    const cab = { fontes: { x: { nome: 'X', modulo: 'm', natureza: 'retrato', data: null, campos: [{ id: 'n', nome: 'N', tipo: 'inteiro' }] } }, fatos: {}, indicadores: {}, operacoes: {} };
    const fazer = (mais) => { const d = { ...relatorioVazio('x'), fonte: 'x', ...mais }; assert.deepEqual(codigos(d, { existe: cab }), []); return montarRelatorio(d, { linhas: ['1', '2', '2'].map((n) => ({ n })) }, { existe: cab, hoje: HOJE }); };
    assert.deepEqual(fazer({ colunas: [{ id: 'm', conta: 'media', campo: 'n' }, { id: 'd', nome: 'D', formula: { op: 'multiplicar', args: [c('m'), { valor: '3' }] } }] }).linhas[0].valores, { m: '1.67', d: '5.00' });
    const r = fazer({ colunas: [{ id: 'n', campo: 'n', total: 'media' }] });
    assert.deepEqual([r.total.valores.n, r.linhas[0].valores.n], ['1.67', '1']);
  });

  test('5: a conta guarda a unidade da linha: o dobro do diesel não se acumula com o dobro do sal', () => {
    const s = (produto, quantidade, unidade) => ({ dia: '2027-06-01', produto, quantidade, unidade, area: '2' });
    const base = { fonte: 'saidas', grupos: [{ campo: 'produto' }, { campo: 'unidade' }] };
    const Q = { id: 'q', conta: 'soma', campo: 'quantidade' };
    const dobro = { id: 'd', nome: 'Dobro', formula: { op: 'multiplicar', args: [c('q'), { valor: '2' }] } };
    const r = montar(doc({ ...base, colunas: [Q, dobro, { id: 'ac', acumulado: 'd' }] }), [s('Diesel', '5', 'L'), s('Sal', '100', 'KG')]);
    assert.deepEqual([col(r, 'd'), r.linhas.map((l) => l.unidades.d), col(r, 'ac'), r.linhas[0].motivos.ac], [['10.00', '200.00'], ['L', 'KG'], [null, null], 'UNIDADES_MISTURADAS']);
    const porArea = [Q, { id: 'ar', conta: 'soma', campo: 'area' }, { id: 'r', nome: 'Por área', formula: { op: 'dividir', args: [c('q'), c('ar')] } }];
    assert.deepEqual([codigos(doc({ ...base, colunas: porArea })), codigos(doc({ ...base, colunas: [...porArea, { id: 'ac', acumulado: 'r' }] }))], [[], ['colunas[3].acumulado:unidade']]);
  });

  test('6: valor como grupo pede a moeda; valor sem unidade não ganha a dos outros; a coluna da moeda é reconhecida pelo campo', () => {
    assert.deepEqual(codigos(doc({ grupos: [{ campo: 'valor' }], colunas: [{ id: 'n', conta: 'contagem' }] })), ['grupos[0]:unidade']);
    const o = { casasDaMoeda: () => 2, moeda: 'BRL', instante: (v) => v, locale: 'pt-BR' };
    const tabela = (d, linhas) => escreverCsv(tabelaDoRelatorio(montar(d, linhas), o), { locale: 'pt-BR' }).slice(1).split('\r\n').slice(0, -1);
    const s = (quantidade, unidade) => ({ dia: '2027-06-01', produto: 'P', quantidade, unidade });
    assert.deepEqual(tabela(doc({ fonte: 'saidas', colunas: [{ id: 'q', campo: 'quantidade' }] }), [s('10', null), s('5', 'L')]), ['Quantidade;Quantidade: unidade', '10;', '5;L']);
    const falsa = doc({ colunas: [{ id: 'moeda', campo: 'parceiro' }, { id: 'v', campo: 'valor' }] });
    assert.deepEqual(tabela(falsa, [t('A', '10'), t('A', '10', { moeda: 'USD' })]), ['Parceiro;Valor;Valor: unidade', 'A;10,00;BRL', 'A;10,00;USD']);
    assert.deepEqual(tabela(doc({ colunas: [{ id: 'm', campo: 'moeda' }, { id: 'v', campo: 'valor' }] }), [t('A', '1'), t('A', '2', { moeda: 'USD' })]), ['Moeda;Valor', 'BRL;1,00', 'USD;2,00']);
  });

  test('7 e 18: o total diz quantos registros ficaram fora; contar uma coluna é contar as preenchidas', () => {
    const d = doc({ colunas: [{ id: 'f', nome: 'Falta', formula: { op: 'subtrair', args: [c('valor'), c('pago')] }, total: 'soma' }, { id: 'v', campo: 'valor', total: 'contagem' }] });
    const r = montar(d, [t('A', '10'), t('B', '1000', { pago: null }), t('C', null)]);
    assert.deepEqual([r.total.valores, r.total.vazios], [{ f: '10.0000', v: '2' }, { f: 2 }]);
    assert.deepEqual(montar(g([S]), [t('A', '1'), t('A', null)]).linhas[0].vazios, { s: 1 });
  });

  test('19, 20 e 23: percentual e acumulado só do que se soma; "as primeiras" não comparam moedas; maiúscula não separa grupo', () => {
    const media = { id: 'm', conta: 'media', campo: 'valor' };
    assert.deepEqual(codigos(g([media, { id: 'p', percentual: 'm' }, { id: 'a', acumulado: 'm' }])), ['colunas[1].percentual:conta', 'colunas[2].acumulado:conta']);
    const maior = g([S], { ordenar: [{ coluna: 's', sentido: 'decresce' }], limite: 1 });
    assert.throws(() => montar(maior, [t('A', '1000', { moeda: 'PYG' }), t('B', '900', { moeda: 'USD' })]), { codigo: 'ORDEM_MISTURADA' });
    assert.equal(montar(maior, [t('A', '1000'), t('B', '900')]).cortadas, 1);
    const r = montar(g([S, { id: 'q', conta: 'contagem_distinta', campo: 'parceiro' }]), [t('Sal', '1'), t('SAL', '2'), t('', '3'), t(null, '4')]);
    assert.deepEqual(r.linhas.map((l) => [l.valores.parceiro, l.valores.s]), [['Sal', '3.0000'], [null, '7.0000']]);
  });

  test('9 e 12: o resumo não cai com filtro pela metade; lista trocada é recusada na alteração', () => {
    assert.equal(resumirRelatorio(doc({ se: { e: 5 } }), existe).find((l) => l.rotulo === 'Filtro').valor, '(incompleta)');
    for (const a of [{ op: 'definir_colunas', colunas: [null] }, { op: 'ordenar', por: 'x' }, { op: 'agrupar', grupos: 'x' }, { op: 'escolher_indicadores', ids: 'x' }]) assert.equal(aplicarNoRelatorio(doc(), [a]).ok, false, a.op);
  });
});

describe('a permissão de quem abre', () => {
  const semValor = { ...existe, fontes: { titulos: { ...TITULOS, campos: TITULOS.campos.filter((c) => c.id !== 'valor') } }, indicadores: {} };
  const abrir = (d) => { const r = paraQuemAbre(d, semValor); return { ...r, erros: codigos(r.doc, { existe: semValor }) }; };

  test('a coluna que ela não vê sai, com as que dependem dela, e o relatório diz quantas', () => {
    const d = doc({ grupos: [{ campo: 'parceiro' }], indicadores: ['a.b'], colunas: [{ id: 'n', conta: 'contagem' }, { id: 's', conta: 'soma', campo: 'valor' }, { id: 'p', percentual: 's' }, { id: 'f', nome: 'F', formula: { op: 'dividir', args: [{ campo: 's' }, { campo: 'n' }] } }, { id: 'pp', conta: 'media_ponderada', campo: 'pago', peso: 'valor' }], ordenar: [{ coluna: 's', sentido: 'decresce' }] });
    const r = abrir(d);
    assert.deepEqual([r.doc.colunas.map((c) => c.id), r.doc.ordenar, r.doc.indicadores, r.escondidas, r.erros], [['n'], [], [], 5, []]);
    assert.equal(paraQuemAbre(d, existe).doc, d, 'quem vê tudo recebe igual');
  });

  test('filtrar, agrupar ou escolher as primeiras por um campo que ela não vê é recusado, nunca tirado em silêncio', () => {
    const col1 = [{ id: 'p', campo: 'parceiro' }];
    assert.deepEqual(abrir(doc({ colunas: col1, se: { campo: 'valor', op: 'maior', valor: '1000' } })).erros, ['se.campo:campo_desconhecido']);
    assert.deepEqual(abrir(doc({ colunas: [{ id: 'n', conta: 'contagem' }], grupos: [{ campo: 'valor' }] })).erros, ['grupos[0]:campo_desconhecido']);
    assert.deepEqual(abrir(doc({ colunas: [...col1, { id: 'v', campo: 'valor' }], ordenar: [{ coluna: 'v', sentido: 'decresce' }], limite: 10 })).erros, ['ordenar[0]:campo_desconhecido']);
    assert.deepEqual(abrir(doc({ fonte: 'saidas', colunas: col1 })).erros[0], 'fonte:dados_desconhecidos');
  });

  test('lê do banco só os campos usados, com as unidades deles', () => {
    const d = doc({ se: { e: [{ campo: 'direcao', op: 'igual', valor: 'PAGAR' }] }, grupos: [{ campo: 'parceiro' }], colunas: [{ id: 'pago', conta: 'soma', campo: 'valor' }, { id: 'x', nome: 'X', formula: { op: 'negativo', args: [{ campo: 'pago' }] } }] });
    assert.deepEqual(camposUsados(d, (id) => TITULOS.campos.find((c) => c.id === id)), ['direcao', 'moeda', 'parceiro', 'valor'], 'a coluna "pago" não é o campo "pago"');
  });
});

describe('alterações e construtor', () => {
  test('cada exemplo da lista funciona', () => {
    for (const a of ALTERACOES_DO_RELATORIO) {
      const base = { ...relatorioVazio('x'), colunas: [{ id: 'parte', campo: 'a' }, { id: 'total', campo: 'b' }] };
      const r = aplicarNoRelatorio(base, [{ op: a.op, ...a.exemplo }]);
      assert.ok(r.ok, `${a.op}: ${JSON.stringify(r)}`);
      assert.equal(conferirRelatorio(r.definicao, ctx).guardavel, true, a.op);
    }
  });

  test('D-PROD-777: a data do período é da lista; trocar de lista a tira', () => {
    const r = aplicarNoRelatorio({ ...doc(), periodo: { ...MES, campo: 'emissao' } }, [{ op: 'escolher_dados', fonte: 'saidas' }]);
    assert.deepEqual(r.definicao.periodo, MES);
  });

  test('do vazio ao publicável; trocar de dados limpa o que dependia deles; tudo ou nada', () => {
    const passos = [
      { op: 'escolher_dados', fonte: 'titulos' }, { op: 'definir_periodo', periodo: MES }, { op: 'agrupar', grupos: [{ campo: 'parceiro' }] },
      { op: 'coluna', coluna: { id: 's', nome: 'Total', conta: 'soma', campo: 'valor' } }, { op: 'coluna', coluna: { id: 'n', conta: 'contagem' }, antes_de: 's' }, { op: 'ordenar', por: [{ coluna: 's', sentido: 'decresce' }] },
    ];
    const r = aplicarNoRelatorio(relatorioVazio('Gastos'), passos);
    assert.deepEqual([conferirRelatorio(r.definicao, ctx).problemas, r.definicao.colunas.map((c) => c.id)], [[], ['n', 's']]);
    const sem = aplicarNoRelatorio(r.definicao, [{ op: 'remover_coluna', id: 's' }]).definicao;
    assert.deepEqual([sem.ordenar, r.definicao.ordenar.length], [[], 1]);
    const outra = aplicarNoRelatorio(r.definicao, [{ op: 'escolher_dados', fonte: 'saidas' }]).definicao;
    assert.deepEqual([outra.grupos, outra.colunas, outra.ordenar, outra.periodo], [[], [], [], MES]);
    const erro = aplicarNoRelatorio(r.definicao, [{ op: 'mostrar', limite: 5 }, { op: 'remover_coluna', id: 'z' }]);
    assert.deepEqual([erro.ok, erro.problemas[0].indice], [false, 1]);
    assert.equal(aplicarNoRelatorio(r.definicao, [{ op: 'rodar_sql' }]).problemas[0].codigo, 'operacao_desconhecida');
  });

  test('o resumo é para gente, e a comparação diz o que muda', () => {
    const d = doc({ nome: 'Gastos', comparar: 'periodo_anterior', se: { campo: 'direcao', op: 'igual', valor: 'PAGAR' }, grupos: [{ campo: 'parceiro' }], colunas: [{ id: 's', nome: 'Total', conta: 'soma', campo: 'valor' }], ordenar: [{ coluna: 's', sentido: 'decresce' }], limite: 5 });
    assert.deepEqual(resumirRelatorio(d, existe).map((l) => `${l.rotulo}: ${l.valor}`), [
      'Nome: Gastos', 'Dados: Contas, este mês', 'Compara com: o período anterior', 'Filtro: Pagar ou receber é A pagar', 'Agrupa por: Parceiro', 'Colunas: Total', 'Ordem: Total, do maior para o menor', 'Mostra: só as 5 primeiras linhas; o total é de tudo',
    ]);
    assert.deepEqual(compararRelatorios(d, { ...d, nome: 'Outro', limite: null }).map((m) => [m.nivel, m.codigo]), [['livre', 'nome'], ['atencao', 'limite']]);
    const c = criarConstrutorDoRelatorio({ nomes: () => existe });
    assert.deepEqual(['alteracoes', 'vazia', 'aplicar', 'conferir', 'vocabulario', 'resumir'].filter((k) => c[k] === undefined), []);
    assert.deepEqual(c.vocabulario(ctx).dados.map((x) => [x.id, x.pede_periodo]), [['titulos', true], ['saidas', true], ['saldo', false]]);
    assert.equal(TIPO_DE_DEFINICAO_RELATORIO.id, 'relatorio');
  });
});

describe('os arquivos', () => {
  const o = { casasDaMoeda: (m) => (m === 'JPY' ? 0 : 2), moeda: 'BRL', instante: (v) => v, locale: 'pt-BR' };
  const lista = (linhas, colunas = [{ id: 'p', campo: 'parceiro' }, { id: 'd', campo: 'vencimento' }, { id: 'v', campo: 'valor', total: 'soma' }]) => tabelaDoRelatorio(montar(doc({ colunas }), linhas), o);

  test('CSV: idioma da fazenda, aspas, unidade no título e total', () => {
    const tabela = lista([t('A; "B"', '1234.5'), t('C', '0.0345')]);
    assert.equal(escreverCsv(tabela, { locale: 'pt-BR' }), '\ufeffParceiro;Vencimento;Valor (BRL)\r\n"A; ""B""";10/06/2027;1234,50\r\nC;10/06/2027;0,0345\r\nTotal;;1234,5345\r\n');
    assert.equal(escreverCsv(tabela, { locale: 'en-US' }).split('\r\n')[1], '"A; ""B""",06/10/2027,1234.50');
  });

  test('D-PROD-777: a opção gravada em código sai com o nome dela', () => {
    const tabela = lista([t('A', '1')], [{ id: 'd', campo: 'direcao' }, { id: 'p', campo: 'parceiro' }]);
    assert.deepEqual(tabela.linhas[0].celulas, [{ t: 's', v: 'A pagar' }, { t: 's', v: 'A' }]);
    assert.deepEqual([nomeDaOpcao('NAO_MAPEADA'), nomeDaOpcao('KG'), nomeDaOpcao('Teca')], ['Nao mapeada', 'KG', 'Teca']);
  });

  test('mês no jeito do idioma; contagem não finge ser dinheiro', () => {
    const d = doc({ grupos: [{ campo: 'vencimento', por: 'mes' }], colunas: [{ id: 'n', conta: 'contagem' }] });
    const em = (locale) => escreverCsv(tabelaDoRelatorio(montar(d, [t('A', '1')]), { ...o, locale }), { locale }).split('\r\n')[1].split(/[;,]/)[0];
    assert.deepEqual([em('pt-BR'), em('ja-JP')], ['06/2027', '2027/06']);
    assert.match(escreverCsv(lista([t('A', '1'), t('B', null)], [{ id: 'v', campo: 'valor', total: 'contagem' }]), { locale: 'pt-BR' }), /\r\n1 com valor\r\n$/);
  });

  test('duas moedas ganham a coluna da moeda, e o total diz por que não existe', () => {
    assert.equal(escreverCsv(lista([t('A', '1'), t('B', '2', { moeda: 'JPY' })]), { locale: 'pt-BR' }), '\ufeffParceiro;Vencimento;Valor;Valor: unidade\r\nA;10/06/2027;1,00;BRL\r\nB;10/06/2027;2;JPY\r\nTotal;;moedas diferentes;\r\n');
  });

  test('nenhum texto vira fórmula no CSV; número negativo continua número', () => {
    for (const ruim of ['=1+1', '+55', '-2', '@SUM(A1)', '\t=1', '\r=1', '  =1', '\u00a0=1', '＝1', '\n=1']) assert.equal(semFormula(ruim), `'${ruim}`);
    for (const bom of ['Sal', '1=1', 'a-b', '', ' x']) assert.equal(semFormula(bom), bom);
    const csv = escreverCsv(lista([t('=HYPERLINK("http://x";"clique")', '-5')]), { locale: 'pt-BR' });
    assert.equal(csv.split('\r\n')[1], `"'=HYPERLINK(""http://x"";""clique"")";10/06/2027;-5,00`);
  });

  test('a planilha abre: texto é texto, número é número, data é data e número comprido não perde algarismo', () => {
    const tabela = lista([t('=1+1 & <b>\u0000"x"\ud800', '1234.5678'), t('C', '1234567890123456.78', { vencimento: '1899-01-01' })]);
    const zip = fazerZip(partesDoXlsx([{ nome: 'Relatório', tabela }]));
    const ler = abrirZip(zip);
    const folha = ler('xl/worksheets/sheet1.xml');
    assert.doesNotMatch(folha, /<f>/);
    const { abas: [aba] } = lerXlsx(ler);
    assert.equal(aba.nome, 'Relatório');
    const celulas = aba.linhas.map((l) => l.celulas);
    assert.ok(folha.includes('<c r="A2" s="0" t="inlineStr"><is><t xml:space="preserve">=1+1 &amp; &lt;b&gt;&quot;x&quot;</t></is></c>'), 'sem fórmula, sem marca e sem caractere proibido');
    assert.match(JSON.stringify(celulas[1]), /1234\.5678/);
    assert.match(JSON.stringify(celulas[1]), /2027-06-10/);
    assert.match(JSON.stringify(celulas[2]), /1234567890123456\.78/);
    assert.match(folha, /<c r="C2" s="\d+"><v>1234\.5678<\/v><\/c>/);
    assert.match(folha, /<c r="C3" s="0" t="inlineStr">/);
    assert.deepEqual(fazerZip(partesDoXlsx([{ nome: 'Relatório', tabela }])), zip, 'o mesmo conteúdo dá o mesmo arquivo');
  });
});
