/**
 * D-PROD-550 — no lançamento financeiro com produtos:
 *  V1. na VENDA (A receber, o produto sai do estoque) a lista "Local de estoque" só traz os depósitos com registro de
 *      estoque do produto, mesmo com saldo zero; na COMPRA (A pagar) traz todos;
 *  V2. trocar o produto na venda tira o local que não tem registro do novo produto; na compra o local fica;
 *  V3. o produto guardado no item leva `locais_estoque_ids` (e `controla_lote` quando a opção traz);
 *  V4. produto com estoque em SC, UN ou LT: a unidade do item é a sigla real do cadastro, a validação aceita essa sigla
 *      e recusa KG sem conversão, e a frase do estoque usa a sigla (não "kg").
 */
import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const listarOpcoes = vi.hoisted(() => vi.fn());
vi.mock('@/apis/operacoes-financeiras', async (importOriginal) => ({ ...(await importOriginal()), listOpcoesOperacaoFinanceira: listarOpcoes }));

import { buscarLocaisDoItem } from '@/services/operacaoFinanceiraService';
import {
  alteracaoAoEscolherProduto,
  calcularResumo,
  formularioVazio,
  itemVazio,
  produtoDoItem,
  unidadeAoEscolherProduto,
} from '@/components/financeiroGestao/lancamentoModelo';
import { SecaoItens } from '@/components/financeiroGestao/SecoesLancamento';

afterEach(() => {
  cleanup();
  listarOpcoes.mockReset();
});

const GALPAO = { id: 'l1', nome: 'GALPÃO' };
const SEDE = { id: 'l2', nome: 'SEDE' };
const RETIRO = { id: 'l3', nome: 'RETIRO' };
const PAGINA = { itens: [GALPAO, SEDE, RETIRO], has_more: false, next_cursor: null };

const ctx = { locale: 'pt-BR', casas: 2, hoje: '2026-12-11' };

/** Formulário COM_PRODUTOS com um item de mercadoria. */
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

describe('V1 — lista de locais do item', () => {
  it('venda: só os depósitos com registro do produto (mesmo com saldo zero), na ordem da lista', async () => {
    listarOpcoes.mockResolvedValue(PAGINA);
    const ureia = { id: 'p1', locais_estoque_ids: ['l3', 'l1'] };
    const r = await buscarLocaisDoItem('emp-1', ureia, 'RECEBER', { q: '', cursor: null, limit: 25 });
    expect(r.itens).toEqual([GALPAO, RETIRO]);
    expect(listarOpcoes).toHaveBeenCalledWith('locais', expect.any(Object));
  });

  it('venda de produto sem registro em nenhum depósito: lista vazia', async () => {
    listarOpcoes.mockResolvedValue(PAGINA);
    const r = await buscarLocaisDoItem('emp-1', { id: 'p2', locais_estoque_ids: [] }, 'RECEBER', {});
    expect(r.itens).toEqual([]);
  });

  it('venda com produto sem a informação (lançamento gravado aberto para editar): a lista inteira', async () => {
    listarOpcoes.mockResolvedValue(PAGINA);
    const r = await buscarLocaisDoItem('emp-1', { id: 'p3', rotulo: 'UREIA' }, 'RECEBER', {});
    expect(r.itens).toEqual(PAGINA.itens);
  });

  it('compra: todos os depósitos, com ou sem registro', async () => {
    listarOpcoes.mockResolvedValue(PAGINA);
    const r = await buscarLocaisDoItem('emp-1', { id: 'p1', locais_estoque_ids: ['l3'] }, 'PAGAR', {});
    expect(r.itens).toEqual(PAGINA.itens);
  });
});

describe('V2 — trocar o produto do item', () => {
  const item = { ...itemVazio('MERCADORIA'), local: { id: 'l1', rotulo: 'GALPÃO' } };
  const semRegistroNoGalpao = { id: 'p9', nome: 'MILHO', unidade_principal_estoque: 'KG', locais_estoque_ids: ['l2'] };
  const comRegistroNoGalpao = { id: 'p8', nome: 'SAL', unidade_principal_estoque: 'KG', locais_estoque_ids: ['l1', 'l2'] };

  it('venda: o local sem registro do novo produto sai', () => {
    const patch = alteracaoAoEscolherProduto(item, semRegistroNoGalpao, 'RECEBER');
    expect(patch).toHaveProperty('local', null);
    expect(patch.produto).toMatchObject({ id: 'p9', rotulo: 'MILHO', locais_estoque_ids: ['l2'] });
  });

  it('venda: o local com registro do novo produto fica', () => {
    expect(alteracaoAoEscolherProduto(item, comRegistroNoGalpao, 'RECEBER')).not.toHaveProperty('local');
  });

  it('compra: o local fica mesmo sem registro (é ali que o registro nasce)', () => {
    expect(alteracaoAoEscolherProduto(item, semRegistroNoGalpao, 'PAGAR')).not.toHaveProperty('local');
  });

  it('venda: produto sem a informação não tira o local; limpar o produto também não', () => {
    expect(alteracaoAoEscolherProduto(item, { id: 'p7', nome: 'UREIA', unidade_principal_estoque: 'KG' }, 'RECEBER')).not.toHaveProperty('local');
    expect(alteracaoAoEscolherProduto(item, null, 'RECEBER')).toEqual({ produto: null, unidade: 'KG' });
  });
});

