# Sistema, etapa 4 — contratos de aparência (D-PROD-651)

**Missão:** quarta etapa do plano de organização do sistema. Só configuração: sem migração, sem CSS.

## Contratos no `<html>` (para o Design System)

| Atributo | Valores | Origem |
|---|---|---|
| `data-tema` / `data-tema-preferencia` | claro, escuro / sistema, claro, escuro | já existia (D-PROD-462) |
| `data-densidade-app` | compacta, padrao, confortavel | preferência do aparelho (padrão "padrao") |
| `data-tamanho-texto` | pequeno, padrao, grande | preferência do aparelho (padrão "padrao") |
| `data-contraste` | padrao, alto | preferência; "sistema" segue `prefers-contrast: more` |
| `data-movimento` | normal, reduzido | preferência; "sistema" segue `prefers-reduced-motion` |
| `data-conexao` | online, offline | estado do aparelho |

O Design System lê esses atributos nos tokens (`src/styles/ds-tokens.css`). A parte funcional não escreve CSS.

## Também

A `meta theme-color` acompanha o fundo do tema aplicado (`--ds-bg`).

## Arquivos

- Novos: `src/lib/preferencias/contratos.js`, `tests/smoke/contratosAparenciaD651.test.js`.
- Alterados: `src/main.jsx`, `src/lib/tema/index.js`.
