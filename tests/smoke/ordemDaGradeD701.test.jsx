/**
 * D-PROD-701 — a grade do Motor Base1 ordena com um comparador criado uma vez, e não refaz a conta à toa:
 *   1. a ordem é exatamente a de antes (`localeCompare` em pt-BR), com acento, número no nome, maiúscula e vazio;
 *   2. sem busca, `matchesSearch` é a mesma função entre desenhos; com sugestão escolhida ou busca, continua filtrando.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CadastroBase1Grade from '@/components/cadastro/base1/CadastroBase1Grade';
import { compararOpcao, compararTexto } from '@/components/cadastro/base1/compararTextoBase1';
import { useCadastroBase1Controller } from '@/hooks/useCadastroBase1Controller';
import { useCadastroBase1HierarchicalController } from '@/hooks/useCadastroBase1HierarchicalController';

afterEach(() => cleanup());

/** Textos difíceis e, em volta deles, muitos nomes parecidos, numa ordem embaralhada que se repete. */
const TEXTOS = (() => {
  const base = ['', ' ', 'água', 'agua', 'Água', 'ÁGUA', 'açude', 'acude', 'Boi 2', 'boi 10', 'BOI 1', 'boi 010', 'ção', 'cao', 'cão', 'Ç', 'c', 'pasto-2', 'pasto 2', 'pasto_10', '10', '9', '1.000,5', '-3', 'ñ', 'n', 'zebu', 'Órion', 'orion', '#1', '(sem nome)', 'Lote A/12', 'Lote A/2'];
  for (let i = 0; i < 300; i += 1) base.push(`${['Pasto', 'piquete', 'Área', 'área', 'ÉGUA'][i % 5]} ${(i * 37) % 101}${i % 7 === 0 ? ' b' : ''}`);
  let semente = 7;
  return base
    .map((t) => {
      semente = (semente * 16807) % 2147483647;
      return { t, n: semente };
    })
    .sort((a, b) => a.n - b.n)
    .map((x) => x.t);
})();

describe('D-PROD-701 — ordem da grade', () => {
  it('OG-01 o comparador dá a mesma ordem de antes, texto a texto', () => {
    const antes = [...TEXTOS].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    expect([...TEXTOS].sort(compararTexto)).toEqual(antes);
    expect([...TEXTOS].sort(compararOpcao)).toEqual([...TEXTOS].sort((a, b) => a.localeCompare(b, 'pt-BR')));
  });

  it.each([['asc', 1], ['desc', -1]])('OG-02 a grade mostra as linhas na ordem de antes (%s)', async (direcao, sinal) => {
    const linhas = TEXTOS.map((nome, i) => ({ id: String(i), nome: i % 50 === 0 ? null : nome }));
    const texto = (/** @type {any} */ l) => String(l.nome ?? '').toLowerCase();
    const esperado = [...linhas].sort((a, b) => sinal * texto(a).localeCompare(texto(b), 'pt-BR', { numeric: true }));
    const aoMostrar = vi.fn();
    render(
      <CadastroBase1Grade
        rows={linhas}
        columns={[{ id: 'nome', label: 'Nome', sortable: true }]}
        storageKey={`teste_ordem_${direcao}`}
        droppableId="teste-ordem"
        getFieldValue={(r, c) => r[c]}
        renderCell={(r, c) => r[c]}
        defaultSortKey="nome"
        defaultSortDir={direcao}
        emptyText="Vazio"
        referenceHeaders
        onDisplayChange={aoMostrar}
      />,
    );
    await waitFor(() => expect(aoMostrar).toHaveBeenCalled());
    expect(aoMostrar.mock.calls.at(-1)[0].rows.map((r) => r.id)).toEqual(esperado.map((r) => r.id));
  });
});

describe('D-PROD-701 — `matchesSearch` só muda quando a busca muda', () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
  /** Como nas telas: o objeto e as funções nascem de novo a cada desenho. */
  const config = () => ({
    storageKey: 'teste_busca',
    columnIds: ['nome'],
    queryKey: ['teste-busca'],
    fetchPage: async () => ({ items: [], next_cursor: null, has_more: false, total: 0, limit: 100 }),
    fetchAll: async () => [],
    listAll: async () => [],
    exportColumns: [],
    getExportFieldValue: () => '',
    getRecordTitle: () => '',
    getRecordCode: () => undefined,
    getSearchHaystack: (r) => r.nome || '',
    mapSearchSuggestion: (r) => ({ id: r.id, label: r.nome }),
    matchRowId: (r, id) => String(r.id) === String(id),
    getRowId: (r) => r.id,
    filterRecordNavRows: (linhas) => linhas,
    prepareExportRows: (linhas) => linhas,
    findRowById: (linhas, id) => linhas.find((r) => r.id === id),
    onSubmitRecord: () => {},
    onRequestDeleteMutation: () => {},
  });
  const A = { id: '1', nome: 'Alfa' };
  const B = { id: '2', nome: 'Beta' };

  it('MS-01 cadastro paginado', () => {
    const { result, rerender } = renderHook(() => useCadastroBase1Controller(/** @type {any} */ (config())), { wrapper });
    const antes = result.current.matchesSearch;
    rerender();
    expect(result.current.matchesSearch).toBe(antes);
    expect([A, B].filter((l) => antes(l))).toEqual([A, B]);
    act(() => result.current.handleSearchSuggestionPick({ id: '2', label: 'Beta' }));
    expect([A, B].filter((l) => result.current.matchesSearch(l))).toEqual([B]);
  });

  it('MS-02 cadastro em árvore: a busca e a sugestão continuam filtrando', () => {
    const { result, rerender } = renderHook(() => useCadastroBase1HierarchicalController(/** @type {any} */ (config())), { wrapper });
    const antes = result.current.matchesSearch;
    rerender();
    expect(result.current.matchesSearch).toBe(antes);
    expect([A, B].filter((l) => antes(l))).toEqual([A, B]);
    act(() => result.current.handleSearchApply('alf'));
    expect([A, B].filter((l) => result.current.matchesSearch(l))).toEqual([A]);
    act(() => result.current.handleSearchSuggestionPick({ id: '2', label: 'Beta' }));
    expect([A, B].filter((l) => result.current.matchesSearch(l))).toEqual([B]);
  });
});
