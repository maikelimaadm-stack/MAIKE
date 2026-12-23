# MAK Studio: correções das quatro abas, parte do servidor (D-PROD-777)

**Branch:** `claude/studio-correcoes` · **Data:** 2026-12-23 · Sem migração, sem mudança de visual.

## O que mudou para quem usa

| Onde | Antes | Agora |
|---|---|---|
| Automações | "Quando cancelarem um abastecimento", olhando o próprio abastecimento, nunca avisava | A tela não deixa publicar assim e diz por quê |
| Automações | Regra das 7h olhando "hoje" quase nunca achava, e a simulação dizia que sim | A simulação avisa e sugere "ontem" |
| Automações e relatórios | Tirar a obrigação da data num módulo derrubava as regras e os relatórios dele | Continuam valendo |
| Relatórios | "Este mês" comparava o mês pela metade com o mês passado inteiro | Compara com o mesmo trecho do mês passado, igual ao indicador |
| Relatórios | O arquivo baixado trazia `PAGAR`, `ABERTO` | Traz "A pagar", "Aberto" |
| Relatórios | O período só valia pela data fixa da lista | Dá para escolher a data (a tela vem na parte seguinte) |
| Importar | Planilhas com "R$ -", fórmula vazia, sem extensão ou com vírgula no texto reprovavam linhas boas | Entram |

## Conferido

- Testes novos e os que já existiam, contra PostgreSQL de verdade.
- Documento antigo abre igual: nada nele muda de sentido.

## Fica para a parte da tela

Os achados que só existem na tela (perder o que foi digitado, conflito de versão sem saída, avisos que não aparecem) e a escolha da data do período.
