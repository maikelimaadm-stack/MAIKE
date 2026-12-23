import { describe, expect, it } from 'vitest';
import { comOperacao, contaNova, lerConta, montarConta, operacoesPossiveis, partesPossiveis, tituloDaConta } from '@/domain/makRelatorios/conta';
import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';

const campo = (id, nome, tipo, mais = {}) => ({ id, nome, tipo, ...mais });
const existe = { indicadores: {}, fontes: { vendas: { nome: 'Vendas', natureza: 'fato', data: 'saiu', campos: [
  campo('saiu', 'Saída', 'data'), campo('chegou', 'Chegada', 'data'), campo('peso', 'Peso', 'decimal', { grandeza: 'massa', unidade: 'kg' }),
  campo('valor', 'Valor', 'decimal', { grandeza: 'dinheiro' }), campo('nota', 'Nota', 'texto'),
] } } };
const lista = { ...relatorioVazio('Vendas'), fonte: 'vendas', colunas: [{ id: 'nota', campo: 'nota' }] };
const montar = (doc, conta, id = null) => montarConta(doc, existe, id, conta, 'Conta');
const conta = (op, a, b) => ({ op, a, b, nome: '', casas: null });

describe('a conta própria do relatório', () => {
  it('na lista, só entram número e data, e as contas que dá para fazer', () => {
    const partes = partesPossiveis(lista, existe, null);
    expect(partes.map((p) => p.id).sort()).toEqual(['chegou', 'peso', 'saiu', 'valor']);
    expect(operacoesPossiveis(partes)).toContain('dias_entre');
    expect(contaNova(lista, existe)).toMatchObject({ op: 'dividir' });
    expect(operacoesPossiveis([{ tipo: 'texto' }])).toEqual([]);
  });
  it('dias entre duas datas serve, e trocar para outra conta troca os lados', () => {
    const dias = comOperacao(contaNova(lista, existe), 'dias_entre', partesPossiveis(lista, existe, null));
    expect([dias.a.campo, dias.b.campo].sort()).toEqual(['chegou', 'saiu']);
    expect(montar(lista, dias).problema).toBe('');
    expect(comOperacao(dias, 'dividir', partesPossiveis(lista, existe, null)).a.campo).toMatch(/peso|valor/);
  });
  it('quilo com dinheiro não se soma, e o motivo aparece', () => {
    expect(montar(lista, conta('somar', { campo: 'peso' }, { campo: 'valor' })).problema).not.toBe('');
    expect(montar(lista, conta('dividir', { campo: 'valor' }, { campo: 'peso' })).problema).toBe('');
  });
  it('o total no fim só entra no que se soma', () => {
    const total = (c) => montar(lista, c).alteracoes[0].coluna.total;
    expect(total(conta('multiplicar', { campo: 'valor' }, { valor: '2' }))).toBe('soma');
    expect(total(conta('dividir', { campo: 'valor' }, { campo: 'peso' }))).toBeUndefined();
  });
  it('mudar a conta tira o total que não serve mais; mudar só o nome deixa como a pessoa pôs', () => {
    const vezes = { id: 'c', nome: 'Dobro', formula: { op: 'multiplicar', args: [{ campo: 'valor' }, { valor: '2' }] }, total: 'soma' };
    const de = (coluna, c) => montar({ ...lista, colunas: [...lista.colunas, coluna] }, c, 'c').alteracoes[0].coluna;
    expect(de(vezes, conta('dividir', { campo: 'valor' }, { campo: 'peso' })).total).toBeUndefined();
    expect(de({ ...vezes, total: undefined }, conta('somar', { campo: 'valor' }, { campo: 'valor' })).total).toBe('soma');
    expect(de({ ...vezes, total: undefined }, { ...conta('multiplicar', { campo: 'valor' }, { valor: '2' }), nome: 'Outro nome' })).toMatchObject({ nome: 'Outro nome' });
    expect(de({ ...vezes, total: undefined }, { ...conta('multiplicar', { campo: 'valor' }, { valor: '2' }), nome: 'Outro nome' }).total).toBeUndefined();
  });
  it('no agrupado, uma coluna só usa as que vêm antes dela', () => {
    const doc = { ...lista, grupos: [{ campo: 'nota' }], colunas: [{ id: 'a', conta: 'soma', campo: 'valor' }, { id: 'c', nome: 'Dobro', formula: { op: 'multiplicar', args: [{ campo: 'a' }, { valor: '2' }] } }, { id: 'b', conta: 'soma', campo: 'peso' }] };
    expect(partesPossiveis(doc, existe, 'c').map((p) => p.id)).toEqual(['a']);
    expect(partesPossiveis(doc, existe, null).map((p) => p.id)).toEqual(['a', 'c', 'b']);
  });
  it('a conta maior, montada na conversa, não é mudada aqui', () => {
    expect(lerConta({ formula: { op: 'dividir', args: [{ op: 'somar', args: [{ campo: 'a' }, { campo: 'b' }] }, { campo: 'c' }] } })).toBeNull();
    expect(lerConta({ nome: 'X', formula: { op: 'dividir', args: [{ campo: 'a' }, { valor: '2' }] } })).toMatchObject({ op: 'dividir', b: { valor: '2' } });
  });
  it('o título cabe em sessenta letras', () => {
    const longo = [{ id: 'x', nome: 'n'.repeat(80) }];
    expect(tituloDaConta(conta('somar', { campo: 'x' }, { campo: 'x' }), longo, String).length).toBeLessThanOrEqual(60);
  });
});
