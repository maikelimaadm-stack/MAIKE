# MAIKE — Mapa do Google: nomes por tabela, ícone e nome presos ao ponto, pastos translúcidos (D-PROD-384)

**Data:** 2026-11-29 · **Decisão:** [D-PROD-384](./DECISIONS.md) · **Branch:** `claude/kind-knuth-tztu1v` · **Migration:** nenhuma

## 1. Pedido

O proprietário testou o mapa do Google no celular pelo canal de teste (D-PROD-381). Os nomes e as letras ficavam fora dos pastos e pareciam bugados, e cada ajuste pedia mais código de correção. Ele pediu um modelo simples, com menos código e menos correção, sem APK novo a cada ajuste.

## 2. Causa

- O nome do pasto foi refeito quatro vezes em oito decisões. Cada versão calculava ao vivo quanto cabia em cada pasto, a mesma letra para todos e o desvio dos ícones.
- No app, o ícone do lote subia 14 px quando o pasto tinha nome, e o nome descia 10 px abaixo do ponto. Num pasto pequeno, o par saía do pasto; quando o nome sumia, o ícone continuava levantado e pulava quando o nome voltava.

## 3. O que mudou

| Onde | Mudança |
|---|---|
| `src/lib/mapaNativo/regrasDosNomes.js` (novo) | a tabela: faixa do pasto pelo tamanho, zoom do nome inteiro por faixa, siglas todas juntas do zoom 13 (15 com mais de 450 pastos), degraus da letra de perto, corte do nome, texto dos hectares |
| `src/lib/mapaNativo/imagemDoNome.js` (novo) | a imagem do nome: branca, negrito, sombra preta; nome 12 px e linha de baixo 10 px; margem igual dos quatro lados para a sombra |
| `useMarcadoresGoogle.js` | no mapa com `nomesFixos` (app e site no Google), os nomes saem da tabela, revistos só com o mapa parado (250 ms) e só se mudou; nome e sigla de cada pasto ficam no mapa (o que não vale agora, escondido). No app, a ponta do lote sempre no ponto e o nome logo abaixo |
| `MapaGoogleNativo.jsx` | sem os nomes no chão; o mapa volta ao norte e à vista reta quando para girado ou inclinado; fundo escuro enquanto abre |
| `mapaGoogleNativo.js` | estilo padrão dos pastos: 38% e borda da cor do pasto |
| `mapaGoogleWeb.js` | o site usa a mesma tabela; o marcador escondido não entra |
| `nomesGoogle.js` | sai a parte dos nomes de tamanho fixo com desvio (`nomesFixosNaCamera`) |
| `nomesNoChao.js` | removido |
| `scripts/app/remendar-google-maps.mjs` | sai o remendo dos nomes no chão (`maikeChao`); os outros passam a D-PROD-384 |
| `SeloDeTeste.jsx` | "· tabela" quando os nomes estão no modelo novo |

Testado e descartado: os lotes perto um do outro virando uma bolinha com o total de cabeças. O proprietário não gostou no celular e o commit foi revertido.

## 4. Testes

- `mapaGoogleNomesPorTabelaD384.test.jsx`, 20 testes:
  - a tabela, a imagem e a linha de baixo;
  - o hook só com o mapa parado, nome e sigla à parte, nada publicado sem mudança;
  - a posição com lote (ponta no ponto, letra 1 px abaixo);
  - o mapa reto, o fundo escuro e o site;
  - o remendo do ícone nítido.
- `mapaGoogleNativoD366.test.jsx`: pastos a 38% com a borda da cor.
- Saem `mapaGoogleNomesFixosD382` e `mapaGoogleNomesNoChaoD382`, que testavam o modelo antigo. O que ainda valia deles (câmera ao abrir, remendo nítido, site) foi para o arquivo novo.
- Os testes do mapa (36 arquivos) e `npm run verify:all` antes do PR.

## 5. Celular

Atualizações de teste TESTE 21 a 25 (sem APK novo) e um APK de teste novo no fim, com os remendos renumerados e sem o dos nomes no chão. O app oficial funciona sem o APK novo pelo caminho de antes: trocar sigla e nome refaz o marcador, um pouco menos liso.

## 6. Fica para depois

- APK oficial 1.0.10, quando o proprietário aprovar.
- O MapLibre (site sem o Google) segue o modelo antigo dos nomes.
