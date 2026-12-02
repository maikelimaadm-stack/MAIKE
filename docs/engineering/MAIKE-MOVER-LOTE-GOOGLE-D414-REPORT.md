# Relatório: mover lotes no mapa do Google por dois toques (D-PROD-414)

**Data:** 2026-12-02 · **Branch:** `claude/bold-hypatia-xvovry` · **Decisão:** [D-PROD-414](./DECISIONS.md)

## Pedido

O proprietário: "Ajuste o botão de arrastar para mover lotes, eu clico nele mas a função não está funcionando".

**Numeração:** `node scripts/dev/proxima-decisao.mjs` indicou D-PROD-414. O marcador passa a D-PROD-415.

## Causa

O arrastar dos lotes (D-PROD-349) existe só no mapa MapLibre. O site e o app usam hoje o mapa do Google, e nele `useMarcadoresGoogle.syncLotes` ignorava o "pode arrastar". O botão "Mover" ligava, mas o mapa não fazia nada com o gesto. No app, os lotes são marcadores nativos do Google, que não arrastam sem mudar o APK.

## O que mudou

No mapa do Google (site e app), com o "Mover" ligado:

1. A faixa no alto diz "Mover lotes: toque no lote que quer mover" (botão "Sair" desliga o Mover).
2. Tocar no lote o pega. A faixa passa a "Lote X (PASTO): toque no pasto de destino" (botão "Cancelar").
3. Tocar em outro pasto, ou no lote de outro pasto, abre a movimentação já com o pasto de destino: a mesma janela que o arrastar abre no MapLibre.
4. Tocar de novo no lote pego, ou no pasto dele, solta sem mover.

Sem o Mover ligado, nada muda. No MapLibre, o arrastar continua como estava.

## Arquivos

- `src/domain/mapa/moverLotePorToque.js` (novo, puro): `toqueNoLoteAoMover`, `toqueNoPastoAoMover`, `fraseDoLotePego`.
- `src/pages/MapaGeral.jsx`: o lote pego, a faixa, `abrirMovimentacaoPara` (o arrastar usa a mesma).

## Testes

- `tests/smoke/moverLotePorToqueD414.test.js`: ML1 a ML4 (regras do toque no lote e no pasto, a faixa e a ligação no Mapa Geral).
