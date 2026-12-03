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

## Ajuste de fidelidade (2026-12-03)
O proprietário: "modelo que você gerou não está fiel ao da imagem".
- "Entrando em" e a data saíam cinza: a regra padrão do campo (`.cadastro-b1 .mg-field … !important`) vencia. Agora ficam brancos, com borda fina.
- Trilho: a origem é um anel cinza, a seta é ↓ e o destino uma bolinha verde.
- "Saindo de" tem o cadeado antes do rótulo e o nome do pasto em negrito.
- Categorias:
  - ganharam o título "Categorias" e nomes em negrito;
  - a caixa de marcar é verde e arredondada;
  - a categoria desmarcada fica clara, com "N cab" embaixo;
  - as caixas de quantidade são maiores, e o total travado leva o ícone de cadeado.
- O resumo é "Movendo" à esquerda e "X de Y cab" em negrito à direita.
- Conferido numa prévia real do formulário (navegador, 390 px) lado a lado com a imagem aprovada.

## Modelo de cards (2026-12-03)
- Os blocos viraram cards brancos ("Trajeto", data com "Mover todos?", "Categorias"), com os campos cinza padrão dentro.
- Ícones vetoriais (lucide).
- "Entrando em" abre uma folha com pesquisa, o setor (um só) e os pastos do setor, só com o nome.
- A Pesagem e os outros lançamentos ficam para depois, num PR separado.
- Correção: na folha "Entrando em", a pesquisa e os setores encolhiam e se sobrepunham à lista. Agora ficam fixos no topo e só a lista de pastos rola.
- Modelo G aprovado para a folha "Entrando em": pesquisa + setor num card, setor escolhido em verde (#40de63), pastos num card só com bolinha de seleção.

## Ajuste: setores compactos

Os botões de setor ficaram menores (32 px) e numa linha só, que rola para o lado sem barra de rolagem visível.

## Ajuste: sem código de área e lista que rola sem fechar

- Os pastos aparecem só pelo nome, sem o código do cadastro: no "Saindo de", no "Entrando em" e na lista.
- A lista de pastos é marcada `data-no-sheet-drag`. Rolar a lista para cima não recolhe mais a folha; para fechar, arraste pelo topo da folha.

- A letra da lista de pastos ficou do mesmo tamanho da dos filtros de setor (13 px).
