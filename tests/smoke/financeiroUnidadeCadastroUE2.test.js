/**
 * D-PROD-371 (UE-2) — o lançamento financeiro com produto em qualquer unidade de estoque do cadastro (SC, UN, LT...):
 *  UE2-1. o detalhe do servidor traz `produto_unidade_estoque`: o item volta com a unidade de estoque real e, se veio
 *         noutra unidade (KG, SACO, CX...), com ela como conversão no fator GRAVADO; KG, L e SACO como antes;
 *  UE2-2. a prévia da tela converte para a unidade de estoque (500 KG → 20 SC; 2 CX → 24 UN);
 *  UE2-3. na correção, o SACO de um produto em SC fica com o fator gravado e nunca vira o SACO legado em kg;
 *  UE2-4. os textos de erro do servidor para a unidade do item.
 */
import { describe, it, expect } from 'vitest';

import {
  calcularResumo,
  comPesoGravado,
  formularioDoDetalhe,
  formularioVazio,
  itemVazio,
  siglaDeEstoqueDoCadastro,
} from '@/components/financeiroGestao/lancamentoModelo';
import { unidadeDeEstoqueDoProduto } from '@/lib/unidadeLancamentoRegras';
import { mensagemErroGestao } from '@/lib/gestaoErros';

const ctx = { locale: 'pt-BR', casas: 2, hoje: '2026-12-11' };

const comItem = (produto, unidade, quantidade = '5', valor = '10,00') => {
  const f = {
    ...formularioVazio({ hoje: ctx.hoje }),
    conteudo: 'COM_PRODUTOS',
    parceiro: { id: 'pa1', rotulo: 'AGRO' },
    data_operacional: ctx.hoje,
    efeito_fisico_confirmado: true,
  };
  f.itens = [{ ...itemVazio('MERCADORIA'), produto, local: { id: 'l1', rotulo: 'GALPÃO' }, unidade, quantidade, valor_unitario: valor }];
  return f;
};

const detalhe = (itens) => ({ direcao: 'PAGAR', conteudo: 'COM_PRODUTOS', condicao: 'AVISTA', data_emissao: '2026-12-11', rateio_modo: 'VALOR', rateios: [], parcelas: [], itens });
const mercadoria = (extra) => ({ tipo_item: 'MERCADORIA', produto_nome: 'PRODUTO', local_estoque_id: 'l1', quantidade: '1.0000', valor_unitario: '1.000000', ...extra });

describe('UE2-1 — detalhe do servidor com a unidade de estoque do produto', () => {
  it('siglaDeEstoqueDoCadastro: só a sigla fora de KG, L e SACO', () => {
    expect(['SC', 'UN', 'LT', ' sc'].map(siglaDeEstoqueDoCadastro)).toEqual(['SC', 'UN', 'LT', 'SC']);
    expect(['KG', 'L', 'SACO', '', null, undefined].map(siglaDeEstoqueDoCadastro)).toEqual([null, null, null, null, null, null]);
  });

  it('item SC volta com a unidade de estoque SC; item KG de produto em SC volta com a conversão KG gravada', () => {
    const f = formularioDoDetalhe(detalhe([
      mercadoria({ produto_id: 'psc', unidade: 'SC', fator_kg: '1.0000', produto_unidade_estoque: 'SC' }),
      mercadoria({ produto_id: 'psc', unidade: 'KG', fator_kg: '0.0400', produto_unidade_estoque: 'SC' }),
      mercadoria({ produto_id: 'pun', unidade: 'UN', fator_kg: '1.0000', produto_unidade_estoque: 'UN' }),
    ]), ctx);
    expect(f.itens.map((i) => i.unidade)).toEqual(['SC', 'KG', 'UN']);
    expect(f.itens[0].produto).toEqual({ id: 'psc', rotulo: 'PRODUTO', unidade_principal_estoque: 'SC', unidades_conversao: [] });
    expect(f.itens[1].produto).toEqual({
      id: 'psc', rotulo: 'PRODUTO', unidade_principal_estoque: 'SC', unidades_conversao: [{ sigla: 'KG', operacao: 'MULTIPLICA', fator: '0.0400', ativa: true }],
    });
    expect(unidadeDeEstoqueDoProduto(f.itens[2].produto)).toBe('UN');
    // A validação aceita as duas linhas (SC é a de estoque; KG é a conversão gravada).
    const r = calcularResumo({ ...comItem(null, 'KG'), itens: f.itens.map((i) => ({ ...i, quantidade: '5', valor_unitario: '10,00' })) }, ctx);
    expect([r.erros['itens.0.unidade'], r.erros['itens.1.unidade'], r.erros['itens.2.unidade']]).toEqual([undefined, undefined, undefined]);
  });

  it('KG, L e SACO (e o servidor sem o campo) como antes', () => {
    const f = formularioDoDetalhe(detalhe([
      mercadoria({ produto_id: 'pk', unidade: 'KG', fator_kg: '1.0000', produto_unidade_estoque: 'KG' }),
      mercadoria({ produto_id: 'pl', unidade: 'L', fator_kg: '1.0000', produto_unidade_estoque: 'L' }),
      mercadoria({ produto_id: 'ps', unidade: 'SACO', fator_kg: '30.0000', produto_unidade_estoque: 'KG' }),
      mercadoria({ produto_id: 'px', unidade: 'SACO', fator_kg: '25.0000' }),
    ]), ctx);
    expect(f.itens[0].produto).toEqual({ id: 'pk', rotulo: 'PRODUTO' });
    expect(f.itens[1].produto).toEqual({ id: 'pl', rotulo: 'PRODUTO', unidade_principal_estoque: 'L' });
    expect(f.itens[2].produto).toEqual({ id: 'ps', rotulo: 'PRODUTO', unidade_principal_estoque: 'SACO', peso_por_saco_kg: '30.0000' });
    expect(f.itens[3].produto).toEqual({ id: 'px', rotulo: 'PRODUTO', unidade_principal_estoque: 'SACO', peso_por_saco_kg: '25.0000' });
  });

  it('UN como conversão de um produto em KG ("1 UN = 50 KG") volta com o fator gravado', () => {
    const f = formularioDoDetalhe(detalhe([mercadoria({ produto_id: 'pk', unidade: 'UN', fator_kg: '50.0000', produto_unidade_estoque: 'KG' })]), ctx);
    expect(f.itens[0].unidade).toBe('UN');
    expect(f.itens[0].produto).toEqual({ id: 'pk', rotulo: 'PRODUTO', unidades_conversao: [{ sigla: 'UN', operacao: 'MULTIPLICA', fator: '50.0000', ativa: true }] });
    expect(calcularResumo(comItem(f.itens[0].produto, 'UN', '2'), ctx).itens[0].kg).toBe('100.0000');
  });
});

