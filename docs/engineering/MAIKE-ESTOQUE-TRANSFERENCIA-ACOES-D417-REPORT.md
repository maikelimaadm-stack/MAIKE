# MAIKE-ESTOQUE-MOVIMENTOS — Editar, Duplicar e Excluir na transferência (D-PROD-417)

**Data:** 2026-12-02 · **Decisão:** D-PROD-417 · **Migration:** nenhuma

## Pedido

O proprietário lançou um movimento no estoque e não conseguiu editar; pediu as mesmas ações dos outros movimentos.

## Causa

O movimento era uma transferência entre depósitos (nº 148 e 149 em produção, origem `deposito`, sem documento de estoque). A tela de Movimentos só oferecia Editar, Duplicar e Excluir para entrada, saída e ajuste.

## O que mudou

- `src/lib/estoqueConsultaRegras.js`: `documentoDaLinha` reconhece a transferência ativa (qualquer perna).
- `src/components/estoque/MovimentosEstoque.jsx`: ações no ⚡ e na barra, com a permissão de cada uma; o diálogo de exclusão é o do mapa.
- `src/components/estoque/TelaNovoMovimentoEstoque.jsx`: abre a transferência para editar (data dela) ou duplicar (hoje); editar exclui a antiga e lança a nova.
- `src/components/mapa/deposito/CancelarTransferenciaDeposito.jsx`: modo sem botão (`semGatilho`), que abre ao montar e avisa ao fechar.
- `src/lib/estoqueEntradasRegras.js`: `formularioDaTransferencia`.

## Limites

- Editar não é uma operação única no servidor: são dois comandos em sequência. Se o segundo falhar, o produto fica no depósito de origem até o usuário salvar de novo; a tela avisa.
- A quantidade abre na unidade de estoque, mesmo que tenha sido digitada em outra unidade.
- Produto com controle de lote: a edição relança sem os lotes escolhidos antes (o servidor escolhe pelo vencimento).

## Testes

- `tests/smoke/estoqueNovoMovimento.test.jsx`: cinco testes novos (D-PROD-417).
