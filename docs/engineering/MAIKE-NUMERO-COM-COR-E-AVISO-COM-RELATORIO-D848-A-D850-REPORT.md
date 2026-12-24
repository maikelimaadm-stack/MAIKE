# Número com cor, relatório de um só e aviso que abre um relatório (D-PROD-848 a 850)

**Data:** 2026-12-24 · **Tipo:** servidor e tela, sem migração · **Decisões:** D-PROD-848, 849 e 850 em `DECISIONS.md`

## O que muda para quem usa

| Onde | Antes | Depois |
|---|---|---|
| Relatórios, ao montar | O número que passou do limite se perdia entre os outros | Verde, amarelo ou vermelho a partir do valor que a pessoa escolher, com um sinal ao lado para quem não distingue as cores |
| Relatórios, ao ver | Para olhar uma máquina só, era preciso mudar o relatório | "Só de um" na hora de ver: máquina, produto ou depósito; o nome vai no arquivo e na impressão |
| Automações | O aviso de segunda às 7h não levava ao relatório | O aviso abre o relatório publicado que a pessoa escolher |
| MAK IA | | Monta os destaques e escolhe o relatório do aviso pelo nome |

## Riscos olhados

- **Relatório já guardado:** sem destaque, aparece como antes.
- **Permissão:** o aviso leva o código do relatório, nunca os números; quem não pode ver a lista de dados não abre.
- **Coluna que sai:** leva os destaques dela, e a tela diz.
- **Aplicativo instalado antigo:** não conhece a chave nova do relatório e recusa montar sobre ela; ver continua.
- **Tamanho do app:** limite do total de JavaScript de 2960 para 3040 KB, com o motivo na decisão 848.

## Conferido

Contra PostgreSQL: `plataformaRelatorios`, `plataformaIndicador`, `plataformaAutomacoes`, `assistenteConstrutorPlataforma`. Sem banco: `assistenteVocabulario`, `plataformaRelatoriosMotor`. Telas: `makRelatorioDestaquesD848`, `makRelatoriosTelaD738`, `makAutomacoesCompletasD802`, `makAvisosD805`, e fotos no computador, no tablet e no celular. Uma revisão independente achou 11 pontos, corrigidos com teste.

**Reversão:** reverter os commits; antes, tirar destaques e relatório das definições que os usam.
