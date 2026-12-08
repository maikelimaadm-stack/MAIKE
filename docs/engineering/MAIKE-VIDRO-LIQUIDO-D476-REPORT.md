# MAIKE-VIDRO-LIQUIDO — vidro líquido bem visível e toque dos botões como no iPhone (D-PROD-476)

> **Superado pela D-PROD-479 (2026-12-08):** o proprietário pediu o visual de antes do vidro líquido e o código desta missão foi desfeito por inteiro. Este relatório fica como histórico. Ver [`MAIKE-VOLTA-ANTES-DO-VIDRO-D479-REPORT.md`](./MAIKE-VOLTA-ANTES-DO-VIDRO-D479-REPORT.md).

**Data:** 2026-12-08 · **Decisão:** [D-PROD-476](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** não precisa

## Pedido

Depois da D-PROD-473 publicada, o proprietário quis o vidro de verdade, bem visível, e "isso dos botões também … quero
efeito nativo do iphone". No computador, mandou o print do submenu do topo no tema escuro: "alguns modelos vidros
ficaram muito … da para ver o fundo de algo lá trás".

## Causas

1. **Submenu do topo transparente demais no computador.** O cabeçalho e o menu do computador tinham o desfoque
   (`backdrop-filter`) na própria barra. Uma caixa com desfoque prende o desfoque de quem está dentro dela: o submenu,
   filho do menu, só enxergava a própria barra. A página atrás dele aparecia sem desfoque, através de 80% de cor, e o
   texto da tabela ficava legível por trás das opções.
2. **Vidro que não aparecia.** Branco a 62–80% sobre uma página clara parece sólido. Os botões que flutuam sobre o mapa
   eram sólidos: o vidro estava só nas barras.
3. **Toque diferente do iPhone.** O botão só encolhia um pouco. No iPhone, o botão escurece na hora em que o dedo
   encosta e clareia ao soltar, e os botões de vidro crescem como uma bolha.

## Correção

**Desfoque numa camada de trás.** Em toda barra de vidro (cabeçalho e menu do computador, cabeçalho do celular, barra
de baixo), o desfoque fica num `::before` atrás do conteúdo (`z-index: -1`, mesmo raio, sem clique), e a barra ganha
`isolation: isolate`. O submenu do topo passa a desfocar a página de verdade.

**Vidro líquido** (`ds-tokens.css`, `ds-vidro.css`, `ds-mapa.css`, `ds-navegacao.css`):

| Onde | Antes | Agora |
|---|---|---|
| Cabeçalho e menu do computador | 70% | 58% |
| Cabeçalho do celular | 62% | 46% (escuro 48%), borda de luz, sombra do vidro |
| Barra de baixo do celular | 72%, de ponta a ponta | cápsula solta das bordas, 52% (escuro 55%), borda de luz, aba ativa com a lente e verde |
| Folha de baixo e janelas | 86% | 78% (escuro 80%) |
| Menus e listas de opções | 80% | 80% (é onde se lê) |
| Botões redondos do mapa | sólidos | vidro 50% com desfoque de 12px e borda de luz; ligados continuam verdes |
| Resumo de baixo do mapa | sólido | vidro 58% |
| Opções do + dos cadastros | sólidas | vidro 78% |

O desfoque puxa a cor de trás (`saturate(190%)`). Tokens novos: `--ds-vidro-botao`, `--ds-vidro-aceso`,
`--ds-vidro-brilho`, `--ds-vidro-lente`, `--ds-s-vidro` e `--ds-blur-botao`, no claro e no escuro. Nos três casos
sem vidro (aparelho fraco, navegador sem desfoque, menos transparência), os novos também viram sólidos.

A cápsula da barra de baixo é desenhada pela camada de trás. A caixa da barra (altura e a folga da área segura
`--mk-tabbar-fundo`, D-PROD-466) não muda: o + flutuante (74px acima dela) e o resto continuam no lugar.

**Toque como no iPhone** (`ds-movimento.css`; `toque.js` só muda os comentários):

- todo botão escurece na hora (40%, em 40ms) e clareia devagar ao soltar (240ms), sem mudar de tamanho;
- o botão de vidro (redondos do mapa, Filtro e Visualização do mapa, "abrir" do resumo, os do cabeçalho do celular e
  as abas da barra de baixo) não escurece: cresce como uma bolha (112%; aba, 108%), clareia e volta com a mola;
- o botão grande (linha, cartão, largura da tela) escurece menos (70%) e encolhe para 98%;
- com "reduzir movimento", o botão apertado só escurece.

## Vibração e o Codemagic

O motor de vibração do iPhone já está no app (D-PROD-461) e vibra onde o próprio iPhone vibra: Salvar/Excluir e
interruptores. O iPhone não vibra ao tocar num botão comum, então isso não muda. As telas do app e do site são as
mesmas (R14): o vidro e o toque estão no desenho e chegam pela atualização automática, sem build novo no Codemagic.

## O que não muda

Tamanhos, cores de texto, campos, painéis do Mapa Geral e cartões (sólidos), o comportamento de `toque.js` e quem fica
fora do toque (campos, itens de menu e de lista, abas, interruptores, `data-sem-toque`).

## Medido (Chromium)

- **Computador, tema escuro, submenu do topo aberto sobre Produtos:** antes, "Filtro", "Tipo de Uso" e "Código
  Inte…" apareciam nítidos atrás das opções; agora aparecem desfocados.
- **Celular (393 × 852):** botão redondo do mapa em `rgba(255,255,255,.5)` com `blur(12px) saturate(1.9)`. Apertado:
  `scale` 1.12, animação `ds-inchar` e fundo `rgba(255,255,255,.86)`. Botão "Filtro" apertado: opacidade 0,4. Barra
  de baixo: caixa transparente, cápsula na camada de trás, mesma altura (66px).
- O mapa de satélite não carrega no ambiente de teste. As imagens de comparação mostradas ao proprietário usam um
  fundo listrado no lugar dele, só para ver o vidro.

## Limite da verificação

O desfoque de verdade no iPhone e no Android não roda aqui. **A confirmação final é nos aparelhos**, depois da
atualização automática: vidro do mapa e das barras mostrando o que está atrás, o toque escurecendo, os botões de vidro
crescendo e o submenu do topo no computador sem texto legível por trás.

## Verificação

- `tests/smoke/vidroLiquidoD476.test.js`: tokens nos dois temas e nos casos sem vidro; desfoque das barras na camada
  de trás; cápsula da barra de baixo sem mudar a caixa; lente; botões de vidro; toque que escurece, vidro que cresce,
  botão grande, reduzir movimento; nada pergunta pela plataforma.
- `tests/smoke/designSystemVidroD462.test.js` aceita os botões de vidro e a camada do topo;
  `tests/smoke/designSystemSelecaoNavegacaoD462.test.js` troca o traço verde da barra de baixo pela lente.
- `tests/smoke/guardaDesignSystemD462.test.js` (sem cor literal fora dos tokens, sem `inset`, sem gradiente nos
  botões).
- `npm run verify:all`.
