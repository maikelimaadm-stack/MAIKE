# MAIKE-IPHONE-DATA-NAO-FECHA — no iPhone, o seletor de data abre e não fecha sozinho (D-PROD-469)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-469](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda

## Pedido

O proprietário testou a D-PROD-468 no iPhone: "as datas abriram o seletor do iPhone". Logo depois: "meu botão de
data ele abre porém ele fecha, tá bugado".

## Causa

A D-PROD-468 abre o seletor dando foco, dentro do toque, a um `<input type="date">` do sistema
(`src/lib/nativo/dataNativaIos.js`). Esse campo ficava solto no fim da página (`document.body`, `position: fixed`).

1. **A janela puxa o foco de volta.** As janelas modais do app (as de lançamento, em `LancamentoLoteUi`, e as
   outras feitas com a janela modal) prendem o foco dentro delas: quando o foco sai, ele volta para o último campo de
   dentro. O campo de data do sistema, fora da janela, perdia o foco na hora, e o seletor fechava.
   Medido com a janela de verdade no teste: na `main`, depois do toque na data, o foco volta para o campo "Peso".
2. **O seletor era pedido duas vezes.** Depois do foco (que já abre o seletor), `showPicker()` era chamado. No iPhone
   ele pede outra apresentação do seletor, e o segundo pedido com o seletor aberto o fechava.

## Correção

Em `src/lib/nativo/dataNativaIos.js`, que continua ligando só no iOS:

- O campo de data do sistema fica **ao lado do campo de texto, no mesmo contêiner** (o do `MgDatePicker` é
  `relative`), em cima dele, nas medidas do campo (`position: absolute`). Invisível e sem toque, com `!important`
  para as regras de formulário que pegam `input` não o mostrarem nem o moverem.
- Assim o foco fica dentro da janela ou folha do formulário, e o campo acompanha a rolagem.
- Se o foco abriu o seletor, ele não é pedido de novo. Só quando o foco não pega, `showPicker()` (ou o click) pede o
  seletor.
- Tocar em outra data leva o mesmo campo do sistema para o contêiner dela.

## O que não muda

- O resto da D-PROD-468: o toque curto é barrado no `touchend`; arrastar não abre; campo focado deixa digitar;
  `data-data-nativa="digitar"` deixa o toque livre; o click sintético é engolido; fonte de 16px.
- `.mg-dp-field`, `.mg-dp-icon` e `data-min`/`data-max` do `MgDatePicker`.
- Android e site: o módulo só liga no iOS. `config/paridade-app-site.json` não muda (R14).

## Limite da verificação

O seletor de verdade do iPhone não roda aqui. Os testes usam a janela modal de verdade do app no jsdom e simulam o
toque. **A confirmação final é no iPhone**, depois da atualização automática: numa data de lançamento (ex.: pesagem)
e numa data de cadastro, o seletor do sistema deve abrir e ficar aberto até escolher a data.

## Verificação

- `tests/smoke/dataNativaNaoFechaD469.test.js` (4 casos) e `tests/smoke/dataNativaJanelaD469.test.jsx` (a janela
  modal de verdade com o `MgDatePicker`). Na `main` os 5 falham; nesta branch passam.
- `tests/smoke/dataNativaToqueD468.test.js` (T2) e `tests/smoke/nativoWrappers.test.js` passam a conferir que o
  seletor não é pedido duas vezes.
- `npm run verify:all`.
