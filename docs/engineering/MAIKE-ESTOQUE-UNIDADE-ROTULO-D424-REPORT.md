# MAIKE-ESTOQUE — a unidade do cadastro nos rótulos (D-PROD-424)

**Data:** 2026-12-02 · **Decisão:** D-PROD-424 · **Migration:** nenhuma

## Pedido

O proprietário viu "Quantidade (kg)" na transferência do TRICLOPIR 480 EC CCAB, cadastrado em LT.

## Causa

A tela só reconhecia "L" como litro; qualquer outra sigla de estoque (LT, UN, SC) virava "kg" no rótulo. A quantidade enviada e o saldo estavam certos.

## O que mudou

- `src/lib/estoqueEntradasRegras.js`: `nomeDaUnidadeDeEstoque` e `custoPorUnidadeDeEstoque`.
- `TelaNovoMovimentoEstoque.jsx` (linha da transferência), `JanelaEntradaEstoque.jsx` e `JanelaSaidaEstoque.jsx` (custo "por …"), `CamposAjusteEstoque.jsx` (unidade do saldo).

## Testes

- `tests/smoke/estoqueControleLote.test.jsx`: os rótulos de L, KG, SACO, LT, UN e SC.
- Smoke de Estoque: 97/97.
