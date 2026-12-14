# Estoque: documento repetido = número + fornecedor (D-PROD-579)

## Pedido

Item 4 do plano de estoque aprovado pelo dono: a trava de documento repetido olhava só o número; dois fornecedores com a mesma numeração de nota se bloqueavam.

## Antes

- Entrada com a NF 10 do fornecedor A recusava a NF 10 do fornecedor B (e a Central com produtos também).

## Depois

- Conflita só o mesmo número **do mesmo fornecedor**. Sem fornecedor de um dos lados, vale só o número (bloqueia, como antes).
- Vale nas duas portas: entrada manual e lançamento da Central com produtos (o parceiro do lançamento é o fornecedor).
- Sem migration e sem tela.

## Arquivos

| Arquivo | Mudança |
|---|---|
| `backend/src/modules/estoqueFisico/documentoDeEstoque.js` | consultas com o fornecedor |
| `backend/src/modules/estoqueEntradas/entradaEstoqueService.js` | criar e editar passam o fornecedor |
| `backend/src/modules/financeiro/operacaoFinanceiraService.js` | prévia, confirmar e retificar passam o parceiro |
| `backend/tests/estoqueDocumentoDedupe.test.mjs` | 4 casos novos |
