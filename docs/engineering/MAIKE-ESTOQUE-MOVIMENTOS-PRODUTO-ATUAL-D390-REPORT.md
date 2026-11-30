# MAIKE — Estoque: Movimentos mostram o produto pelo cadastro de hoje (D-PROD-390)

**Data:** 2026-11-30 · **Decisão:** [D-PROD-390](./DECISIONS.md) · **Branch:** `claude/movimentos-produto-atual` · **Migration:** nenhuma

## 1. Pedido

O proprietário mudou informações no cadastro de produtos e não viu a mudança em outra tela. Aceitou a sugestão de
atualizar em todas as telas, "inclusive alguma outra informação também".

## 2. Causa

O Saldo e o relatório impresso leem o cadastro do produto na hora. A lista de Movimentos mostrava a cópia do nome e do
código gravada no movimento no dia do lançamento.

## 3. O que mudou

| Onde | Mudança |
|---|---|
| `estoqueConsultaService.js` | a lista e o detalhe de Movimentos leem nome, código e categoria do cadastro atual (junção com `Produto`); a busca acha pelo nome novo e pelo gravado |
| `TabelaMovimentosEstoque.jsx` | colunas opcionais Categoria e Código |
| `JanelaMovimentoEstoque.jsx` | linhas Código e Categoria no detalhe |

Quantidade, unidade, valores, custos, saldos e data continuam os do lançamento. Nada é regravado.

## 4. Testes

- Backend (PostgreSQL local): `estoqueConsulta`, `estoqueConsultaExcluidos`, `estoqueEntradas`, `estoqueSaidas` e
  `estoqueAjustes`, 104/104, com o teste novo (mudar o cadastro muda lista, busca e detalhe; o gravado fica igual).
- Smoke de Estoque e gates: ver a PR.

## 5. Observação sobre o caso do proprietário

O produto DIESEL S10 continuava com a categoria COMBUSTÍVEIS no banco: a subcategoria DIESEL foi criada, mas o
cadastro do produto não foi salvo depois. Esta mudança não altera isso; falta trocar a categoria no produto.
