# D-PROD-535 — Lista curta presa ao campo, como o menu de escolha do sistema

**Data:** 2026-12-11

## Pedido

Listas de escolha curtas (sem pesquisa) abrem como um pop-up preso ao campo, igual ao menu de escolha do sistema do celular (referência: campo "Velocidade" com "Lenta / ✓ Normal / Rápida" logo junto do campo). Listas longas, com pesquisa, continuam como estão.

## O que mudou

| Onde | Lista curta (até 7 opções, sem pesquisa) | Lista longa |
|---|---|---|
| App do iPhone com o pop-up do sistema | pop-up do sistema preso ao campo, ✓ na atual | lista do sistema (como antes) |
| App do iPhone antigo (só a lista do sistema) | lista do sistema (como antes) | lista do sistema |
| Site no celular e Android | pop-up da página preso ao campo, no desenho do menu "⋯" das colunas | folha com pesquisa (como antes) |
| Computador e tablet | painel de sempre | painel de sempre |

O pop-up da página sobe se não couber embaixo, fecha ao tocar fora, com Esc ou no próprio campo, abre com o foco na opção marcada, anda com ↑ ↓ Home End e usa `role="menu"` / `menuitemradio`. Escolher fecha e grava.

## Arquivos

- `src/components/common/MenuPresoAoCampo.jsx` (novo: o componente e o hook `useMenuPresoAoCampo`, para outras telas usarem)
- `src/components/cadastro/base1/B1Select.jsx` (lista curta no celular)
- `src/components/cadastro/base1/Base1Ui.jsx` (`B1Popover`: `ancoraRef`, `onOpenAutoFocus`, `onCloseAutoFocus`, opcionais)
- `tests/smoke/menuPresoAoCampoD535.test.jsx` (novo)
- `tests/smoke/escolhaNativaIosSelects.test.jsx` e `tests/smoke/listasInteirasD494.test.jsx` (a lista curta do B1Select agora abre presa ao campo)
- `docs/engineering/DECISIONS.md`, `docs/engineering/CURRENT-STATE.md`

Não precisa de build novo do app.
