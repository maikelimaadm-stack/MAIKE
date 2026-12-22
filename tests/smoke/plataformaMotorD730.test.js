// D-PROD-730 — o motor compartilhado roda no navegador com o mesmo resultado do servidor (backend/tests/plataformaMotor.test.mjs).
import { describe, expect, it } from 'vitest';

import { avaliarCondicao, avaliarFormula, decimal, unidadeCanonica, validarFormula } from '../../compartilhado/plataforma/index.js';

const soma = (...args) => ({ op: 'somar', args });

describe('motor da plataforma no navegador', () => {
  it('conta exata, com a medida do resultado', () => {
    const campos = { custo: { tipo: 'decimal', grandeza: 'dinheiro' }, area: { tipo: 'decimal', grandeza: 'area' } };
    const conta = { op: 'dividir', args: [{ campo: 'custo' }, { campo: 'area' }] };
    expect(decimal.escreverDecimal(decimal.somar(decimal.lerDecimal('0.1'), decimal.lerDecimal('0.2')))).toBe('0.3');
    expect(avaliarFormula(conta, { custo: '1000', area: '3' }, { campos, casas: 2 }).valor).toBe('333.33');
    expect(unidadeCanonica(validarFormula(conta, { campos }).grandeza)).toBe('moeda/ha');
    expect(avaliarFormula(conta, { custo: '1000', area: '0' }, { campos })).toMatchObject({ valor: null, motivo: 'DIVISAO_POR_ZERO' });
  });

  it('m³ com barril não soma; condição vale igual', () => {
    const campos = { a: { tipo: 'decimal', grandeza: 'volume', unidade: 'm³' }, b: { tipo: 'decimal', grandeza: 'volume', unidade: 'barril' } };
    expect(validarFormula(soma({ campo: 'a' }, { campo: 'b' }), { campos }).erros[0].codigo).toBe('UNIDADE_INCOMPATIVEL');
    expect(avaliarFormula(soma({ op: 'converter', args: [{ campo: 'a' }], para: 'L' }, { valor: '1' }), { a: '2' }, { campos }).valor).toBe('2001');
    expect(avaliarCondicao({ e: [{ campo: 'a', op: 'maior', valor: '60' }, { campo: 'b', op: 'vazio' }] }, { a: '61.5' }, { campos })).toBe(true);
  });
});
