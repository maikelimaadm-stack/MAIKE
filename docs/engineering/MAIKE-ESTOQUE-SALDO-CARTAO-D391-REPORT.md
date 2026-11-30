# MAIKE-ESTOQUE-SALDO — cartões no desenho do "Cartão 1", por categoria e sem ações (D-PROD-391)

**Data:** 2026-11-30 · **Decisão:** D-PROD-391 · **Migration:** nenhuma

## Pedido

O proprietário pediu os cartões do Saldo no estilo do "Cartão 1" dos modelos, com o visual do sistema, sem as ações nos cartões, e perguntou pelas divisões de categoria e subcategoria.

## O que mudou

- **Cartão** (`src/components/estoque/TabelaSaldoEstoque.jsx`): três linhas — produto e quantidade em verde; subcategoria · depósito e valor; custo médio. Sem o ⚡.
- **Divisão por categoria:** blocos da categoria principal, com título e subtotal; "Sem categoria" por último; no topo, o valor em estoque e o número de itens.
- **Lista incompleta:** com mais páginas por carregar, os títulos ficam sem valores e o total não aparece.
- **Servidor** (`estoqueConsultaService.js`): o Saldo traz `categoria` e `subcategoria` por linha; a regra do pai foi extraída (`paisDasCategorias`, `principalESub`) e é a mesma do relatório impresso.
- **Base1:** `Base1Cards` aceita `separador`; a grade o expõe como `cardsSeparador`. Sem o opt-in, nada muda nas outras telas.

## Fora do escopo

- Um cartão por produto somando os depósitos: continua um cartão por produto e depósito.
- "Ver lotes e validade" continua só na tabela.

## Testes

- `tests/smoke/estoqueRelatorio.test.jsx`: cartão, ordem por categoria, títulos, subtotal, total e lista incompleta.
- `backend/tests/estoqueRelatorioAtual.test.mjs`: categoria e subcategoria no Saldo.
- Conferência visual no celular (390 px) com servidor falso.
