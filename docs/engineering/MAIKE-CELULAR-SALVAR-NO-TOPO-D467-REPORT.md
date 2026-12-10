# MAIKE-CELULAR-SALVAR-NO-TOPO — no celular, Cancelar e Salvar ficam só lá em cima (D-PROD-467)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-467](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda

## Pedido

O proprietário testou o design system (D-PROD-462) no iPhone: "botões de salvar e cancelar nos mobiles não continuam lá
em cima". Perguntado como devem ficar, escolheu **Só no topo**: o ✕ e o ✓ do cabeçalho, sem o par Cancelar/Salvar
que o design system pôs embaixo da tela.

## O que estava diferente

A D-PROD-462 pôs no celular, no registro em edição, um par Cancelar/Salvar flutuando embaixo (`.ds-barra-baixo`), que
chamava os mesmos handlers do ✕ e do ✓ do cabeçalho. O `<main>` ganhava a classe `ds-com-barra-baixo`, que reservava
76px embaixo para o par não cobrir o último campo.

## Correção

- `src/Layout.jsx`: sai o par de baixo e a classe `ds-com-barra-baixo` do `<main>`. O cabeçalho de edição do celular
  (`.mk-mhdr--edit`, com o ✕ e o ✓) não muda.
- `src/styles/ds-vidro.css`: saem as regras do par e da reserva de espaço. O comentário do arquivo diz que, no celular,
  salvar e descartar ficam no cabeçalho.
- `docs/engineering/DESIGN-SYSTEM.md`: o guia diz o mesmo; a D-PROD-462 ganha a nota "Superada pela D-PROD-467" na
  exceção que criou o par.

## Como foi medido

Produtos → + (cadastro novo), no Chromium com a tela de um celular (393×852), na `main` (`7fbcbbd`) e nesta branch:

| O que | `main` | Esta branch |
|---|---|---|
| Par Cancelar/Salvar embaixo | sim, a 792px do topo (365×44) | não existe |
| Espaço reservado embaixo do conteúdo | 76px | 0 |
| ✕ (descartar) no topo | 44×44, à esquerda | 44×44, à esquerda |
| ✓ (salvar) no topo | 44×44, à direita | 44×44, à direita |

## O que não muda

- O ✕ e o ✓ do cabeçalho: os mesmos handlers, o mesmo bloqueio enquanto salva e a mesma marca de permissão.
- Computador e tablet: o par Cancelar/Salvar da barra do registro continua como antes.
- O resto do design system (tema claro e escuro, vidro nas barras, painéis do mapa).
- Paridade (R14): vale igual no app (iPhone e Android) e no site no celular; `config/paridade-app-site.json` não muda.

## Fora desta missão

O proprietário também pediu, no mesmo teste:

- **Vidro estilo iPhone e toque de botão estilo iPhone**: escolheu "em todos" (app do iPhone, Android e site), mantendo
  a R14. É uma missão própria, no design system.
- **Datas**: o seletor de data do iPhone não aparece para ele. É uma investigação própria.

## Verificação

- `tests/smoke/salvarNoTopoCelularD467.test.js`: 3 casos. Na `main` falham o T1 (o par de baixo existe) e o T3 (a
  reserva de espaço no `<main>`); o T2 confere o que não muda (o ✕ e o ✓ do cabeçalho) e passa nas duas. Nesta branch
  os 3 passam.
- `tests/smoke/designSystemVidroD462.test.js` e `tests/smoke/safeAreaTopoD462.test.js`: os casos do par de baixo
  passam a conferir que ele saiu.
- `npm run verify:all`.
