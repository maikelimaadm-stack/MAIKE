# D-PROD-559 — Pesquisa parada no teclado e Totais no fim da tabela (celular)

**Data:** 2026-12-11 · **Migration:** nenhuma · **Build novo do app:** só para o ícone menor da barra nativa do iPhone

## O que o proprietário via

1. Ao tocar na pesquisa, o iPhone rolava a página para mostrar o campo, e a barra subia junto com a tela do menu.
2. Ao rolar a tabela até o fim, a tabela subia um pouco e o Totais ficava no meio, acima do fim.

## Causa

1. O foco do campo usava `autoFocus`, e o navegador rola a página até o campo quando o teclado abre.
2. A grade tinha uma folga fixa de 226 px no fim da rolagem; o Totais (fixo embaixo) parava antes dela.

## O que mudou

- `src/lib/nativo/telaParadaNoTeclado.js`: `focarSemRolar` (foco com `preventScroll`) e `prenderTelaNoTeclado` (devolve a página para onde estava enquanto o teclado está aberto).
- `BarraDePesquisaNoTeclado.jsx`: usa os dois; o "Cancelar" vira um botão redondo com o X, separado da cápsula.
- `MobileModulesView.jsx`: o "Buscar tela" prende a página enquanto tem foco.
- `ds-celular-d521.css`: cápsula de 52 px e botão redondo de 52 px.
- `ds-vidro.css`: a cápsula e o X são de vidro (o desfoque só existe neste arquivo, D-PROD-479).
- `base1-design-ajustes.css`: a folga vira `--mk-folga-grade` (0, ou 64 px com a barra de seleção), e o Totais usa o mesmo recuo.
- `CadastroBarraSelecao.jsx`: põe `body.mk-com-selbar` enquanto a barra aparece (sem `body:has()`, D-PROD-166).

## Tabela num sentido só

- Ao arrastar para o lado, o dedo não anda reto e a grade também subia ou descia um pouco.
- `src/lib/nativo/rolagemNumSentido.js` (novo): o primeiro movimento do toque escolhe o sentido e o outro fica parado até o próximo toque; `Base1Grid.jsx` usa na `.mg-grid-wrap`.

## Menu de baixo

- As 5 abas ficam juntas na cápsula, com ícones menores e o nome embaixo, como no desenho aprovado.
- `ds-celular-d521.css` e `base1-design.css`: ícone de 18 px e nome de 9,5 px (site e Android); `Layout.jsx` desenha o ícone com 18.
- `NavegacaoNativa.swift`: a barra nativa do iPhone usa o símbolo com 17 pt.

## Testes

- Novo `tests/smoke/telaParadaNoTecladoD559.test.jsx` (T1 a T7).
- Ajustados: `pesquisaNoTecladoD530`, `tabelaEVoltarD524`, `tabelaCelularAteEmbaixoD464`, `designSystemVidroD462`.

## R14/R15

Vale no app (iPhone e Android), no site no computador e no site no celular.
