# MAIKE-MOVER-AO-ABRIR — o "Mover" dos lotes não aparece enquanto o mapa do Google abre (D-PROD-455)

**Data:** 2026-12-07 · **Decisão:** [D-PROD-455](./DECISIONS.md) · **Migration:** nenhuma · **APK:** não precisa

## Pedido

O proprietário: "no meu web ainda mostra isso? Mover lotes: toque no lote que quer mover […] várias divergências entre
os APKs e as webs".

## O que foi conferido

| Pergunta | Resposta |
|---|---|
| O site em produção tem o código da D-PROD-445 (o lote arrasta no site)? | Sim. O pacote publicado tem `arrastaLotes:!0` no mapa do Google do site e a regra nova no Mapa Geral. |
| O app recebe um pacote antigo? | Não. O manifesto da atualização do app aponta para o mesmo commit do site. |
| O site guarda um pacote velho no navegador? | Não. O site não usa service worker. |
| De onde vinha a faixa? | Do intervalo em que o mapa do Google ainda está abrindo (veja abaixo). |

## A causa

- O Mapa Geral só sabe que o lote arrasta quando o mapa do Google termina de abrir e entrega o seu controle
  (`onMapa`). Até lá, o controle vale vazio.
- Com o controle vazio, a regra antiga entendia "este mapa não arrasta". Se o aparelho tinha a escolha antiga
  "Mover ligado" gravada (de antes da D-PROD-445), aparecia a faixa dos dois toques, "Mover lotes: toque no lote que quer
  mover", e o botão "Mover".
- Com internet lenta, o mapa demora a abrir e a faixa fica na tela por mais tempo. Desde a D-PROD-445 o botão "Mover"
  sumiu do site, então só o "Sair" da própria faixa desligava a escolha.

## A correção

A regra virou uma função pura, `comoMoverLotes` (`src/domain/mapa/moverLotePorToque.js`), a mesma no app e no site:

| Situação | Botão "Mover" | Faixa dos dois toques | O lote arrasta |
|---|---|---|---|
| Sem a permissão de mover | não | não | não |
| O outro mapa (o Google não abriu nesta sessão) | sim | não | com o "Mover" ligado |
| **Mapa do Google ainda abrindo** | **não** | **não** | ainda não |
| Mapa do Google que arrasta (site e APK 9 em diante) | não | não | sempre |
| Mapa do Google que não arrasta (APK antigo) | sim | com o "Mover" ligado | não (dois toques) |

O Mapa Geral usa a função para o botão, a faixa e o arrastar (`src/pages/MapaGeral.jsx`).

## O que não muda

- A escolha gravada "Mover ligado" continua guardada; só vale no outro mapa e no APK antigo.
- Os dois toques, o arrastar e a janela "Mover Lotes" são os mesmos.
- Banco, servidor e APK não mudam. A correção chega ao app pela atualização automática.

## Paridade (R14)

A função não pergunta se está no app: decide só pelo mapa aberto. Nenhum arquivo novo em
`config/paridade-app-site.json`.

## Testes

- `tests/smoke/moverLotesAoAbrirD455.test.js`:
  - MV1 a MV5: a tabela acima, linha por linha. A MV3 é o caso do pedido: o mapa do Google abrindo com o "Mover" ligado dá nada.
  - MV6: o Mapa Geral usa a função, e a regra antiga não volta.
- `tests/smoke/moverLotePorToqueD414.test.js` e `tests/smoke/moverLotesArrastandoD430.test.jsx`: as conferências do
  texto do Mapa Geral passam a olhar a função.

## Outras diferenças entre o app e o site

### O APK de teste estava atrasado

- O APK oficial lê a atualização do próprio site (`/app-atualizacao/ultima.json`) e estava em dia: o mesmo commit do site.
- O APK de teste lê a atualização do canal de teste (a Release `app-teste`, D-PROD-381), que só muda quando o workflow
  `app-teste` roda. A última publicação era de 2026-12-05, do merge da PR #529.
- Depois dela entraram no site as PRs #544, #545, #546, #547 e #549 (os formulários em cartões, o campo branco fino, a UA
  e a forragem, entre outras). Nada disso tinha chegado ao APK de teste, por isso ele parecia diferente do site.
- Correção: o canal de teste é publicado de novo a partir desta branch (a `main` mais esta correção). O APK de teste
  baixa a atualização ao abrir e a aplica na abertura seguinte.
- Regra que fica: depois de cada merge, publicar o canal de teste a partir da `main` (ou da branch seguinte), para o APK
  de teste não ficar para trás.

### As que faltam

O proprietário citou "várias divergências". Além das duas acima, as outras precisam ser listadas (de preferência com
captura de tela do app e do site) para virar missões próprias.
