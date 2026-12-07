CAMPO BRANCO FINO · branch feat/base1-campo-branco-fino-f1 · D-PROD-453

# Campo "branco fino" em todo o sistema, inclusive o Mapa Geral (D-PROD-453)

## Pedido

O proprietário aprovou o modelo "branco fino" (F1) e pediu para aplicar em todo o sistema, inclusive o Mapa Geral, no modelo Base1. É só visual: cores, borda, raio, sombra, peso do texto e acabamento dos botões. Tamanhos, ordem, textos e dados não mudam.

## O que foi conferido

Capturas antes e depois, no computador (1280 px) e no celular (390 px), com as telas montadas sobre backends falsos:

| Tela | Superfície |
|---|---|
| Produtos (Novo) | cadastro Base1 |
| Marcas (Novo) | cadastro Base1 |
| Unidades de medida (Novo) | cadastro Base1 |
| Pesagem e Morte | janelas do Mapa Geral / lançamento de lote (`.mk-ll-dlg` + `.mg-field`) |

## O que foi feito

- Tokens `--b1-campo-*`, `--b1-rotulo-*`, `--b1-valor-*` e `--b1-btn-*` em `src/styles/base1-design-tokens.css`. Trocar um token troca o visual em todo o sistema.
- Regras no fim de `src/styles/base1-design-ajustes.css`, com seletores sem escopo de tela e quatro `:not(#…)` para vencer as regras antigas. Valem para qualquer `.mg-field` (cadastros, lançamentos, janelas do Mapa Geral) e para os botões Cancelar/Salvar do desktop (`.mg-act-cancelar`, `.mg-act-salvar`) e os redondos do celular e da janela (`.mk-mhdr__round`, `.mk-ll-dlg__redondo`).
- Campo: fundo branco, borda 1px #e2e1dc, raio 14px (no lugar de 18px), sombra leve. Rótulo com peso 600 na cor #6b6a63; ao focar, fica verde. Foco: borda #40de63 e anel verde suave. Travado/desabilitado: fundo #f6f6f3, borda tracejada, texto esmaecido. Erro: borda vermelha com anel vermelho suave.
- Botões: Cancelar branco, com borda quente e sombra leve. Salvar verde mais vivo (`#40de63` com degradê e brilho suave). No celular, o ✓ fica verde com o check branco.
- Decisão D-PROD-453 em `docs/engineering/DECISIONS.md`.

## O que NÃO foi feito, e por quê

- Alturas, espaçamento, ordem dos campos, textos, validações, dados, banco e migrações não mudaram. A missão era só o acabamento visual.
- Campos que não usam `.mg-field` (as caixas de peso da Pesagem, os chips de causa da Morte, interruptores) continuam como estavam. Mudar seria outra missão.
- Telas ou pedaços que ainda não estão no modelo Base1 (sem `.mg-field` / B1Field / LancField) não entram neste visual.

## Paridade (R14)

É só cor, borda, raio, sombra e peso de texto, iguais no app, no site no computador e no site no celular. Nada pergunta pela plataforma, e `config/paridade-app-site.json` não muda.

## Testes

- `tests/smoke/campoBrancoFinoD453.test.jsx`:
  - (a) os tokens existem com os valores pedidos;
  - (b) as regras existem para `.mg-field`, travado, erro, Cancelar e Salvar (inclusive os redondos do celular e da janela);
  - (c) o bloco não define altura, espaçamento, largura nem exibição.
