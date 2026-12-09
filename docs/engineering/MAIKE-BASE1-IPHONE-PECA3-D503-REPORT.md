# MAIKE-BASE1-IPHONE-PECA3 — filtros, barra de seleção e botões no jeito do iPhone (D-PROD-503)

**Data:** 2026-12-09 · **Decisão:** D-PROD-503

## Pedido

O proprietário pediu, sobre o motor Base1 no celular: botões de filtro, ações da tabela e a abertura dos filtros e das
condições iguais ao iPhone.

## O que foi encontrado (celular, 393×852)

| # | Onde | Antes |
|---|---|---|
| 1 | Tabela com linhas marcadas | Nenhuma ação à vista; Editar, Duplicar e Excluir dentro do "+" |
| 2 | Folha do filtro (pílula, "+ Filtro") | Texto de 12px, linhas soltas, caixa quadrada à esquerda, pesquisa com borda |
| 3 | Lista de condições | Quadro com linhas de 13px e o escolhido com fundo cinza |
| 4 | Pílulas da faixa | Brancas com borda e sombra, 12px; a ligada com texto branco no verde |
| 5 | Filtro ligado | Dois "Limpar": a pílula e o link embaixo |
| 7 | Campos de pesquisa (janelas, seletores, Módulos) | Brancos com borda e sombra; só a busca da lista era a do iPhone |
| 6 | Cabeçalho da coluna | "⋮" em pé, diferente do "⋯" do cabeçalho da tela |

## O que mudou

- `CadastroBarraSelecao.jsx` (novo) e `CadastroListaChrome.jsx`: a barra do modo de seleção. No registro em leitura o
  "+" continua com as ações, na mesma ordem de antes.
- `FiltrosRapidos.jsx`: o link "Limpar filtros" sai no celular.
- `Base1Grid.jsx`: "⋯" deitado no menu da coluna.
- `src/styles/base1-iphone-d503.css` (novo, importado depois de `base1-design-ajustes.css`): barra de seleção, folhas
  de filtro, lista de condições, pílulas, todos os campos de pesquisa e a caixa redonda da tabela no celular.

## Conferido

- Fotos no celular (393×852) da folha "Unidade" com e sem marca, da "+ Filtro", da lista de condições de "Estoque
  Atual", das pílulas com filtro ligado e da tabela com 1 e 2 linhas marcadas: texto de 16px nas linhas, 15px nas
  pílulas, linhas de 48px.
- `npm run verify:all`.

## Limite

- Só aparência e o lugar das ações; nada muda no que os botões fazem. Sem build, sem banco, sem servidor.

## Próximas

- Barra de baixo com 5 menus e a tela Início: imagens primeiro, a pedido do proprietário.
