# Mover Lotes — novo visual do formulário (D-PROD-432)

## O que mudou
- Rota empilhada: "Saindo de" (cinza, com cadeado, automático) e "Entrando em" (branco, uma lista "setor · pasto"), com trilho de bolinhas e seta à esquerda.
- Depois a data (branca) e o "Mover todos?", com a chave padrão do app (`ToggleSwitch`).
- Categorias:
  - Ligado: todas com o total ("150 cab").
  - Desligado: caixas de marcar; a marcada mostra "50 de 🔒150".
  - Embaixo, o total "Movendo X de Y cab".
- O envio leva só as categorias marcadas (com "Mover todos?" ligado, todas com o total).

## Arquivos
- `src/components/lotes/FormularioMovimentacaoLote.jsx`
- `src/styles/lancamento-lote.css` (classes `mk-mv__*`)
- `tests/smoke/moverLotesVisualD432.test.jsx`, `tests/smoke/movimentacaoSemLancarSuplementacao.test.jsx`

## O que não mudou
- Servidor, fechamento de consumo, aproveitamento de sobra e a gravação da movimentação.

## Verificação
- `npm run verify:all`: tudo verde, menos `test:backend`, que pede banco local; o servidor não muda.