describe('UE2-2 — prévia na unidade de estoque', () => {
  it('500 KG pela conversão "1 KG = 0,04 SC" dão 20 SC; 2 CX ×12 dão 24 UN; a própria sigla tem fator 1', () => {
    const SC = { id: 'psc', rotulo: 'SEMENTE', unidade_principal_estoque: 'SC', unidades_conversao: [{ sigla: 'KG', operacao: 'MULTIPLICA', fator: '0.04', ativa: true }] };
    const UN = { id: 'pun', rotulo: 'BRINCO', unidade_principal_estoque: 'UN', unidades_conversao: [{ sigla: 'CX', operacao: 'MULTIPLICA', fator: '12', ativa: true }] };
    const kg = (produto, unidade, q) => calcularResumo(comItem(produto, unidade, q), ctx).itens[0].kg;
    expect(kg(SC, 'KG', '500')).toBe('20.0000');
    expect(kg(SC, 'SC', '20')).toBe('20.0000');
    expect(kg(UN, 'CX', '2')).toBe('24.0000');
    expect(kg(UN, 'UN', '24')).toBe('24.0000');
    expect(calcularResumo(comItem(UN, 'KG'), ctx).erros['itens.0.unidade']).toBe('Use UN ou uma unidade do cadastro do produto');
  });
});

describe('UE2-3 — correção de um confirmado', () => {
  it('produto em SC: o SACO gravado (×2) fica como conversão; o produto continua em SC', () => {
    const d = detalhe([mercadoria({ produto_id: 'psc', unidade: 'SACO', fator_kg: '2.0000', produto_unidade_estoque: 'SC' })]);
    // O produto escolhido de novo no seletor traz o fator ATUAL da conversão SACO (×3).
    const atual = { id: 'psc', rotulo: 'SEMENTE', unidade_principal_estoque: 'SC', unidades_conversao: [{ sigla: 'SACO', operacao: 'MULTIPLICA', fator: '3', ativa: true }] };
    const f = comPesoGravado(comItem(atual, 'SACO', '5'), d);
    expect(f.itens[0].produto.unidade_principal_estoque).toBe('SC');
    expect(f.itens[0].produto.unidades_conversao).toEqual([{ sigla: 'SACO', operacao: 'MULTIPLICA', fator: '2.0000', ativa: true }]);
    expect(calcularResumo(f, ctx).itens[0].kg).toBe('10.0000');
  });

  it('produto SACO legado (estoque em kg): o peso gravado, como antes', () => {
    const d = detalhe([mercadoria({ produto_id: 'ps', unidade: 'SACO', fator_kg: '30.0000', produto_unidade_estoque: 'KG' })]);
    const atual = { id: 'ps', rotulo: 'RAÇÃO', unidade_principal_estoque: 'SACO', peso_por_saco_kg: '40', unidades_conversao: [] };
    const f = comPesoGravado(comItem(atual, 'SACO', '2'), d);
    expect(f.itens[0].produto).toMatchObject({ unidade_principal_estoque: 'SACO', peso_por_saco_kg: '30.0000' });
  });
});

describe('UE2-4 — textos de erro da unidade do item', () => {
  it('as recusas do motor de conversão têm frase própria', () => {
    const msg = (reason) => mensagemErroGestao({ code: 'OPERACAO_VALORES_INVALIDOS', details: { field: 'unidade', reason } }, 'falhou');
    expect(msg('unidade_nao_cadastrada')).toMatch(/não está no cadastro do produto/);
    expect(msg('unidade_sem_uso')).toMatch(/não vale para esta direção/);
    expect(msg('unidade_inativa')).toMatch(/desativada/);
    expect(msg('unidade_produto_invalida')).toMatch(/sem unidade de estoque/);
  });
});
