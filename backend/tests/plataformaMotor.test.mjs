/**
 * Base compartilhada da plataforma (condições, fórmulas, agregações, períodos, dependências). Teste puro, sem banco.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  avaliarCondicao, avaliarFormula, compilarFormula, decimal, diasEntre, ErroPlataforma, lerGrandeza, lerValor, operadoresDoTipo, ordenarDependencias,
  periodoDeComparacao, resolverPeriodo, unidadeCanonica, validarCondicao, validarFormula,
} from '../../compartilhado/plataforma/index.js';
import { Dec } from '../src/modules/financeiro/decimalFinanceiro.js';

const c = (campo) => ({ campo });
const k = (valor, grandeza) => (grandeza ? { valor, grandeza } : { valor });
const op = (nome, ...args) => ({ op: nome, args });

const CAMPOS = {
  peso: { tipo: 'decimal', grandeza: 'massa' },
  area: { tipo: 'decimal', grandeza: 'area' },
  custo: { tipo: 'decimal', grandeza: 'dinheiro' },
  cabecas: { tipo: 'inteiro', grandeza: 'cabecas' },
  entrada: { tipo: 'data' },
  nome: { tipo: 'texto' },
  ativo: { tipo: 'booleano' },
  situacao: { tipo: 'opcao', opcoes: ['ABERTO', 'QUITADO'] },
  visto: { tipo: 'instante' },
  itens: { tipo: 'tabela', campos: { qtd: { tipo: 'decimal', grandeza: 'massa' }, preco: { tipo: 'decimal', grandeza: { dinheiro: 1, massa: -1 } }, tipo: { tipo: 'texto' } } },
};
const calc = (f, valores = {}, extra = {}) => avaliarFormula(f, valores, { campos: CAMPOS, ...extra });
const codigos = (f, extra = {}) => validarFormula(f, { campos: CAMPOS, ...extra }).erros.map((e) => e.codigo);

describe('decimal exato', () => {
  test('0,1 + 0,2 é 0,3 e a dízima volta inteira', () => {
    assert.equal(calc(op('somar', k('0.1'), k('0.2'))).valor, '0.3');
    assert.equal(calc(op('multiplicar', op('dividir', k('10'), k('3')), k('3'))).valor, '10');
  });
  test('arredonda meio para longe do zero, igual ao decimal do servidor', () => {
    for (const [x, casas] of [['2.5', 0], ['-2.5', 0], ['1.005', 2], ['-1.005', 2], ['0.00005', 4], ['7984815747.9459', 2], ['-0.004', 2], ['999.995', 2]]) {
      const meu = decimal.escreverDecimal(decimal.lerDecimal(x), casas);
      const deles = new Dec(x).toFixed(casas);
      assert.equal(meu, deles === '-0.00' ? '0.00' : deles, `${x} em ${casas}`);
    }
  });
  test('mil contas aleatórias batem com o decimal do servidor', () => {
    let semente = 7;
    const sorteio = () => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente; };
    for (let i = 0; i < 1000; i += 1) {
      const a = `${sorteio() % 2 ? '-' : ''}${sorteio() % 1000000}.${String(sorteio() % 10000).padStart(4, '0')}`;
      const b = `${(sorteio() % 9999) + 1}.${String(sorteio() % 100).padStart(2, '0')}`;
      const esperado = new Dec(a).times(b).div('7.3').toFixed(6);
      assert.equal(calc(op('dividir', op('multiplicar', k(a), k(b)), k('7.3')), {}, { casas: 6 }).valor, esperado, `${a} × ${b}`);
    }
  });
  test('número com ponto flutuante e texto fora do formato são recusados', () => {
    for (const ruim of [1.5, '1,5', '1.234,56', '1e3', 'abc', '', 'NaN', Infinity]) assert.throws(() => decimal.lerDecimal(ruim), ErroPlataforma, String(ruim));
    assert.equal(calc(c('peso'), { peso: 1.5 }).erro.codigo, 'NUMERO_INVALIDO');
  });
  test('conta que cresce sem parar é cortada', () => {
    let f = k('9'.repeat(40));
    for (let i = 0; i < 5; i += 1) f = op('multiplicar', ...Array(20).fill(f));
    assert.ok(codigos(f).includes('LIMITE_EXCEDIDO'));
  });
});

describe('fórmulas', () => {
  test('custo por hectare: valor, unidade e dependências', () => {
    const f = op('dividir', c('custo'), c('area'));
    const v = validarFormula(f, { campos: CAMPOS });
    assert.deepEqual([v.ok, v.tipo, v.grandeza, v.dependencias], [true, 'decimal', { dinheiro: 1, area: -1 }, ['custo', 'area']]);
    assert.equal(unidadeCanonica(v.grandeza), 'moeda/ha');
    assert.equal(calc(f, { custo: '1000.00', area: '7.5' }, { casas: 2 }).valor, '133.33');
  });
  test('divisão por zero e valor vazio ficam sem valor, com o motivo', () => {
    const f = op('dividir', c('custo'), c('area'));
    assert.deepEqual([calc(f, { custo: '10', area: '0' }).valor, calc(f, { custo: '10', area: '0' }).motivo], [null, 'DIVISAO_POR_ZERO']);
    assert.deepEqual([calc(f, { custo: '10' }).valor, calc(f, { custo: '10' }).motivo], [null, 'VALOR_AUSENTE']);
    assert.equal(calc(op('percentual', c('peso'), k('0', 'massa')), { peso: '1' }).motivo, 'DIVISAO_POR_ZERO');
    assert.equal(calc(op('se_vazio', c('peso'), k('0')), {}).valor, '0');
  });
  test('grandezas diferentes não se somam nem se comparam', () => {
    assert.deepEqual(codigos(op('somar', c('peso'), c('area'))), ['UNIDADE_INCOMPATIVEL']);
    assert.deepEqual(codigos(op('subtrair', c('custo'), k('1', 'massa'))), ['UNIDADE_INCOMPATIVEL']);
    assert.deepEqual(codigos({ op: 'se', condicao: { campo: 'peso', op: 'maior', valor: { campo: 'area' } }, args: [k('1'), k('0')] }), ['UNIDADE_INCOMPATIVEL']);
    assert.deepEqual(codigos(op('somar', c('peso'), k('10'))), [], 'constante sem unidade aceita a do outro lado');
  });
  test('soma, média, ponderada, contagens e extremos de uma lista', () => {
    const itens = [{ qtd: '10', preco: '2.50', tipo: 'Sal' }, { qtd: '30', preco: '1.10', tipo: 'sal' }, { qtd: null, preco: '9', tipo: 'Ureia' }];
    const ag = (agregar, extra) => calc({ agregar, tabela: 'itens', ...extra }, { itens });
    assert.equal(ag('soma', { valor: op('multiplicar', c('qtd'), c('preco')) }).valor, '58');
    assert.deepEqual(ag('soma', { valor: c('qtd') }).avisos, [{ codigo: 'VALORES_VAZIOS_IGNORADOS', tabela: 'itens', quantidade: 1 }]);
    assert.equal(ag('media', { valor: c('qtd') }).valor, '20', 'vazio não vira zero na média');
    assert.equal(ag('media_ponderada', { valor: c('preco'), peso: c('qtd') }).valor, '1.45');
    assert.equal(ag('contagem', {}).valor, '3');
    assert.equal(ag('contagem_distinta', { valor: c('tipo') }).valor, '2');
    assert.equal(ag('maximo', { valor: c('preco') }).valor, '9');
    assert.equal(ag('minimo', { valor: c('preco') }).valor, '1.1');
    assert.equal(ag('soma', { valor: c('qtd'), onde: { campo: 'tipo', op: 'igual', valor: 'SAL' } }).valor, '40');
    assert.equal(ag('soma', { valor: c('qtd'), onde: { expressao: op('multiplicar', c('qtd'), c('preco')), op: 'maior', valor: '30' } }).valor, '30');
  });
  test('lista vazia soma zero; lista só com vazios fica sem valor', () => {
    const f = { agregar: 'soma', tabela: 'itens', valor: c('qtd') };
    assert.equal(calc(f, { itens: [] }).valor, '0');
    assert.equal(calc(f, { itens: [{ qtd: null }] }).motivo, 'VALOR_AUSENTE');
    assert.equal(calc(f, {}).motivo, 'VALOR_AUSENTE', 'lista que não veio não é lista vazia');
  });
  test('comparação com o período anterior', () => {
    const f = op('variacao_percentual', c('custo'), { periodo: 'anterior', de: c('custo') });
    assert.equal(calc(f, { custo: '150' }, { anterior: { custo: '120' } }).valor, '25');
    assert.equal(calc(f, { custo: '150' }, { anterior: { custo: '0' } }).motivo, 'DIVISAO_POR_ZERO');
    assert.equal(calc(f, { custo: '150' }).motivo, 'VALOR_AUSENTE');
    assert.equal(calc(op('variacao_percentual', k('-5'), k('-10'))).valor, '50');
  });
  test('condição, arredondamento, datas e hoje', () => {
    const f = { op: 'se', condicao: { campo: 'ativo', op: 'igual', valor: true }, args: [k('1'), k('2')] };
    assert.deepEqual([calc(f, { ativo: true }).valor, calc(f, { ativo: false }).valor, calc(f, {}).valor], ['1', '2', '2']);
    assert.equal(calc({ op: 'arredondar', args: [k('2.345')], casas: 2 }).valor, '2.35');
    const dias = op('dias_entre', c('entrada'), { hoje: true });
    assert.equal(calc(dias, { entrada: '2026-12-01' }, { hoje: '2026-12-21' }).valor, '20');
    assert.deepEqual(validarFormula(dias, { campos: CAMPOS }).grandeza, { dias: 1 });
    assert.equal(calc(dias, { entrada: '2026-12-01' }).erro.codigo, 'HOJE_AUSENTE');
    // Dias que faltam para uma data mais um prazo; a parte quebrada do prazo não conta.
    const falta = op('dias_entre', { hoje: true }, op('somar_dias', c('entrada'), k('30.9')));
    assert.equal(calc(falta, { entrada: '2026-12-01' }, { hoje: '2026-12-21' }).valor, '10');
    assert.equal(calc(falta, {}, { hoje: '2026-12-21' }).motivo, 'VALOR_AUSENTE');
    assert.deepEqual(codigos(op('somar_dias', k('1'), k('1'))), ['TIPO_INCOMPATIVEL']);
  });
  test('indicador que usa indicador', () => {
    const f = op('dividir', { indicador: 'custo.total' }, { indicador: 'rebanho.cabecas' });
    const indicadores = { 'custo.total': { grandeza: 'dinheiro' }, 'rebanho.cabecas': { tipo: 'inteiro', grandeza: 'cabecas' } };
    const v = validarFormula(f, { campos: {}, indicadores });
    assert.deepEqual([v.ok, v.dependencias], [true, ['indicador:custo.total', 'indicador:rebanho.cabecas']]);
    assert.equal(compilarFormula(f, { campos: {}, indicadores })({}, { indicadores: { 'custo.total': '900', 'rebanho.cabecas': '30' } }).valor, '30');
    assert.deepEqual(codigos({ indicador: 'constructor' }, { indicadores }), ['INDICADOR_DESCONHECIDO']);
  });
  test('unidades: hora com minuto e metro cúbico com barril só se juntam depois de converter', () => {
    const campos = {
      h: { tipo: 'decimal', grandeza: 'tempo' }, min: { tipo: 'inteiro', grandeza: 'tempo', unidade: 'min' },
      m3: { tipo: 'decimal', grandeza: 'volume', unidade: 'm³' }, barril: { tipo: 'decimal', grandeza: 'volume', unidade: 'barril' }, sacas: { tipo: 'decimal', grandeza: 'massa', unidade: 'saca' },
    };
    const v = { h: '1.5', min: '40', m3: '2', barril: '3', sacas: '4' };
    const soma = (a, b) => ({ op: 'somar', args: [a, b] });
    for (const [a, b] of [['h', 'min'], ['m3', 'barril']]) {
      assert.equal(validarFormula(soma({ campo: a }, { campo: b }), { campos }).erros[0]?.codigo, 'UNIDADE_INCOMPATIVEL');
      assert.equal(validarCondicao({ campo: a, op: 'maior', valor: { campo: b } }, { campos }).ok, false);
    }
    const emHoras = soma({ campo: 'h' }, { op: 'converter', args: [{ campo: 'min' }], para: 'h' });
    assert.equal(avaliarFormula(emHoras, v, { campos, casas: 4 }).valor, '2.1667');
    assert.deepEqual(validarFormula(emHoras, { campos }).grandeza, { tempo: 1 });
    assert.equal(avaliarFormula({ op: 'converter', args: [{ campo: 'm3' }], para: 'L' }, v, { campos }).valor, '2000');
    assert.equal(avaliarFormula(soma({ campo: 'sacas' }, { campo: 'sacas' }), v, { campos }).valor, '8');
    for (const para of ['L', 'm3']) assert.equal(validarFormula({ op: 'converter', args: [{ campo: 'barril' }], para }, { campos }).ok, false, 'barril não tem conversão');
    assert.equal(validarFormula({ op: 'converter', args: [{ campo: 'h' }], para: 'km' }, { campos }).ok, false);
    assert.throws(() => lerGrandeza('volume', 'a:b'), /unidade/);
  });

  test('linhas de unidades ou moedas diferentes não dão total; as zeradas não atrapalham', () => {
    const campos = { itens: { tipo: 'tabela', campos: { q: { tipo: 'decimal', unidade_de: 'u' }, u: { tipo: 'texto' }, v: { tipo: 'decimal', grandeza: 'dinheiro', unidade_de: 'm' }, m: { tipo: 'texto' } } } };
    const total = (campo) => ({ agregar: 'soma', tabela: 'itens', valor: { campo } });
    const conta = (campo, itens) => avaliarFormula(total(campo), { itens }, { campos });
    assert.equal(conta('q', [{ q: '1', u: 'KG' }, { q: '2', u: 'KG' }, { q: '0', u: 'L' }]).valor, '3');
    assert.deepEqual([conta('q', [{ q: '1', u: 'KG' }, { q: '2', u: 'L' }])].map((x) => [x.valor, x.motivo]), [[null, 'UNIDADES_MISTURADAS']]);
    const reais = conta('v', [{ v: '1', m: 'BRL' }, { v: '2.5', m: 'BRL' }]);
    assert.deepEqual([reais.valor, reais.moeda], ['3.5', 'BRL']);
    assert.equal(conta('v', [{ v: '1', m: 'BRL' }, { v: '2', m: 'USD' }]).motivo, 'MOEDAS_MISTURADAS');
    assert.equal(avaliarFormula({ op: 'se_vazio', args: [total('q'), { valor: '0' }] }, { itens: [{ q: '1', u: 'KG' }, { q: '2', u: 'L' }] }, { campos }).motivo, 'UNIDADES_MISTURADAS', 'trocar por zero esconderia o erro');
    // Média com peso: a linha sem peso fica fora da conta, e a unidade e a moeda dela também.
    campos.itens.campos.p = { tipo: 'decimal' };
    const media = (campo, itens) => avaliarFormula({ agregar: 'media_ponderada', tabela: 'itens', valor: { campo }, peso: { campo: 'p' } }, { itens }, { campos });
    const semPeso = media('q', [{ q: '10', u: 'KG', p: '1' }, { q: '20', u: 'L', p: null }]);
    assert.deepEqual([semPeso.valor, semPeso.avisos.map((x) => x.codigo)], ['10', ['VALORES_VAZIOS_IGNORADOS']]);
    const umaMoeda = media('v', [{ v: '10', m: 'BRL', p: '1' }, { v: '20', m: 'USD', p: null }]);
    assert.deepEqual([umaMoeda.valor, umaMoeda.moeda], ['10', 'BRL']);
    assert.equal(media('q', [{ q: '10', u: 'KG', p: '1' }, { q: '20', u: 'L', p: '1' }]).motivo, 'UNIDADES_MISTURADAS');
    assert.equal(media('v', [{ v: '10', m: 'BRL', p: '1' }, { v: '20', m: 'USD', p: '1' }]).motivo, 'MOEDAS_MISTURADAS');
  });

  test('número com a unidade noutra coluna só se junta com quem usa a mesma coluna; duas moedas nunca somam', () => {
    const linha = { q: { tipo: 'decimal', unidade_de: 'u' }, minimo: { tipo: 'decimal', unidade_de: 'u' }, u: { tipo: 'texto' }, litros: { tipo: 'decimal', unidade_de: 'ul' }, ul: { tipo: 'texto' }, puro: { tipo: 'decimal' } };
    const campos = { x: { tipo: 'tabela', campos: linha }, y: { tipo: 'tabela', campos: linha } };
    const total = (tabela, campo = 'q') => ({ agregar: 'soma', tabela, valor: { campo } });
    const recusa = (f, c = campos) => validarFormula(f, { campos: c }).erros[0]?.codigo;
    assert.equal(recusa({ op: 'somar', args: [total('x'), total('y')] }), 'UNIDADE_INCOMPATIVEL', 'a soma de uma lista com a de outra');
    assert.equal(recusa({ op: 'somar', args: [total('x'), total('x', 'minimo')] }), undefined, 'a mesma coluna de unidade');
    assert.equal(recusa({ agregar: 'soma', tabela: 'x', valor: { op: 'somar', args: [{ campo: 'q' }, { campo: 'litros' }] } }), 'UNIDADE_INCOMPATIVEL');
    assert.equal(validarCondicao({ campo: 'q', op: 'menor', valor: { campo: 'minimo' } }, { campos: linha }).ok, true);
    assert.equal(validarCondicao({ campo: 'q', op: 'menor', valor: { campo: 'litros' } }, { campos: linha }).ok, false);
    assert.equal(validarCondicao({ campo: 'q', op: 'menor', valor: { campo: 'puro' } }, { campos: linha }).ok, false);
    const garantida = { op: 'em_unidade', args: [total('x')], grandeza: 'volume' };
    assert.deepEqual(validarFormula(garantida, { campos }).grandeza, { volume: 1 });
    assert.equal(recusa({ op: 'em_unidade', args: [{ campo: 'puro' }], grandeza: 'volume' }, linha), 'UNIDADE_INCOMPATIVEL');

    const dinheiro = { a: { tipo: 'decimal', grandeza: 'dinheiro', unidade_de: 'ma' }, ma: { tipo: 'texto' }, b: { tipo: 'decimal', grandeza: 'dinheiro', unidade_de: 'mb' }, mb: { tipo: 'texto' } };
    const soma = { op: 'somar', args: [{ campo: 'a' }, { campo: 'b' }] };
    assert.equal(avaliarFormula(soma, { a: '1', ma: 'BRL', b: '2', mb: 'USD' }, { campos: dinheiro }).motivo, 'MOEDAS_MISTURADAS');
    assert.equal(avaliarFormula(soma, { a: '1', ma: 'BRL', b: '0', mb: 'USD' }, { campos: dinheiro }).valor, '1');
    const contar = { agregar: 'contagem', tabela: 't', valor: { campo: 'a' } };
    assert.equal(avaliarFormula(contar, { t: [{ a: '1', ma: 'BRL' }, { a: '1', ma: 'USD' }] }, { campos: { t: { tipo: 'tabela', campos: dinheiro } } }).valor, '2', 'contar não soma moeda');
  });

  test('somar milhares de divisões não estoura, e poucas continuam exatas', () => {
    const campos = { t: { tipo: 'tabela', campos: { a: { tipo: 'decimal' }, b: { tipo: 'decimal' } } } };
    const conta = (agregar) => ({ agregar, tabela: 't', valor: { op: 'dividir', args: [{ campo: 'a' }, { campo: 'b' }] } });
    assert.equal(avaliarFormula(conta('soma'), { t: ['3', '3', '3'].map((b) => ({ a: '1', b })) }, { campos }).valor, '1');
    const muitas = Array.from({ length: 5000 }, (_, i) => ({ a: String(i + 1), b: String(2 * i + 7) }));
    const esperado = muitas.reduce((t, l) => t.plus(new Dec(l.a).dividedBy(l.b)), new Dec(0));
    assert.equal(avaliarFormula(conta('soma'), { t: muitas }, { campos, casas: 8 }).valor, esperado.toFixed(8));
    assert.equal(avaliarFormula(conta('media'), { t: muitas }, { campos, casas: 8 }).valor, esperado.dividedBy(5000).toFixed(8));
  });

  test('parâmetro que a pessoa ajusta', () => {
    const contexto = { campos: { dias: { tipo: 'inteiro', grandeza: 'dias' } }, parametros: { horas: { tipo: 'decimal', grandeza: { tempo: 1, dias: -1 } } } };
    const conta = { op: 'multiplicar', args: [{ campo: 'dias' }, { parametro: 'horas' }] };
    assert.equal(avaliarFormula(conta, { dias: '30' }, { ...contexto, parametrosValores: { horas: '8' } }).valor, '240');
    assert.deepEqual(validarFormula(conta, contexto).grandeza, { tempo: 1 });
    assert.equal(validarFormula({ parametro: 'outro' }, contexto).ok, false);
  });

  test('fórmulas inválidas são recusadas com o caminho do problema', () => {
    const casos = [
      [null, 'FORMULA_INVALIDA'], [[], 'FORMULA_INVALIDA'], ['peso * 2', 'FORMULA_INVALIDA'], [{}, 'FORMULA_INVALIDA'],
      [{ campo: 'peso', valor: '1' }, 'FORMULA_INVALIDA'], [{ campo: '__proto__' }, 'CAMPO_DESCONHECIDO'], [{ campo: 'toString' }, 'CAMPO_DESCONHECIDO'],
      [{ op: 'eval', args: [k('1')] }, 'OPERACAO_DESCONHECIDA'], [{ op: 'constructor', args: [k('1')] }, 'OPERACAO_DESCONHECIDA'],
      [op('somar', k('1')), 'FORMULA_INVALIDA'], [op('somar', c('nome'), k('1')), 'TIPO_INCOMPATIVEL'], [{ valor: 1.5 }, 'NUMERO_INVALIDO'],
      [c('itens'), 'TIPO_INCOMPATIVEL'], [{ agregar: 'soma', tabela: 'peso', valor: c('qtd') }, 'CAMPO_DESCONHECIDO'],
      [{ agregar: 'soma', tabela: 'itens', valor: c('peso') }, 'CAMPO_DESCONHECIDO'], [{ agregar: 'soma', tabela: 'itens', valor: c('tipo') }, 'TIPO_INCOMPATIVEL'],
      [{ agregar: 'soma', tabela: 'itens', valor: { agregar: 'contagem', tabela: 'itens' } }, 'FORMULA_INVALIDA'],
      [{ campo: 'peso', script: 'x' }, 'FORMULA_INVALIDA'], [k('1', 'arroba'), 'GRANDEZA_DESCONHECIDA'],
    ];
    for (const [f, codigo] of casos) assert.equal(codigos(f)[0], codigo, JSON.stringify(f));
    assert.equal(validarFormula(op('somar', k('1'), op('dividir', c('nada'), k('2'))), { campos: CAMPOS }).erros[0].caminho, 'args[1].args[0].campo');
  });
  test('limite de profundidade e de linhas', () => {
    let f = k('1');
    for (let i = 0; i < 12; i += 1) f = op('negativo', f);
    assert.deepEqual(codigos(f), ['LIMITE_EXCEDIDO']);
    assert.equal(calc({ agregar: 'contagem', tabela: 'itens' }, { itens: [{}, {}, {}] }, { limites: { linhas: 2 } }).erro.codigo, 'LIMITE_EXCEDIDO');
  });
});

describe('condições', () => {
  const vale = (arvore, valores, extra = {}) => avaliarCondicao(arvore, valores, { campos: CAMPOS, hoje: '2026-12-21', ...extra });
  const r = (campo, operador, valor) => (valor === undefined ? { campo, op: operador } : { campo, op: operador, valor });
  test('cada operador', () => {
    const d = { peso: '100.50', nome: 'Sal Mineral', entrada: '2026-12-20', situacao: 'ABERTO', ativo: false, visto: '2026-12-21T10:00:00Z' };
    for (const [arvore, esperado] of [
      [r('peso', 'igual', '100.5'), true], [r('peso', 'diferente', '100.5'), false], [r('peso', 'maior', '100.4999'), true], [r('peso', 'menor', '100.5'), false],
      [r('peso', 'maior_igual', '100.5'), true], [r('peso', 'menor_igual', '100'), false], [r('peso', 'entre', ['100', '101']), true], [r('peso', 'entre', ['101', '102']), false],
      [r('nome', 'contem', 'MINERAL'), true], [r('nome', 'nao_contem', 'ureia'), true], [r('nome', 'comeca_com', 'sal'), true],
      [r('situacao', 'em', ['ABERTO', 'QUITADO']), true], [r('situacao', 'nao_em', ['QUITADO']), true], [r('ativo', 'igual', false), true],
      [r('entrada', 'menor', { hoje: true }), true], [r('entrada', 'igual', { hoje: true, dias: -1 }), true], [r('visto', 'maior', '2026-12-21T09:00:00-01:00'), false],
      [r('peso', 'nao_vazio'), true], [r('peso', 'vazio'), false],
    ]) assert.equal(vale(arvore, d), esperado, JSON.stringify(arvore));
  });
  test('campo vazio: regra única', () => {
    for (const x of ['igual', 'maior', 'menor', 'maior_igual', 'menor_igual']) assert.equal(vale(r('peso', x, '0'), {}), false, x);
    assert.equal(vale(r('peso', 'diferente', '0'), {}), true);
    assert.equal(vale(r('nome', 'contem', 'a'), { nome: '  ' }), false);
    assert.equal(vale(r('nome', 'nao_contem', 'a'), { nome: null }), true);
    assert.equal(vale(r('situacao', 'nao_em', ['ABERTO']), {}), true);
    assert.equal(vale(r('nome', 'vazio'), { nome: '   ' }), true);
  });
  test('grupos com E, OU e NÃO, e a explicação da simulação', () => {
    const arvore = { e: [r('peso', 'maior', '10'), { ou: [r('nome', 'igual', 'x'), { nao: r('ativo', 'igual', true) }] }] };
    const explicacao = [];
    assert.equal(vale(arvore, { peso: '11', ativo: false }, { explicacao }), true);
    assert.deepEqual(explicacao.map((e) => [e.caminho, e.resultado]), [['e[0]', true], ['e[1].ou[0]', false], ['e[1].ou[1].nao', false]]);
    assert.equal(vale(arvore, { peso: '9', ativo: false }), false);
  });
  test('condição inválida nunca vira verdadeiro', () => {
    const erro = (arvore) => validarCondicao(arvore, { campos: CAMPOS }).erros[0]?.codigo;
    for (const [arvore, codigo] of [
      [null, 'CONDICAO_INVALIDA'], [{}, 'CONDICAO_INVALIDA'], [{ e: [] }, 'CONDICAO_INVALIDA'], [{ e: [r('peso', 'vazio')], ou: [] }, 'CONDICAO_INVALIDA'],
      [r('nada', 'vazio'), 'CAMPO_DESCONHECIDO'], [r('peso', '=='), 'OPERADOR_DESCONHECIDO'], [r('nome', 'maior', 'a'), 'OPERADOR_INCOMPATIVEL'],
      [r('peso', 'maior', 'dez'), 'VALOR_INVALIDO'], [r('peso', 'maior'), 'VALOR_INVALIDO'], [r('situacao', 'igual', 'PAGO'), 'OPCAO_DESCONHECIDA'],
      [r('entrada', 'igual', '31/12/2026'), 'VALOR_INVALIDO'], [r('peso', 'entre', ['1']), 'VALOR_INVALIDO'], [r('peso', 'menor', { hoje: true }), 'TIPO_INCOMPATIVEL'],
      [r('peso', 'menor', { campo: 'nome' }), 'TIPO_INCOMPATIVEL'], [{ expressao: c('peso'), op: 'maior', valor: '1' }, 'EXPRESSAO_NAO_ACEITA'],
    ]) {
      assert.equal(erro(arvore), codigo, JSON.stringify(arvore));
      assert.throws(() => vale(arvore, {}), ErroPlataforma);
    }
    // "Entre" trocado: quem monta é avisado; o que já está publicado abre como antes, só não acontece.
    const aoMontar = (arvore) => validarCondicao(arvore, { campos: CAMPOS, acusarTrocados: true }).erros.map((e) => e.mensagem);
    for (const [campo, valor] of [['peso', ['101', '100']], ['entrada', ['2026-12-31', '2026-01-01']], ['entrada', [{ hoje: true, dias: 7 }, { hoje: true }]]]) {
      assert.deepEqual(aoMontar(r(campo, 'entre', valor)), ['"entre" leva primeiro o menor e depois o maior']);
      assert.deepEqual([aoMontar(r(campo, 'entre', [...valor].reverse())), validarCondicao(r(campo, 'entre', valor), { campos: CAMPOS }).ok], [[], true]);
    }
    assert.deepEqual([aoMontar(r('peso', 'entre', ['5', '5'])), aoMontar(r('peso', 'entre', ['900', { campo: 'peso' }]))], [[], []]);
    let funda = r('peso', 'vazio');
    for (let i = 0; i < 7; i += 1) funda = { nao: funda };
    assert.equal(erro(funda), 'LIMITE_EXCEDIDO');
    assert.equal(erro({ ou: Array(51).fill(r('peso', 'vazio')) }), 'LIMITE_EXCEDIDO');
  });
  test('operadores por tipo', () => {
    assert.ok(!operadoresDoTipo('booleano').includes('maior'));
    assert.ok(operadoresDoTipo('data').includes('entre'));
    assert.deepEqual(operadoresDoTipo('tabela'), []);
  });
});

describe('períodos', () => {
  const H = '2026-03-31';
  test('cada tipo de período', () => {
    const p = (tipo, extra) => Object.values(resolverPeriodo({ tipo, ...extra }, H)).join('..');
    assert.equal(p('mes_atual'), '2026-03-01..2026-03-31');
    assert.equal(p('mes_anterior'), '2026-02-01..2026-02-28');
    assert.equal(p('ultimos_dias', { dias: 7 }), '2026-03-25..2026-03-31');
    assert.equal(p('proximos_dias', { dias: 2 }), '2026-03-31..2026-04-01');
    assert.equal(p('ano_anterior'), '2025-01-01..2025-12-31');
    for (const ruim of [{ tipo: 'x' }, { tipo: 'ultimos_dias' }, { tipo: 'ultimos_dias', dias: 0 }, { tipo: 'intervalo', de: '2026-02-30', ate: H }, { tipo: 'intervalo', de: H, ate: '2026-01-01' }]) {
      assert.throws(() => resolverPeriodo(ruim, H), ErroPlataforma);
    }
  });
  test('período de comparação', () => {
    const cmp = (de, ate, tipo) => Object.values(periodoDeComparacao({ de, ate }, tipo)).join('..');
    assert.equal(cmp('2026-03-01', '2026-03-31'), '2026-02-01..2026-02-28');
    assert.equal(cmp('2026-01-01', '2026-03-31'), '2025-10-01..2025-12-31');
    assert.equal(cmp('2026-03-01', '2026-03-30'), '2026-02-01..2026-02-28', 'dia 30 não existe em fevereiro');
    assert.equal(cmp('2026-03-10', '2026-03-16'), '2026-03-03..2026-03-09');
    assert.equal(cmp('2024-02-01', '2024-02-29', 'mesmo_periodo_ano_anterior'), '2023-02-01..2023-02-28');
    assert.equal(cmp('2026-03-10', '2026-03-16', 'mesmo_periodo_ano_anterior'), '2025-03-10..2025-03-16');
  });
  test('dias não escorregam na troca de horário de verão', () => {
    assert.equal(diasEntre('2026-03-28', '2026-03-30'), 2);
    assert.throws(() => lerValor('data', '2026-02-30'), ErroPlataforma);
  });
});

describe('dependências', () => {
  test('ordem de cálculo e ciclo', () => {
    assert.deepEqual(ordenarDependencias({ c: ['b'], b: ['a'], a: [] }).ordem, ['a', 'b', 'c']);
    assert.deepEqual(ordenarDependencias({ a: ['b'], b: ['c'], c: ['a'] }).ciclo, ['a', 'b', 'c', 'a']);
    assert.deepEqual(ordenarDependencias({ a: ['a'] }).ciclo, ['a', 'a']);
    assert.deepEqual(ordenarDependencias({ a: ['x'] }).desconhecidas, ['x']);
    const longa = Object.fromEntries(Array.from({ length: 20000 }, (_, i) => [`n${i}`, i ? [`n${i - 1}`] : []]));
    assert.equal(ordenarDependencias(longa).ordem.length, 20000);
  });
});

describe('pontos da revisão dos relatórios', () => {
  test('média de inteiros tem casas e serve para outra conta', () => {
    const campos = { n: { tipo: 'inteiro' }, linhas: { tipo: 'tabela', campos: { n: { tipo: 'inteiro' } } } };
    const media = { agregar: 'media', tabela: 'linhas', valor: { campo: 'n' } };
    assert.equal(validarFormula(media, { campos }).tipo, 'decimal');
    const r = avaliarFormula({ op: 'multiplicar', args: [media, { valor: '3' }] }, { linhas: [{ n: '1' }, { n: '2' }, { n: '2' }] }, { campos, casas: 2 });
    assert.deepEqual([r.ok, r.valor], [true, '5.00']);
  });
  test('objeto no lugar de texto é recusado, não derruba', () => {
    const ruim = { toString: 1 };
    const campos = { n: { tipo: 'inteiro' } };
    for (const f of [{ campo: ruim }, { op: ruim, args: [] }, { agregar: ruim, tabela: 'n' }, { agregar: 'soma', tabela: ruim }, { indicador: ruim }, { parametro: ruim }]) assert.equal(validarFormula(f, { campos }).ok, false);
    for (const c of [{ campo: ruim, op: 'igual', valor: '1' }, { campo: 'n', op: ruim, valor: '1' }]) assert.equal(validarCondicao(c, { campos }).ok, false);
  });
  test('ano pela metade não é data', () => {
    assert.throws(() => resolverPeriodo({ tipo: 'intervalo', de: '0050-01-01', ate: '0050-01-31' }, '2027-06-15'), { codigo: 'DATA_INVALIDA' });
  });
});
