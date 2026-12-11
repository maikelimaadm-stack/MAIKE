# D-PROD-527 — Tabela do celular

**Data:** 2026-12-11 · **Pedido:** "minha tabela está bugada eu não gostei".

## O que estava errado (no código da `main` depois da PR #621)

| Sintoma | Causa | Correção |
|---|---|---|
| A tabela tremia e o arrasto rápido parava | `useTravaDeEixo` reescrevia a rolagem a cada evento e brigava com o embalo nativo | hook removido |
| As últimas linhas ficavam atrás do + | a folga só existia com a barra antiga (`.mk-v2-linha`); as telas atuais usam `.mk-ferr`, e 96 px não cobriam o + com a cápsula | folga também com `.mk-ferr`, 180 px na tabela |
| Arrastar a partir do cabeçalho prendia | o puxador de largura (só mouse) tem `touch-action: none` | some no toque (`pointer: coarse`) |
| Pouco espaço para o conteúdo | colunas fixas tomavam a largura da tela | no máximo uma coluna fixa no celular |

## Arquivos
- `src/components/cadastro/base1/Base1Grid.jsx`
- `src/hooks/useTravaDeEixo.js` (removido)
- `src/styles/base1-design-ajustes.css`, `src/styles/cadastro-base1.css`
- `tests/smoke/tabelaEVoltarD524.test.jsx` (T1 passa a cobrir a D-PROD-527)

## Para conferir no aparelho
1. Lista em tabela: arrastar para baixo rápido continua com o embalo, sem tremer.
2. Rolar até o fim: a última linha aparece acima do +.
3. Arrastar começando no cabeçalho rola a tabela.

Não precisa de build novo do app.
