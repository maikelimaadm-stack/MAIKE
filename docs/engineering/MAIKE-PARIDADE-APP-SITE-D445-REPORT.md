PARIDADE APP × SITE · branch claude/paridade-app-site · PR #540 · D-PROD-445

# Paridade app × site: o mesmo mapa e o mesmo mover em todo lugar (D-PROD-445)

## Pedido

O proprietário: "o que for de configuração do APK tem que ser mesmo web […] regras para também desktop web […] organiza isso para mim".

## O que foi conferido antes de mexer

| Hipótese | Conferido | Resultado |
|---|---|---|
| O APK de teste veio de código que não entrou na `main` | As branches dos APKs de teste (`claude/teste-520-lotes`, `claude/bold-hypatia-xvovry`) e as PRs delas | Tudo mergeado (D-PROD-430 a D-PROD-436). Só a PR da notificação com a logo (D-PROD-436, rascunho) não entrou |
| O site em produção está atrasado | Deploy de produção do site | No commit atual da `main` (`6d40d6c26`) |
| O site não tem a chave do mapa do Google | Variáveis do site | A chave existe em produção |
| **Regras diferentes por plataforma** | Todos os lugares de `src/` que perguntam "estou no app?" | **Achado:** o mapa do Google era escolha de cada aparelho (só ligava com "1" gravado), e o mover lotes tinha regra própria do app (D-PROD-430) |
| Telas diferentes por tamanho | Os cortes de largura dos lançamentos e dos detalhes do pasto | Iguais no app e no site; só a moldura muda com o tamanho da tela |

## O que foi feito

1. **O mapa do Google é o mapa em todo lugar, sem escolha.**
   - Sai do painel Visualização a chave "Mapa do Google (teste)". O proprietário: "eu vou usar o mapa do Google, mas tem que remover aquele filtro".
   - A escolha gravada no aparelho deixa de valer: `usarMapaGoogle` é só "o Google pode abrir aqui".
   - Quando o Google não abre, o outro mapa vale só até fechar o app ou a aba (`marcarFalhaDoMapaGoogle`, em `sessionStorage`). A próxima abertura tenta o Google de novo.
2. **O lote arrasta no site.**
   - `mapaGoogleWeb.js` ganhou `ligarArrasto` na camada dos ícones e `arrastaLotes: true`.
   - O Mapa Geral já tinha a regra do app pronta para quem arrasta: o lote arrasta sempre, sem o botão "Mover" e sem os dois toques. Com isso o site passa a seguir a mesma regra, sem mudança no Mapa Geral.
   - **Mouse:** apertar no ícone e andar 5 px.
   - **Dedo:** segurar 350 ms parado e arrastar. Se o dedo andar antes, é o mapa que anda.
3. **Regra R14 e gate.**
   - `config/paridade-app-site.json` lista os 18 arquivos que podem perguntar pela plataforma, cada um com o motivo do aparelho.
   - `gate:paridade-app-site` entra no `verify:all` e no `GATE-REGISTRY`.
   - R14 entrou no `CLAUDE.md`.

## O que NÃO foi feito, e por quê

- **O outro mapa (MapLibre) continua no código.** Ele é só a reserva onde o Google não existe ou não abriu. Tirar o outro mapa é outra missão.
- **O que é do aparelho fica só no app.** São os dados guardados para usar sem internet, o botão voltar, a atualização do app, a sessão guardada, os avisos do sistema e o satélite guardado. O site não tem como fazer essas coisas.

## Arquivos

- `src/lib/mapaNativo/mapaGoogleNativo.js`: o padrão da escolha.
- `src/lib/mapaNativo/mapaGoogleWeb.js`: o arrastar do ícone no site.
- `src/components/mapa/MapaVisualizacao.jsx`: sai a chave "Mapa do Google (teste)".
- `src/pages/MapaGeral.jsx`: sem o alternar; a falha do Google vale só na sessão.
- `src/components/mapa/useMarcadoresGoogle.js`: só comentários.
- `config/paridade-app-site.json` e `scripts/gates/gate-paridade-app-site.mjs` (novos).
- `package.json`, `scripts/gates/verify-all.mjs`, `docs/engineering/GATE-REGISTRY.md`, `CLAUDE.md`.

## Testes

- `tests/smoke/paridadeAppSiteD445.test.jsx` (novo, 7):
  - P1: o site diz que arrasta;
  - P2: mouse, arrasto e clique simples;
  - P3: dedo que anda antes do tempo, dedo parado o tempo, gesto cancelado;
  - P4: ícone que não arrasta.
- `tests/smoke/mapaGoogleNativoD366.test.jsx`: sem escolha (a gravada antiga não vale), a falha vale só na sessão, o painel sem a chave.
- `tests/smoke/render.test.jsx`: o fallback do Mapa Geral pela falha da sessão.
- `scripts/tests/gates/paridade-app-site.test.mjs` (novo, 4).
- Os vizinhos passaram: `mapaGoogleMarcadoresD369`, `moverLotesArrastandoD430` e `moverLotePorToqueD414`.

## Para conferir no site depois do merge

1. Abrir o Mapa Geral no computador: abre no mapa do Google, com os mesmos ícones e nomes do app. O painel Visualização não tem mais a chave "Mapa do Google (teste)".
2. Segurar um lote com o mouse e soltar em outro pasto: abre só a janela "Mover Lotes", com o pasto de destino.
3. No celular, pelo navegador: segurar o lote um instante e arrastar.
4. O botão "Mover" não aparece, igual no app.