describe('V3 — o produto guardado no item', () => {
  it('leva os depósitos com registro (em texto) e o controla_lote quando a opção traz', () => {
    const p = produtoDoItem({ id: 5, nome: 'RAÇÃO', unidade_principal_estoque: 'SACO', peso_por_saco_kg: 30, unidades_conversao: [], locais_estoque_ids: [1, 'l2'], controla_lote: true });
    expect(p).toEqual({ id: '5', rotulo: 'RAÇÃO', unidade_principal_estoque: 'SACO', peso_por_saco_kg: '30', unidades_conversao: [], locais_estoque_ids: ['1', 'l2'], controla_lote: true });
  });

  it('sem a informação na opção, não inventa nenhuma (a lista cai para a inteira)', () => {
    const p = produtoDoItem({ id: 'p1', nome: 'SAL', unidade_principal_estoque: 'KG' });
    expect(p).not.toHaveProperty('locais_estoque_ids');
    expect(p).not.toHaveProperty('controla_lote');
  });
});

describe('V4 — unidade real do estoque (SC, UN, LT)', () => {
  const PRODUTO_SC = { id: 'psc', rotulo: 'SEMENTE', unidade_principal_estoque: 'SC', peso_por_saco_kg: null, unidades_conversao: [] };
  const PRODUTO_UN = { id: 'pun', rotulo: 'BRINCO', unidade_principal_estoque: 'UN', peso_por_saco_kg: null, unidades_conversao: [] };
  const PRODUTO_LT = { id: 'plt', rotulo: 'VACINA', unidade_principal_estoque: 'LT', peso_por_saco_kg: null, unidades_conversao: [] };
  const SC_COM_KG = { ...PRODUTO_SC, unidades_conversao: [{ sigla: 'KG', operacao: 'DIVIDE', fator: '25', ativa: true, uso_compra: true, uso_venda: true }] };
  const erroUnidade = (produto, unidade) => calcularResumo(comItem(produto, unidade), ctx).erros['itens.0.unidade'];

  it('escolher o produto põe a sigla do cadastro; KG, SACO e L como antes', () => {
    expect(unidadeAoEscolherProduto(PRODUTO_SC)).toBe('SC');
    expect(unidadeAoEscolherProduto(PRODUTO_UN)).toBe('UN');
    expect(unidadeAoEscolherProduto(PRODUTO_LT)).toBe('LT');
    expect(unidadeAoEscolherProduto({ unidade_principal_estoque: 'SACO' })).toBe('KG');
    expect(unidadeAoEscolherProduto({ unidade_principal_estoque: 'L' })).toBe('L');
    expect(unidadeAoEscolherProduto(null)).toBe('KG');
  });

  it('a validação aceita a sigla real e recusa KG ou L sem conversão', () => {
    expect(erroUnidade(PRODUTO_SC, 'SC')).toBeUndefined();
    expect(erroUnidade(PRODUTO_UN, 'UN')).toBeUndefined();
    expect(erroUnidade(PRODUTO_LT, 'LT')).toBeUndefined();
    expect(erroUnidade(PRODUTO_SC, 'KG')).toBe('Use SC ou uma unidade do cadastro do produto');
    expect(erroUnidade(PRODUTO_LT, 'L')).toBe('Use LT ou uma unidade do cadastro do produto');
    expect(erroUnidade(SC_COM_KG, 'KG')).toBeUndefined();
  });

  it('a quantidade na unidade de estoque: fator 1 na sigla real; pela conversão em KG', () => {
    expect(calcularResumo(comItem(PRODUTO_SC, 'SC', '5'), ctx).itens[0].kg).toBe('5.0000');
    expect(calcularResumo(comItem(SC_COM_KG, 'KG', '50'), ctx).itens[0].kg).toBe('2.0000');
  });

  const renderizarItens = (form) => {
    const resumo = calcularResumo(form, ctx);
    const secaoCtx = { empresaId: 'emp-1', locale: 'pt-BR', moeda: 'BRL', casas: 2, readOnly: false, erroDe: (k) => resumo.erros[k] };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      React.createElement(
        QueryClientProvider,
        { client: qc },
        React.createElement('div', { className: 'b1 mg-b1-form-grid' }, React.createElement(SecaoItens, { form, resumo, ctx: secaoCtx, setForm: () => {} })),
      ),
    );
  };

  /** Abre o seletor de unidade do item 1 e lê as opções; fecha de novo. */
  const opcoes = () => {
    const botao = screen.getByRole('combobox', { name: 'Unidade do item 1' });
    fireEvent.click(botao);
    const lista = screen.getAllByRole('option').map((o) => o.textContent.trim());
    fireEvent.click(botao);
    return lista;
  };

  it('a lista de unidades começa pela sigla real (sem KG) e a frase do estoque usa a sigla', () => {
    const { unmount } = renderizarItens(comItem(PRODUTO_SC, 'SC', '5'));
    expect(opcoes()).toEqual(['SC']);
    expect(screen.getByTestId('item-0-kg').textContent).toBe('Entra no estoque: 5 SC');
    unmount();
    renderizarItens(comItem(SC_COM_KG, 'SC', '5'));
    expect(opcoes()).toEqual(['SC', 'KG']);
  });
});
