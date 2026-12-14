# D-PROD-551 — Padrão do sistema no sistema todo

**Data:** 2026-12-11

## Pedido

Aplicar no sistema todo o quadro aprovado "Padrão do sistema: cores, botões, listas e interruptor": fundo cinza bem claro, cartões brancos sem borda, botões redondos flutuando, quase sem cor. Interruptor ligado verde, como hoje. Igual na web, no iOS e no Android. O menu de baixo continua como está.

## O que mudou

| Parte | Antes | Depois |
|---|---|---|
| Fundo | `#F5F5F5` | `#F2F2F7` (agrupado) |
| Cartões | borda `#EEEEEA`, cantos 16px | sem borda, cantos 22px no celular |
| Separador / textos secundários | `#ECEBE7`, `#6B6A63`, `#9A9990` | `#E5E5EA`, `#6D6D72`, `#8E8E93` |
| Salvar, ✓, +, Aplicar, Lançar | verde com brilho | verde liso, sem brilho, desenho escuro (escolha do proprietário: "Salvar verde") |
| Redondos do topo e das folhas | brancos com borda | brancos translúcidos, sem borda, sombra suave |
| Segmentados | branco com realce verde | trilho `#E3E3E8`, escolhido branco com sombra |
| Interruptor | verde | verde (sem mudança); desligado `#E3E3E8` |

## Arquivos

- `src/styles/ds-tokens.css` (cores, tokens novos `--ds-primario*`, `--ds-redondo-fundo`, `--ds-s-redondo`, `--ds-segmento-trilho`, `--ds-s-segmento`, `--ds-seta`)
- `src/styles/base1-design-tokens.css` (Salvar e redondos apontam para os tokens novos)
- `src/styles/ds-padrao-sistema.css` (novo: ação principal, redondos, segmentados) e `src/index.css` (import)
- `src/styles/ds-botoes-celular.css` (desenho do + e do ✓ e anel ao tocar na cor do Salvar)
- `src/lib/nativo/topoNativoIos.js` (Salvar nativo do iPhone com a mesma cor)

## Testes

- Novo: `tests/smoke/padraoSistemaD551.test.jsx`.
- Atualizados: `campoBrancoFinoD453`, `designSystemBotoesCamposD462`, `barrasDoSistemaD488`, `botoesDoCelularD496`.

## Para voltar o Salvar ao verde

Em `ds-tokens.css`, `--ds-primario: var(--ds-acento); --ds-primario-sobre: var(--ds-acento-sobre);`.
