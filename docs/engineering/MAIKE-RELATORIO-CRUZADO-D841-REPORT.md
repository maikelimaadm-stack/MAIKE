# Relatório cruzado: servidor (D-PROD-841)

**Data:** 2026-12-23 · **Tipo:** servidor, sem migração · **Decisão:** D-PROD-841 em `DECISIONS.md`

## O que muda para quem usa

| Onde | Antes | Depois |
|---|---|---|
| Relatórios | Máquina e mês viravam muitas linhas, uma embaixo da outra | Uma linha por máquina e uma coluna por mês, com o total dos dois lados |
| Planilha | Igual à lista | Sai cruzada, com o mês no título |
| Conversa do MAK IA | Não havia | "Gasto por máquina em cada mês" pode sair cruzado |

A tela vem na PR seguinte.

## Riscos olhados

- **Conta divergente:** não há conta nova. O teste compara cada célula e cada total com o relatório de sempre, pela rota real.
- **Custo:** o cruzado se monta três vezes, quatro com gráfico, e isso entra no limite de trabalho que já existia.
- **Colunas demais:** recusa com explicação, sem cortar em silêncio.

## Conferido

Contra PostgreSQL: `plataformaRelatorio*`, `plataformaIndicador*`, `assistenteConstrutor*`.

**Reversão:** reverter o commit.
