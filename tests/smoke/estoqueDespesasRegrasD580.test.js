/** D-PROD-580 — regras do formulário de despesas da entrada (D-PROD-576 na tela). */
import { describe, it, expect } from 'vitest';
import { corpoDasDespesas, despesasDaEntrada, linhaVaziaDespesa, totalDasDespesas, validarDespesas } from '@/lib/estoqueDespesasRegras.js';
import { formularioVazioEntrada, validarFormularioEntrada } from '@/lib/estoqueEntradasRegras.js';

describe('D-PROD-580 — despesas da entrada', () => {
  it('valida valor, descrição da "Outra" e o tamanho do documento', () => {
    const linhas = [
      { ...linhaVaziaDespesa(), valor: '' },
      { ...linhaVaziaDespesa(), tipo: 'OUTRA', valor: '10' },
      { ...linhaVaziaDespesa(), valor: '0' },
      { ...linhaVaziaDespesa(), valor: '5', documento_numero: 'x'.repeat(65) },
    ];
    const erros = validarDespesas(linhas);
    expect(erros['despesas.0.valor']).toBe('Informe o valor.');
    expect(erros['despesas.1.descricao']).toBe('Descreva a despesa.');
    expect(erros['despesas.2.valor']).toBe('O valor deve ser maior que zero.');
    expect(erros['despesas.3.documento_numero']).toBeTruthy();
  });

  it('monta o corpo do servidor e soma o total', () => {
    const linhas = [
      { ...linhaVaziaDespesa(), valor: '350,50', fornecedor: { id: 'f9', rotulo: 'Transportes' }, documento_numero: ' CTe 12 ' },
      { ...linhaVaziaDespesa(), tipo: 'OUTRA', descricao: 'Pedágio', valor: '20', criterio: 'QUANTIDADE' },
    ];
    expect(validarDespesas(linhas)).toEqual({});
    const corpo = corpoDasDespesas(linhas);
    expect(corpo[0]).toMatchObject({ tipo: 'FRETE', descricao: null, criterio: 'VALOR', fornecedor_id: 'f9', documento_numero: 'CTe 12' });
    expect(Number(corpo[0].valor)).toBe(350.5);
    expect(corpo[1]).toMatchObject({ tipo: 'OUTRA', descricao: 'Pedágio', criterio: 'QUANTIDADE', fornecedor_id: null, documento_numero: null });
    expect(Number(totalDasDespesas(linhas))).toBe(370.5);
  });

  it('as despesas gravadas voltam para o formulário', () => {
    const linhas = despesasDaEntrada({ despesas: [{ tipo: 'SEGURO', descricao: null, valor: '12.5000', criterio: 'QUANTIDADE', fornecedor_id: 'f1', fornecedor_nome: 'Seguradora', documento_numero: 'AP-1' }] });
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ tipo: 'SEGURO', criterio: 'QUANTIDADE', fornecedor: { id: 'f1', rotulo: 'Seguradora' }, documento_numero: 'AP-1' });
    expect(Number(String(linhas[0].valor).replace(',', '.'))).toBe(12.5);
  });

  it('o saldo de implantação não aceita despesas', () => {
    const form = { ...formularioVazioEntrada(), motivo: { id: 'm-imp', natureza: 'SALDO_IMPLANTACAO' }, despesas: [{ ...linhaVaziaDespesa(), valor: '10' }] };
    expect(validarFormularioEntrada(/** @type {any} */ (form), '2026-12-14').erros.despesas).toBe('O saldo de implantação não tem despesas.');
  });
});
