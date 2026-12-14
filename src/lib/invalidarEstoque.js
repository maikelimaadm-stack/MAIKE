/**
 * D-PROD-567 — depois de lançar, editar, excluir ou cancelar um movimento do Estoque, o que mostra saldo ou depósitos
 * fica velho além das telas do Estoque: a lista de Produtos (`estoque_atual`, chave `["produtos"]`) e as opções dos
 * seletores paginados de produto e depósito (`["lancamentos-financeiros-gestao", "opcoes", ...]`, que trazem os
 * depósitos com registro de cada produto). Esta função marca as três como velhas de uma vez.
 * @param {{ invalidateQueries: (filtro: { queryKey: unknown[] }) => Promise<unknown> }} queryClient
 */
export const invalidarEstoque = (queryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ["estoque"] }),
    queryClient.invalidateQueries({ queryKey: ["produtos"] }),
    queryClient.invalidateQueries({ queryKey: ["lancamentos-financeiros-gestao", "opcoes"] }),
  ]);
