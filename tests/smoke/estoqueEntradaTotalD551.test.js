/**
 * D-PROD-551 / D-PROD-552 — Estoque → Entrada: ao digitar o TOTAL, o servidor recebe só o valor unitário (8 casas desde a
 * D-PROD-552, Decimal(18,8))
 * e grava quantidade × unitário. A tela agora diz o total que será gravado quando ele não bate com o digitado, a soma
 * da entrada usa o total gravado, e o unitário que arredonda para 0,0000 com total > 0 não vira "Valor zero".
 */
import { describe, it, expect } from 'vitest';
import {
  avisoDoTotalDaLinha,
  comValor,
  linhaVaziaEntrada,
  montarCorpoEntrada,
  totalGravadoDaLinha,
  validarFormularioEntrada,
} from '@/lib/estoqueEntradasRegras';

const HOJE = '2026-12-11';
const linhaCom = (extra = {}) => ({
  ...linhaVaziaEntrada(),
  produto: { id: 'p1', rotulo: 'Ureia', unidade_estoque: 'KG', peso_por_saco_kg: null },
  deposito: { id: 'd1', rotulo: 'Galpão' },
  unidade: 'KG',
  ...extra,
});
const form = (linha) => ({
  motivo: { id: 'm1', nome: 'Compra', natureza: 'ENTRADA' },
  data_entrada: HOJE,
  fornecedor: null,
  documento_numero: '',
  centro_custo: null,
  centro_resultado: null,
  observacao: '',
  itens: [linha],
});
const sem = (s) => s.replace(/\s/g, ' ');

describe('D-PROD-551 — total digitado × total gravado', () => {
  it('25.000 kg com total R$ 1.234,56: unitário de 8 casas grava o total digitado, sem aviso (D-PROD-552)', () => {
    const l = comValor(linhaCom({ quantidade: '25000' }), 'total', '1234,56');
    expect(l.custo).toBe('0,0493824');
    expect(l.total).toBe('1234,56');
    expect(totalGravadoDaLinha(l)).toBe('1234.5600');
    expect(avisoDoTotalDaLinha(l)).toBe('');
    const corpo = montarCorpoEntrada('emp-1', form(l), 'op-12345678');
    expect(corpo.itens[0].custo_unitario).toBe('0.0493824');
  });

  it('unitário digitado com 4 casas que não fecha o total: o aviso diz o total gravado', () => {
    const l = { ...comValor(linhaCom({ quantidade: '25000' }), 'custo', '0,0494'), total: '1234,56' };
    expect(totalGravadoDaLinha(l)).toBe('1235.0000');
    expect(sem(avisoDoTotalDaLinha(l))).toContain('Será gravado R$ 1.235,00');
    expect(avisoDoTotalDaLinha(l)).toContain('8 casas');
  });

  it('total que bate nos centavos: sem aviso', () => {
    const l = comValor(linhaCom({ quantidade: '10' }), 'total', '25');
    expect(l.custo).toBe('2,5');
    expect(totalGravadoDaLinha(l)).toBe('25.0000');
    expect(avisoDoTotalDaLinha(l)).toBe('');
    const l2 = comValor(linhaCom({ quantidade: '3' }), 'total', '10');
    expect(l2.custo).toBe('3,33333333');
    // 3 × 3,33333333 = 9,99999999: em 4 casas dá R$ 10,0000, o digitado.
    expect(totalGravadoDaLinha(l2)).toBe('10.0000');
    expect(avisoDoTotalDaLinha(l2)).toBe('');
  });

  it('digitar quantidade ou unitário mantém total = quantidade × unitário (sem aviso)', () => {
    const l = comValor(comValor(linhaCom(), 'quantidade', '100'), 'custo', '3,5');
    expect(l.total).toBe('350');
    expect(avisoDoTotalDaLinha(l)).toBe('');
  });

  it('"Sem custo" e linha incompleta não têm aviso', () => {
    expect(avisoDoTotalDaLinha(linhaCom({ custo_zero: true }))).toBe('');
    expect(totalGravadoDaLinha(linhaCom({ custo_zero: true }))).toBe('0.0000');
    expect(totalGravadoDaLinha(linhaCom({ quantidade: '10' }))).toBeNull();
    expect(avisoDoTotalDaLinha(linhaCom({ quantidade: '10', total: '5' }))).toBe('');
  });

  it('quantidade grande: unitário 0,00000000 com total > 0 não vira "Valor zero"', () => {
    const l = comValor(linhaCom({ quantidade: '9999999999' }), 'total', '1');
    expect(l.custo).toBe('0');
    const { erros, ok } = validarFormularioEntrada(form(l), HOJE);
    expect(ok).toBe(false);
    expect(erros['itens.0.custo']).toContain('menos de R$ 0,00000001 por unidade');
    expect(erros['itens.0.custo']).not.toContain('Valor zero');
  });

  it('unitário zero sem total continua "Valor zero só com Sem custo"', () => {
    const l = linhaCom({ quantidade: '10', custo: '0', total: '' });
    expect(validarFormularioEntrada(form(l), HOJE).erros['itens.0.custo']).toBe('Valor zero só com "Sem custo" marcado.');
    const l0 = linhaCom({ quantidade: '10', custo: '0', total: '0' });
    expect(validarFormularioEntrada(form(l0), HOJE).erros['itens.0.custo']).toBe('Valor zero só com "Sem custo" marcado.');
  });
});
