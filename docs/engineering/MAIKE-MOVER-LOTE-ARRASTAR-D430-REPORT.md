# Relatório: mover lotes arrastando no mapa do app, o botão "Mover" e o selo de teste (D-PROD-430)

**Data:** 2026-12-03 · **Branch:** `claude/mover-lotes-arrastar` · **Decisão:** [D-PROD-430](./DECISIONS.md)

## Pedido

O proprietário:

- "O botão de mover não está na mesma personalização de cor sombra etc e também não funciona eu tenho que arrastar e ele fica pedindo para clicar no pasto".
- "Depois já tire o aviso da tela de teste de temporizador etc".

**Numeração:** `node scripts/dev/proxima-decisao.mjs` indicou D-PROD-430. A D-PROD-426 e a D-PROD-427 estão na PR #520, a D-PROD-428 na #521 e a D-PROD-429 na #522. O marcador passa a D-PROD-431.

## Causas

1. **Não arrastava.** Desde a D-PROD-414, o mapa do Google move lotes por dois toques: toca no lote, depois no pasto. No app, quem tenta arrastar faz o mapa entender um toque. O lote fica "pego" e a faixa pede o pasto. A D-PROD-414 achava que os ícones do app não arrastavam sem um APK novo. Mas o plugin do mapa que já está no APK (a partir do 1.0.8) aceita marcador arrastável e avisa quando ele é solto, com o lugar.
2. **O botão parecia diferente.** Cor, tamanho e sombra do "Mover" já eram os mesmos da régua e da localização. Mas a caixa em volta dele (`.mk-mapa-pilha`) corta o que passa da borda. No mapa novo ela ficou do tamanho exato do botão e cortava a sombra. O botão parecia chapado.

## O que mudou

### Arrastar o lote (app)

Com o "Mover" ligado:

1. A faixa diz "Mover lotes: segure o lote e arraste até o pasto de destino".
2. Segure o ícone do lote e arraste até o pasto de destino.
3. Ao soltar, o ícone volta para o lugar dele e abre a movimentação já com o pasto de destino. É a mesma janela do arrastar do outro mapa:
   - soltar no próprio pasto avisa "Arraste para outra área";
   - soltar fora de pasto avisa "Solte sobre outra área".
4. Os dois toques continuam valendo. Arrastar solta um lote que estava pego por toque.

O identificador ao lado do lote não arrasta. No site, o mover segue por dois toques. Se o app não tiver o aviso de "soltou", nada arrasta e a faixa segue a dos dois toques.

### Botão "Mover"

A caixa do botão no mapa novo não corta mais a sombra. O "Mover" fica com a mesma sombra da régua e da localização (conferido em retrato da tela, antes e depois).

### Selo de teste

Saem a linha dos tempos da abertura e o "· tabela". Fica só a pílula "TESTE N", que mostra qual atualização de teste está rodando.

### Ajuste depois do teste no celular

- No arrastar, a faixa do alto não aparece mais. Ela só volta se você pegar um lote com um toque (aí diz o pasto e tem "Cancelar").
- Arrastar ou mover por toques abre **só** a janela "Mover Lotes". Os detalhes do pasto não abrem ao fundo. Fechar, cancelar ou gravar fecha tudo.

## Arquivos

- `src/lib/mapaNativo/marcadoresNativos.js`: o marcador `arrastavel` vai ao mapa com `draggable`; `devolver(id)` refaz o ícone no ponto do lote.
- `src/components/mapa/useMarcadoresGoogle.js`: com o "Mover" ligado, o ícone do lote ganha `aoSoltar`, que chama o mesmo `onDragLotes` do outro mapa.
- `src/components/mapa/MapaGoogleNativo.jsx`: ouve o "soltou" do mapa, devolve o ícone e entrega o lugar; avisa o Mapa Geral que os lotes arrastam (`arrastaLotes`).
- `src/lib/mapaNativo/mapaGoogleWeb.js`: os campos novos no tipo do marcador.
- `src/domain/mapa/moverLotePorToque.js`: `fraseDoMoverLotes`.
- `src/pages/MapaGeral.jsx`: a faixa usa a frase nova; arrastar solta o lote pego.
- `src/styles/mapa-controles-v13.css`: a caixa do botão não corta a sombra.
- `src/components/app/SeloDeTeste.jsx`: só "TESTE N".

## Testes

- `tests/smoke/moverLotesArrastandoD430.test.jsx` (novo, 13 testes):
  - MA1: a frase da faixa.
  - MA2: marcador arrastável, ligar e desligar, devolver.
  - MA3: o ícone do lote arrasta só com o "Mover"; o identificador não.
  - MA4: o mapa do app ouve o "soltou"; sem o ouvinte, não arrasta.
  - MA5: o Mapa Geral.
  - MA6: a sombra do botão.
  - MA7: o selo de teste.
- `tests/smoke/moverLotePorToqueD414.test.js`: a frase saiu do Mapa Geral para a regra.

## Resultado

| Verificação | Resultado |
|---|---|
| Testes do mapa, do mover e do selo (20 arquivos) | PASS |
| `verify-all` (sem `test:backend`, o servidor não muda) | PASS: todos os gates, lint, tipos, build; smoke 427 arquivos / 4.929 testes |
| Canal de teste (branch combinada com #520, #521 e #522) | publicado como **TESTE 69** |

## Segundo ajuste (2026-12-03)

- No app que arrasta, o "Mover" ligado é só arrastar: sem dois toques e sem a faixa. Tocar faz o de sempre.
- `src/pages/MapaGeral.jsx`: `moverPorToque` exige `!mapaGoogleWeb?.arrastaLotes`.
- Teste MA8 atualizado.

## Terceiro ajuste (2026-12-03)

- No app, o lote arrasta sempre, sem ligar o "Mover"; o botão some no app (`arrastaSempre` em `MapaGeral.jsx`). Teste MA9.

## Quarto ajuste (2026-12-03)

- Mover Lotes: com a origem conhecida, sem os campos de saída; linha "Saindo de". Teste MA10.

## O que fica

- Testar no celular pelo canal de teste: segurar o lote, arrastar até outro pasto e conferir que abre a movimentação.
- No site, o arrastar do mapa do Google não foi feito (lá os dois toques continuam).
