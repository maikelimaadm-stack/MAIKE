# MAIKE-IPHONE-TOPO-EDITORES — a barra de cima do sistema segue o cabeçalho de cima (D-PROD-484)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-484](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** não precisa

## Pedido

O proprietário testou a compilação 1.0 (15), com o topo do sistema (D-PROD-482). Os botões do topo ficaram certos nas
telas comuns; em outras telas continuavam os modelos antigos. Ele pediu para ver tela por tela e terminar de organizar
botões, filtros, aberturas e listas de opções, menus e toggles.

## O que esta missão entrega

No iPhone, o editor do mapa, a janela de dados dele (área, linha, ponto) e a lista de pontos em lote passam a usar a
barra de cima do sistema, como as demais telas.

| Arquivo | O que mudou |
|---|---|
| `src/lib/nativo/useTopoNativoIos.js` | um controle único: cada cabeçalho se liga; a barra fica com o que aparece por cima e está parado; `useCabecalhoDoSistema()` |
| `src/lib/nativo/topoNativoIos.js` | símbolo do sistema para a seta de voltar da lista |
| `src/components/mapa/EditorNoMapa.jsx` | o cabeçalho do editor e o da janela de dados ligados |
| `src/components/mapa/PainelPontosEmLote.jsx` | o cabeçalho da lista ligado (ao lado, no computador, não) |
| `tests/smoke/topoDosEditoresD484.test.jsx` | 9 testes |

Nenhum arquivo de `ios/` mudou: a barra do sistema é a mesma da D-PROD-482. Por isso chega pela atualização automática.

## Como o controle escolhe

1. Cada cabeçalho ligado entra numa lista, na ordem em que abriu.
2. A cada medida, do último para o primeiro, o controle procura o que aparece (nada por cima dele) e está parado (o
   mesmo lugar da medida anterior).
3. A descrição desse cabeçalho vai para o sistema. O que era o dono da barra antes volta a ser desenhado pela página.
4. Se alguém ainda está chegando (a janela sobe animada, ou a de cima fechou e o de baixo reapareceu), a barra fica
   como está até ele parar. Sem ninguém na tela, a barra some.
5. Uma chamada recusada devolve todos os cabeçalhos para a página.

## Levantamento tela por tela (iPhone)

| Peça | Hoje | Próximo passo |
|---|---|---|
| Barra de baixo | do sistema (D-PROD-480) | — |
| Topo das telas (`Layout`) | do sistema (D-PROD-482) | — |
| Topo do editor do mapa, da janela de dados e dos pontos em lote | do sistema (esta missão) | — |
| Menu do usuário e troca de empresa | do sistema (D-PROD-482) | — |
| Data | seletor do sistema (D-PROD-468, D-PROD-469) | — |
| Confirmações (`maikeConfirmar`) | caixa do sistema | — |
| Lista curta, escolha única, sem pesquisa (`B1Select`, `MgSelect`, `FiltrosRapidos`) | folha de ações do sistema | — |
| Lista com pesquisa (mais de 8 opções), com item desativado, escolha múltipla (`B1MultiSelecao`), paginadas | folha da página (`MobileSheet`) | lista do sistema com pesquisa e marcação, em código nativo (precisa de build) |
| Menus de ações (`SelecaoAreasMapa`, `LegacyRecordToolbar`) | menu da página | menu do sistema |
| Toggles (`B1Switch`, `ToggleSwitch`) | dois desenhos da página | unificar; chave do sistema onde o motor da página oferece |
| Faixa do Mapa Geral (Filtro · Lotes · Pontos · Visualização) | da página | decidir com o proprietário |
| Botões e filtros dentro das telas (Novo, +, filtros por coluna) | da página, iguais no Android e no site | decidir com o proprietário, com as telas dele |
| Janelas de formulário (`Dialog`) e folhas com formulário (`MobileSheet`) | da página | decidir depois das listas |

## Conferido

| O que | Como | Resultado |
|---|---|---|
| Controle único | `tests/smoke/topoDosEditoresD484.test.jsx` | 9 testes |
| Topo do `Layout` sem mudança | `tests/smoke/topoNativoIosD482.test.jsx` | 23 testes, sem alteração no arquivo |
| Telas do editor do mapa | 12 arquivos de `tests/smoke` que citam o editor e os pontos em lote | 179 testes |
| Paridade | `gate:paridade-app-site` | passa |

## Limite

- Não há aparelho nem simulador no ambiente desta missão. O desenho e o toque quem confirma é o proprietário, no
  iPhone com a compilação 1.0 (15) ou mais nova.
- Enquanto uma janela sobe (0,2 s), a barra mostra o cabeçalho de antes; ela troca quando a janela para.
