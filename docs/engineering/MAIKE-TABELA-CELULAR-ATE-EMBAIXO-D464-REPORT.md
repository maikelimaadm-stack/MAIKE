TABELA DO CELULAR ATÉ EMBAIXO · D-PROD-464

# No celular, a tabela das listas vai até embaixo e o + flutua por cima (D-PROD-464)

## Pedido

O proprietário pediu que, no celular (por exemplo na Entrada de animais), a tabela fosse até embaixo e o botão +
flutuasse por cima dela, como já acontece na visão de cards, sem reservar espaço vazio.

## O defeito

Nas listas do celular, a regra de `base1-design-ajustes.css` dava 96px de espaço interno embaixo aos dois cartões: o
dos cards (`.mg-shell__scroll`) e o da tabela (`.mg-shell__body`).

- Nos cards, quem rola é o próprio cartão: os 96px ficam no fim da rolagem, e o + não cobre o último card. Certo.
- Na tabela, quem rola é a grade (`.mg-grid-wrap`), que fica dentro do cartão. Os 96px ficavam fora da rolagem: a grade
  parava antes e sobrava um vão branco fixo embaixo, com o + dentro.

Medido na `main` `34dc5a8`, num iPhone 14 (390 × 664), em Produtos e na Entrada de animais: o cartão vai até 590px e a
grade para em 494px.

## O que mudou

`src/styles/base1-design-ajustes.css`, dentro do `@media (max-width: 639px)` que já existia:

- a regra dos 96px embaixo fica só no cartão dos cards (`.mg-shell__scroll`);
- a tabela ganha um `::after` de 96px dentro de `.mg-grid-wrap`: a folga fica no fim da rolagem da grade.

A grade passa a ocupar o cartão até embaixo, o + flutua por cima das linhas e, no fim da rolagem, a última linha para
acima do +.

## O que foi conferido

O roteiro `tabela-fim` (Playwright, iPhone 14, `main` × esta branch, mesma base de teste) mede o cartão, a grade, a barra
de baixo e o +, antes e depois de rolar até o fim:

| | `main` | esta branch |
|---|---|---|
| Produtos, tabela: fim da grade | 494px (cartão em 590px) | 590px |
| Entrada de animais, tabela: fim da grade | 494px (cartão em 590px) | 590px |
| Produtos, tabela, rolado até o fim: última linha × topo do + | vão branco fixo de 96px embaixo | última linha em 459px, 67px acima do + (526px) |
| Cards (as duas telas) | 590px | 590px, igual |

As capturas lado a lado (`main` com o vão, esta branch com a tabela até embaixo, o fim da rolagem e os cards) não são
versionadas.

## O que não muda

- Os cards, o computador e o tablet (a regra só vale até 639px de largura).
- O visual da tabela (linhas, cores, bordas), o + e o jeito dele de sumir ao rolar.
- Banco, servidor, rotas e APK.

## Paridade (R14)

Vale igual no app e no site no celular, porque é a mesma regra de largura. Nada pergunta pela plataforma, e
`config/paridade-app-site.json` não muda.

## Testes e gates

- Novo: `tests/smoke/tabelaCelularAteEmbaixoD464.test.js` (3 testes): nenhuma regra põe espaço embaixo no cartão da
  tabela da lista do celular; os cards continuam com a folga de 96px; a grade ganha a folga de 96px no fim da rolagem, só
  no celular. Na `main`, os três falham.
- `npm run verify:all` e `test:smoke`: ver a PR.
