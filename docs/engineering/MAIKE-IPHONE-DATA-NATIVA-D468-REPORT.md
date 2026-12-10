# MAIKE-IPHONE-DATA-NATIVA — no iPhone, tocar numa data abre o seletor de data do sistema (D-PROD-468)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-468](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda

## Pedido

O proprietário testou o app no iPhone e disse que as datas não estão "nativas do iPhone". Perguntado o que acontece ao
tocar num campo de data, respondeu: "abre o teclado de número e também o calendário do meu sistema web".

## Causa

A D-PROD-461 liga, só no iPhone, o seletor de data do sistema nos campos de data do app (`MgDatePicker`, usado em 16
telas), em `src/lib/nativo/dataNativaIos.js`:

1. barrava o `pointerdown` no campo e no ícone, para o campo de texto não ganhar foco;
2. no `click`, chamava `showPicker()` num `<input type="date">` invisível.

No app do iPhone (WKWebView) as duas coisas falham:

- o foco do campo de texto vem do fim do toque (`touchend`), não do `pointerdown`. O campo ganhava foco, e isso abria
  o teclado de números (`inputMode="numeric"`) e o calendário próprio do app (que abre no foco);
- `showPicker()` não abre o seletor de data no iPhone. O seletor só abre quando o campo de data **ganha o foco**
  dentro de um gesto do usuário.

Os campos `<input type="date">` simples (alguns diálogos do financeiro, filtro rápido, cadastro de parceiro) já abriam
o seletor do sistema, porque o toque cai direto neles.

## Correção

Em `src/lib/nativo/dataNativaIos.js`, que continua ligando só no iOS:

- **Toque curto** (o dedo não anda mais de 10px) num campo ou ícone de data: barrado no `touchend`
  (`preventDefault`), o que impede o foco do campo de texto, o teclado e o calendário do app.
- Dentro do mesmo toque, o campo que estiver com foco perde o foco. O `<input type="date">` do sistema, posto em cima
  do campo e com o valor, o mínimo e o máximo dele, ganha o foco, e o iPhone abre o seletor. `showPicker()` fica de
  reforço.
- O click sintético que o iPhone manda depois do toque é engolido por 800ms: não reabre o seletor nem chega ao React.
- O campo de data do sistema tem fonte de 16px, para o iPhone não dar zoom quando ele ganha o foco.

## O que não muda

- Arrastar (rolar a tela) começando numa data não abre nada.
- Campo já focado deixa digitar; `data-data-nativa="digitar"` deixa o toque livre.
- Mouse, trackpad e teclado externo (iPad) seguem pelo click, como antes.
- `.mg-dp-field`, `.mg-dp-icon` e `data-min`/`data-max` do `MgDatePicker` não mudam.
- Android e site não mudam: o módulo só liga no iOS. `config/paridade-app-site.json` não muda (R14).

## Limite da verificação

O toque de verdade do iPhone não roda aqui. O teste simula, no jsdom, os eventos de toque que o iPhone manda
(`touchstart`, `touchmove`, `touchend` e o click sintético). **A confirmação final é no iPhone**, depois da
atualização automática do app: tocar numa data deve abrir só o seletor do sistema, sem teclado e sem o calendário do
app.

## Verificação

- `tests/smoke/dataNativaToqueD468.test.js`: 6 casos. Na `main` falham o T1 (o toque foca o campo de data do
  sistema), o T3 (sem `showPicker()`) e o T6 (a data volta pelo toque). Nesta branch os 6 passam.
- `tests/smoke/nativoWrappers.test.js` (os casos de antes, pelo click) continua passando.
- `npm run verify:all`.
