# MAIKE-ESTOQUE-SALDO — cartão não abre com dois toques (D-PROD-397)

**Data:** 2026-11-30 · **Decisão:** D-PROD-397 · **Migration:** nenhuma

## Pedido

O proprietário pediu para remover a opção de dar dois cliques no cartão e ver os detalhes.

## O que mudou

- `src/components/estoque/TabelaSaldoEstoque.jsx`: no modo cartões, a grade não recebe o `onOpen`; dois toques e Enter deixam de abrir os Movimentos.
- A tabela não mudou: dois cliques na linha e o ⚡ continuam.

## Testes

- `tests/smoke/estoqueRelatorio.test.jsx`: cartão não abre com dois cliques nem Enter; a tabela abre.
