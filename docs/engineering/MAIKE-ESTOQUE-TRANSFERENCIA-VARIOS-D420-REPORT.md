# MAIKE-ESTOQUE-MOVIMENTOS — transferência com vários produtos (D-PROD-420)

**Data:** 2026-12-02 · **Decisão:** D-PROD-420 · **Migration:** nenhuma

## Pedido

O proprietário quer lançar a transferência entre depósitos com vários produtos, como faz na entrada.

## O que mudou

- **Motor** (`estoqueFisicoMotor.js`): `aplicarTransferenciaEstoque` aceita `grupoId`, gravado em `lancamento_origem_id` nas duas pernas.
- **Comando** (`movimentacaoEstoqueComandoService.js`): `comandoTransferenciaVarios`, numa transação, com recibo idempotente, travando todos os produtos antes de ler os lotes.
- **Exclusão** (`transferenciaEstornoService.js`): `cancelarTransferenciaGrupo`, reaproveitando `cancelarNaTransacao` para cada par.
- **Rotas** (`movimentacaoEstoqueRoutes.js`): `POST /movimentacoes-estoque/comandos/transferencia-locais-varios` e `POST /movimentacoes-estoque/transferencias/:id/cancelar`.
- **Consulta** (`estoqueConsultaService.js`): o grupo vira um documento.
- **Tela:**
  - `TelaNovoMovimentoEstoque.jsx`: o formulário com várias linhas de produto.
  - `estoqueEntradasRegras.js`: as regras por linha.
  - `JanelaExcluirTransferenciaGrupo.jsx`: a exclusão da transferência inteira.
  - `MovimentosEstoque.jsx`: as ações ligadas ao grupo.

## Limites

- Editar continua sendo duas operações: excluir a antiga e lançar a nova. Se a nova falhar, a tela avisa e o reenvio não exclui de novo.
- As transferências antigas de um produto (sem grupo) seguem o caminho de antes.
- A exclusão do grupo pelo histórico do depósito, no mapa, ainda exclui um produto por vez.

## Testes

- Backend: `depositoCancelarTransferencia`, `estoqueConsulta` e `estoqueP1M2MotorParametros`, 47/47, com três testes novos.
- Telas: smoke de Estoque, do depósito e das portas, 140/140, com dois testes novos.
