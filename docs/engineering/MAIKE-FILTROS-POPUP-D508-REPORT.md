# MAIKE-FILTROS-POPUP — botões de filtro em pop-up do sistema (D-PROD-508)

**Data:** 2026-12-10

## O que mudou
- `src/components/cadastro/base1/FiltrosRapidos.jsx`: na faixa do celular, `tocarNaColuna` e `tocarNaTela` pedem o pop-up do sistema (`abrirMenuDoSistema`); sem ele, ou com período e listas de mais de 20, a folha de sempre.
- Testes: novo `filtrosPopupIphoneD508` (F1–F4).

## Como chega ao iPhone
O código chega pela atualização automática, mas o pop-up do sistema é o da D-PROD-505 (`MenuNativo.swift`): aparece depois do build único no Codemagic (M2). Até lá, o toque abre a folha, como hoje.

## Paridade (R14)
Mesmas opções, ordem e efeito no app, no Android e no site; fora do iPhone, a folha.

## Limite
O pop-up só pode ser visto no iPhone com o build novo; aqui foi conferido pelo pedido que a página manda ao sistema.
