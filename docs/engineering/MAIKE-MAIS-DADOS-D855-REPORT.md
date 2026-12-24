# Mais dados nos relatórios (D-PROD-855)

**Branch:** `claude/mais-dados-nos-relatorios`. **Migração:** nenhuma.

## Antes e depois

- **Antes:** os relatórios liam 27 listas, e nenhuma dizia a natureza nem o centro de custo do gasto. **Depois:** são 35, com gastos por natureza, itens comprados, insumos, máquinas e pessoas de cada atividade, peças das manutenções, planejamentos e medições de forragem.
- **Antes:** 9 relatórios prontos. **Depois:** 13.

## O que mudou no código

| Parte | Arquivos |
|---|---|
| As listas | `backend/src/plataforma/porta/fontes/{financeiro,campo,cadastros}.js`, `porta/rateiosFinanceiros.js`, `porta/insumosDasAtividades.js` |
| O preço médio pela quantidade (`pesa`) | `catalogoDados/contratoFonte.js`, `compartilhado/plataforma/relatorios/definicao.js`, `src/domain/makRelatorios/editor.js` |
| O registro que a lista calculada abre | `catalogoDados/leitorFonte.js`, `automacoes/situacoes.js` |
| Os lados que não se somam | `src/domain/makRelatorios/palavras.js`, `assistente/construtor/ladosContrarios.js` |
| Os prontos | `src/domain/makRelatorios/prontos.js` |

## Como foi conferido

Com PostgreSQL de verdade: o total por natureza é o dos lançamentos confirmados, com rateio geral e por item; rascunho, cancelado, outra fazenda e outro cliente não entram; sem poder ver custo, a coluna não existe. O insumo do diário da máquina bate com o custo da atividade, e a natureza de três níveis mostra os dois de cima. Uma revisão independente achou nove problemas, corrigidos antes de entrar.

**Reversão:** reverter o commit. Relatório montado sobre uma lista nova deixaria de abrir, dizendo por quê.
