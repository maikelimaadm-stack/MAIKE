# Relatório: editor no mapa com o clique no computador e o toque nos pontos do desenho novo (D-PROD-402)

**Data:** 2026-12-01 · **Branch:** `claude/bold-hypatia-xvovry` · **Decisão:** [D-PROD-402](./DECISIONS.md)

## Pedido

O proprietário pediu:

- no **computador**, o jeito de antes: clicar no mapa para incluir cada ponto e arrastar os pontos com o mouse;
- no **celular e no app**: "não consigo fazer edições de pontos clicando nos pontos".

Antes, o editor do Mapa Geral (D-PROD-385) só funcionava pela mira fixa no meio da tela. Os pontos só recebiam o toque no "Editar forma" de um item que já existe.

## O que mudou

| Onde | Mudança |
|---|---|
| `src/lib/mapaNativo/editorNoMapa.js` | `temMouse` (mídia `(hover: hover) and (pointer: fine)`, protegido sem `matchMedia`), `alvoNaTela` (o ponto ou o pontinho do meio debaixo do ponteiro), `CLIQUE_MAXIMO_PX` (5 px: clique × arrastar) |
| `src/components/mapa/editorNoMapaLibre.jsx` | O adaptador do MapLibre ganha `elemento()` e a câmera ganha `desprojetar(x, y)`. No `DesenhoNaTela`, o dedo arrasta o ponto direto (`arrasto` "comeca" / "move" / "solta"); só tocar continua selecionando. Com `desenho.mouse`, os pontos não pegam o mouse: o editor cuida dele |
| `src/lib/mapaNativo/mapaGoogleWeb.js` | O mapa do Google do site ganha `elemento()` e a câmera ganha `desprojetar(x, y)` |
| `src/components/mapa/EditorNoMapa.jsx` | No computador: o clique inclui o ponto (com o ímã), o ponto novo é marcado pelo clique, o arrasto do ponto vale um passo no Desfazer, e a linha tracejada e a metragem seguem o cursor. Sem mira e com as dicas do computador. No toque: a seleção (`selecionado`) e o Desfazer (histórico) passam a valer também no desenho novo |
| `src/styles/editor-no-mapa.css` | `touch-action: none` nos pontos e a cruz do cursor no mapa durante o desenho no computador |

### Desenho escolhido para o mouse

O editor ouve o mouse **no elemento do mapa, na fase de captura** (antes do mapa), e converte px em lugar pela câmera (`desprojetar`). Assim é **um caminho só** para o MapLibre e o Google do site. O clique de cada mapa não serviria: ele não chega quando cai num marcador, e cada mapa o manda num formato. Quando o aperto começa num ponto do desenho, o editor segura o `pointerdown` e o `mousedown`, e o mapa não anda. Quando o gesto era um clique, o editor também segura o `click` que o navegador manda depois: um pasto, ponto ou linha clicado enquanto se desenha não abre as ações. O mapa do app não tem `elemento`, então lá fica sempre o jeito do toque.

## O toque no app no "Editar forma" (conferido)

Caminho conferido: `marcadoresDoDesenho` → marcadores nativos (`criarMarcadoresNativos`; a camada nativa segue desligada, D-PROD-378) → `setOnMarkerClickListener` → `marcadorDoToque` → `onClick` → `onTocarDesenho` → `toqueNoDesenhoRef`.

- O id do marcador que o Android devolve no toque é o mesmo que `addMarkers` devolveu.
- O marcador que só muda de clique é atualizado no lugar. O escondido termina com `isVisible = false` e não pega toque.
- A imagem tocável tem 46 px. As medidas ficam embaixo (ordem 100 contra 3990/4000).
- O plugin só passa o toque ao mapa quando `elementFromPoint` cai no mapa. As camadas do editor por cima do mapa (dica, medida, mira, linha tracejada) têm `pointer-events: none`. Só o cabeçalho, a coluna da direita e a barra de baixo pegam o toque.

Nenhum defeito achado nesse caminho. A queixa batia com o desenho **novo**, em que os pontos não recebiam toque nenhum, e isso foi corrigido. No app, arrastar o ponto com o dedo precisaria de suporte nativo e ficou de fora: lá é selecionar e levar à mira.

## Verificação

- `tests/smoke/editorCliqueNoMapaD402.test.jsx`, 14 testes:
  - C1: o clique inclui o ponto no MapLibre; arrastar o mapa não inclui; ímã; sem mira; a linha segue o cursor.
  - C2: arrastar o ponto com o mouse (o mapa não recebe o aperto; um passo no Desfazer); o pontinho do meio; o clique no primeiro ponto fecha; o "Editar forma".
  - C3: o ponto novo pelo clique.
  - C4: o mapa do Google do site, com `elemento` e `desprojetar`; o clique num marcador não abre o item.
  - C5: celular. A mira continua, o toque no ponto do desenho novo seleciona, o pontinho do meio inclui e o dedo arrasta no `DesenhoNaTela`.
  - C6: `temMouse` e `alvoNaTela`.
- `tests/smoke/editorNoMapaD385.test.jsx`: o desenho novo passou a mandar `selecionado` e `tocavel` (mudança de propósito).
- `test:smoke` completo, `lint`, `gate:types` (sem regressão) e os gates da missão: ver o resumo da PR.

## O que conferir no aparelho

- **Computador** (com e sem o mapa do Google):
  - clicar inclui pontos;
  - arrastar o mapa não inclui;
  - arrastar um ponto move só o ponto;
  - o pontinho do meio inclui;
  - clicar no primeiro ponto fecha o pasto;
  - o Desfazer volta um arrasto inteiro;
  - o ponto novo é marcado pelo clique.
- **Celular no site**: a mira, o toque num ponto do desenho novo (seleciona e vai para a mira) e, sem o Google, o arrasto do ponto com o dedo.
- **App**: tocar num ponto no "Editar forma" e no desenho novo de um pasto, uma linha e uma medida.
