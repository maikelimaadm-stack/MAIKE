# MAIKE-CELULAR-COR-CHEIA — barras e menus do celular com a cor cheia (D-PROD-498)

**Data:** 2026-12-09 · **Decisão:** D-PROD-498 · **Entrega 5 da padronização do celular (D-PROD-494).**

## Missão

Tirar do celular o "modelo claro meio transparente" e manter a cor, com os efeitos no movimento, como pediu o proprietário.

## O que mudou

| Onde | Antes | Depois |
|---|---|---|
| Tokens de vidro até 767px (`ds-vidro.css`) | vidro claro com desfoque | `--ds-superficie` cheia, sem desfoque |
| Barras dos editores do mapa (desenho, depósito, seleção de áreas) e legenda | vidro próprio | `ds-cor-cheia`, superfície cheia no celular |
| Barra de mover lotes | escura transparente | escura cheia no celular |
| Menu antigo de "mais opções" (`.mk-menu`) | vidro | superfície cheia no celular |
| Pacote da folha de ações antiga | instalado no app, sem uso | retirado (`package.json`, lock, `Package.swift`) |
| `useMenuDoTopo` | sem uso | retirado |

O toque nos botões (D-PROD-496) e o vidro na chave em movimento continuam.

## Conferido

- Celular 393×852, claro e escuro: Mapa Geral e Produtos. Cabeçalho e abas de baixo já eram cheios; no escuro, o filtro do topo e o resumo do mapa passaram a cheios.
- Computador 1280×800: Mapa Geral e Produtos pixel a pixel iguais aos de antes.
- Testes: `tests/smoke/corCheiaCelularD498.test.js` (5 casos) e os testes das entregas nativas anteriores (D-PROD-480 a 495), todos passando.

## Como chega ao iPhone

A cor chega pela atualização automática. A retirada do pacote nativo entra no build único do fim.

## Limite

Conferido no navegador, não num iPhone de verdade.

## Próximas

Limpeza (tirar "Nova área por GPS" e formatar a data da "Excluir movimentação"); no fim, um build.
