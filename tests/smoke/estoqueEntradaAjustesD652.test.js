/** D-PROD-652 — prévia pura do desconto e do acréscimo da entrada do Estoque (a mesma conta do servidor). */
import { describe, it, expect } from 'vitest';
import { ratearDespesasPrevia } from '@/lib/estoqueDespesasRegras.js';
import {
  calcularAjustesEntrada, formularioDaEntrada, lerAjuste, montarCorpoEntrada, previaCustosEntrada,
} from '@/lib/estoqueEntradasRegras.js';

const PCT = (percentual) => ({ tipo: 'PERCENTUAL', percentual });
const VAL = (valor) => ({ tipo: 'VALOR', valor });

describe('D-PROD-652 — ajustes da entrada (prévia)', () => {
  it('100 × 20 com 10% de desconto na linha: líquido 1.800 e custo 18', () => {
    const p = previaCustosEntrada({ linhas: [{ valor_total: '2000', quantidade_estoque: '100', desconto: PCT('10') }] });
    expect(p.itens[0]).toMatchObject({ valor_desconto: '200.0000', liquido: '1800.0000', custo_total: '1800.0000', custo_kg: '18.00000000', ajustada: true });
    expect(p.erros).toEqual([]);
  });

  it('5% de acréscimo: custo 21', () => {
    const p = previaCustosEntrada({ linhas: [{ valor_total: '2000', quantidade_estoque: '100', acrescimo: PCT('5') }] });
    expect(p.itens[0].custo_kg).toBe('21.00000000');
  });

  it('desconto geral 300 e frete 600 por valor (pelo líquido): 11 e 22, com o resumo', () => {
    const p = previaCustosEntrada({
      linhas: [{ valor_total: '1000', quantidade_estoque: '100' }, { valor_total: '2000', quantidade_estoque: '100' }],
      desconto_geral: VAL('300'), despesas: [{ valor: '600', criterio: 'VALOR' }],
    });
    expect(p.itens.map((i) => [i.valor_desconto, i.liquido, i.custo_despesas, i.custo_kg])).toEqual([
      ['100.0000', '900.0000', '200.0000', '11.00000000'], ['200.0000', '1800.0000', '400.0000', '22.00000000'],
    ]);
    expect(p.resumo).toEqual({
      subtotal_bruto: '3000.0000', descontos_itens: '0.0000', acrescimos_itens: '0.0000', subtotal: '3000.0000', desconto_geral: '300.0000', acrescimo_geral: '0.0000',
      valor_liquido_produtos: '2700.0000', despesas: '600.0000', custo_total_aquisicao: '3300.0000',
    });
  });

  it('desconto geral de 10% sobre a soma dos subtotais', () => {
    const r = calcularAjustesEntrada([{ valor_total: '1000' }, { valor_total: '2000' }], { desconto_geral: PCT('10') });
    expect(r.valor_desconto_geral).toBe('300.0000');
    expect(r.linhas.map((l) => l.liquido)).toEqual(['900.0000', '1800.0000']);
  });

  it('rateio sem sobra nem falta (maiores restos; empate → a primeira)', () => {
    const r = calcularAjustesEntrada([1, 2, 3].map(() => ({ valor_total: '10' })), { acrescimo_geral: VAL('1') });
    expect(r.linhas.map((l) => l.acrescimo_geral)).toEqual(['0.3334', '0.3333', '0.3333']);
  });

  it('sem ajuste nem despesa: nada muda (custo_kg nulo = o custo digitado)', () => {
    const p = previaCustosEntrada({ linhas: [{ valor_total: '300', quantidade_estoque: '100' }] });
    expect(p.itens[0]).toMatchObject({ ajustada: false, liquido: '300.0000', custo_kg: null, custo_despesas: null });
  });

  it('o que o servidor recusa: ajuste na linha sem custo, geral sem linha com custo, líquido ≤ 0', () => {
    expect(calcularAjustesEntrada([{ valor_total: '0', custo_zero: true, desconto: VAL('1') }]).erros).toEqual([{ reason: 'ajuste_em_custo_zero', indice: 0 }]);
    expect(calcularAjustesEntrada([{ valor_total: '0', custo_zero: true }], { desconto_geral: VAL('1') }).erros).toEqual([{ reason: 'ajuste_geral_sem_linha' }]);
    expect(calcularAjustesEntrada([{ valor_total: '100', desconto: VAL('100') }]).erros).toEqual([{ reason: 'liquido_nao_positivo', indice: 0 }]);
    const r = calcularAjustesEntrada([{ valor_total: '0', custo_zero: true }, { valor_total: '100' }], { desconto_geral: VAL('10') });
    expect(r.linhas.map((l) => l.liquido)).toEqual(['0.0000', '90.0000']);
  });

  it('rateio das despesas por valor pesa o líquido; sem líquido, o valor_total (como antes)', () => {
    expect(ratearDespesasPrevia([{ valor_total: '2000', valor_liquido: '1800', quantidade_estoque: '100' }, { valor_total: '2000', quantidade_estoque: '100' }], [{ valor: '380', criterio: 'VALOR' }]))
      .toEqual(['180.0000', '200.0000']);
    expect(ratearDespesasPrevia([{ valor_total: '300', quantidade_estoque: '100' }, { valor_total: '700', quantidade_estoque: '100' }], [{ valor: '100', criterio: 'VALOR' }, { valor: '10', criterio: 'QUANTIDADE' }]))
      .toEqual(['35.0000', '75.0000']);
    expect(ratearDespesasPrevia([{ valor_total: '0', quantidade_estoque: '30' }, { valor_total: '0', quantidade_estoque: '10' }], [{ valor: '40', criterio: 'VALOR' }])).toEqual(['30.0000', '10.0000']);
  });

  it('lerAjuste: texto da tela → corpo; vazio ou zero = nenhum; percentual de 0 a 100', () => {
    expect(lerAjuste('PERCENTUAL', '10,5')).toEqual({ tipo: 'PERCENTUAL', percentual: '10.5' });
    expect(lerAjuste('VALOR', '1.234,56')).toEqual({ tipo: 'VALOR', valor: '1234.56' });
    expect(lerAjuste('VALOR', '')).toBeNull();
    expect(lerAjuste('VALOR', '0')).toBeNull();
    expect(lerAjuste('PERCENTUAL', '101')).toEqual({ erro: 'O percentual vai de 0 a 100.' });
    expect(lerAjuste('VALOR', '1,12345').erro).toBeTruthy();
  });

  it('a edição não perde os ajustes gravados; sem ajuste o corpo é o de sempre', () => {
    const detalhe = {
      motivo_id: 'm1', motivo: 'ENTRADA', data_entrada: '2027-01-02', desconto_geral: VAL('300.0000'),
      itens: [{ produto_id: 'p1', produto_nome: 'Sal', unidade_estoque: 'KG', local_estoque_id: 'l1', unidade: 'KG', quantidade: '100.0000', custo_unitario: '20.00000000', valor_total: '2000.0000', desconto: PCT('10.000000') }],
    };
    const form = formularioDaEntrada(detalhe);
    const corpo = montarCorpoEntrada('e1', form, 'op-1');
    expect(corpo.itens[0].desconto).toEqual(PCT('10.000000'));
    expect(corpo.desconto_geral).toEqual(VAL('300.0000'));
    const semAjuste = montarCorpoEntrada('e1', formularioDaEntrada({ ...detalhe, desconto_geral: null, itens: [{ ...detalhe.itens[0], desconto: null }] }), 'op-1');
    expect('desconto' in semAjuste.itens[0]).toBe(false);
    expect('desconto_geral' in semAjuste).toBe(false);
  });
});
