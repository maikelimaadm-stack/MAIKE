# MAIKE-ESTOQUE-SALDO — cartão no desenho do "Cartão 1", sem ações (D-PROD-391)

**Data:** 2026-11-30 · **Decisão:** D-PROD-391 · **Migration:** nenhuma

## Pedido

O proprietário pediu os cartões do Saldo no estilo do "Cartão 1" dos modelos, com o visual do sistema, e sem as ações nos cartões.

## O que mudou

- `src/components/estoque/TabelaSaldoEstoque.jsx`: `corpoDoCartaoSaldo` desenha o cartão em três linhas (produto e quantidade em verde; depósito e valor; custo médio). No modo cartões, o ⚡ das ações não é passado à grade.
- A tabela, os filtros, a impressão e o servidor não mudaram.

## Fora do escopo

- Títulos de categoria com subtotal e o total no topo do "Cartão 1". A lista do Saldo é paginada por produto e depósito e não traz a categoria.
- "Ver lotes e validade" continua só na tabela.

## Testes

- `tests/smoke/estoqueRelatorio.test.jsx`: o cartão novo (três linhas; travessão sem dado).
- Conferência visual no celular (390 px) com servidor falso.
