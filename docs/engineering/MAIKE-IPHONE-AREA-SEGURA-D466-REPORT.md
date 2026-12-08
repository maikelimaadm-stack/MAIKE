# MAIKE-IPHONE-AREA-SEGURA — o topo, a barra de baixo e o mapa no lugar certo (D-PROD-466)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-466](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda

## Pedido

O proprietário mandou dois prints do app no iPhone (TestFlight), já com a atualização da D-PROD-461:

- **Produtos:** o avatar "U" aparece sozinho numa linha, embaixo do botão Voltar.
- **Mapa:** "meus botões de baixo e resumo está fora de posição". A barra de baixo tem uma faixa vazia grande embaixo dos nomes, e o resumo ("4.329 animais · 329 kg · 108 áreas") fica alto, com o mapa aparecendo entre ele e a barra.

## Como foi medido

- O app foi aberto no Chromium com a tela de um iPhone (393×852) e a área segura do aparelho simulada pelo próprio navegador: 59pt em cima e 34pt embaixo, com `viewport-fit=cover`, como o app faz no iPhone desde a D-PROD-461.
- A mesma rotina rodou na `main` (`7f2b223`) e nesta branch.
- O botão da sincronização, que no app sempre aparece, foi posto no topo da mesma forma que o app o põe: antes do avatar.

| O que | `main` | Esta branch | Sem área segura (referência) |
|---|---|---|---|
| Altura do topo em Produtos | 114px (avatar na 2ª linha) | 64px | 64px |
| Centro do título (tela de 393) | 197 | 197 | 197 |
| Altura da barra de baixo | 101px | 87px | 67px |
| Dos nomes da barra até o fim da tela | 50px | 36px | 16px |
| Do resumo do mapa até a barra | 43px | 9px | 9px |
| Da régua até a barra | 105px | 71px | 71px |
| Do + até a barra | 15px | 15px | 15px |

## Causas

1. **Topo:** a grade do topo tem 3 colunas (Voltar, título, um botão). No app entram 4 itens (Voltar, título, sincronização, avatar), e o 4º ia para uma nova linha.
2. **Barra de baixo:** `padding-bottom: calc(8px + env(safe-area-inset-bottom))` somava 8px à área da barra de início, que já serve de folga.
3. **Mapa:** o `main` já reserva a barra de baixo com a área segura dentro (`pb-[calc(66px+env(...))]`). Mesmo assim, o resumo, a pílula de botões e as atribuições somavam `env(safe-area-inset-bottom)` outra vez.

## Correção

- `--mk-tabbar-fundo` (em `maike-mobile-shell.css`): a folga embaixo dos ícones da barra.
  - No celular é `max(8px, área segura − 6px)`: 8px sem área segura e 28px no iPhone.
  - Fora do celular continua `8px + área segura`.
  - A barra, o `main` (`58px + var`), o assistente (`70px + var`) e o + (`74px + var`) usam a mesma variável. Sem área segura, dão os 66, 78 e 82px de antes.
- `--mk-area-baixo-livre`: o que ainda falta cobrir da área segura embaixo do conteúdo.
  - É 0 dentro do `main` com a barra de baixo, no celular (`main.mk-main--nav`).
  - No resto, é a área segura.
  - O mapa (`mapa-controles-v13.css`, `mapa-geral.css`) usa essa variável.
- **Topo com a sincronização e o avatar:** `grid-template-columns: 90px minmax(0, 1fr) auto auto`, com o botão da sincronização de 36px de largura. Assim 36 + 10 + 44 = 90 e o título fica no meio.

## O que não muda

- O site no computador e no celular e o app Android não têm área segura (`env()` = 0): as medidas ficam iguais às de antes.
- Tablet e computador também não mudam: a variável só muda no celular, e lá a barra de baixo não existe.
- Folhas, telas cheias (captura do GPS, seleção no mapa) e o editor do mapa seguem com a área segura própria.
- Paridade (R14): nada pergunta pela plataforma, e `config/paridade-app-site.json` não muda.

## Fora desta missão

- **Os "efeitos do iPhone":** pela escolha da D-PROD-461, só os controles do sistema são do iPhone. São eles o seletor de data, a lista de opções, os avisos, a vibração e a área do relógio. O visual próprio do iPhone que existia no build 12 do TestFlight saiu para ficar igual em todo lugar. Trazer efeitos visuais de volta é uma decisão nova do proprietário, valendo para todos os lugares.
- **O + sumir ao rolar para baixo:** já existe (`CadastroMobileDial`). A tabela ir até embaixo, com o + por cima, é a PR #559 (D-PROD-464).

## Verificação

- `tests/smoke/areaSeguraEmbaixoD466.test.js`: 4 casos. Na `main` os 4 falham; nesta branch os 4 passam.
- `npm run verify:all`.
