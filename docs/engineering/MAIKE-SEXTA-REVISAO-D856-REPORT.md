# Sexta revisão das quatro abas do MAK Studio (D-PROD-856)

**Branch:** `claude/sexta-revisao`. **Migração:** nenhuma.

## Antes e depois

- **Antes:** o tanque que zerava sumia da conta, e o aviso de saldo baixo se resolvia sozinho. **Depois:** zero é saldo baixo, e o aviso continua até o produto entrar.
- **Antes:** a automação de "este mês" avisava uma vez e se calava nos meses seguintes. **Depois:** avisa em cada mês.
- **Antes:** tirar o filtro de "a pagar" somava o que se paga com o que se recebe. **Depois:** os dois lados se separam sozinhos, com aviso.
- **Antes:** a soma no pé da planilha, sem a palavra "Total", virava linha com erro. **Depois:** fica de fora.

São 23 correções; a lista completa está na decisão.

## O que mudou no código

| Parte | Arquivos |
|---|---|
| O que zerou, e a chave do período | `backend/src/plataforma/automacoes/situacoes.js`, `porta/fontes/estoque.js`, `catalogoDados/contratoFonte.js` |
| Proposta vencida e desligar | `automacoes/rodar.js`, `porta/{agendador,propostas,regrasDaFazenda}.js` |
| Média pela quantidade | `porta/fontes/{campo,estoque}.js` |
| Os dois lados, a pizza, a variação e o que sai junto | `src/domain/makRelatorios/{editor,conta,painel}.js`, `src/components/makRelatorios/*` |
| Importar planilha | `compartilhado/plataforma/importador/*`, `src/components/makImportador/*` |

## Como foi conferido

Com PostgreSQL de verdade: saldo indo a zero não resolve o aviso, e o que zera de uma vez avisa; produto inativo não conta; proposta vencida volta e recusada não; desligar resolve. Os relatórios têm teste próprio em `tests/smoke/makSextaRevisaoD856.test.jsx`, e a planilha em `plataformaImportadorLeitura` e na tela.

## O que ficou de fora

O modelo de planilha com uma coluna renomeada continua pedindo a ligação dessa coluna, e a meta em dinheiro de um relatório não muda de moeda em outra fazenda.

**Reversão:** reverter o commit. Nenhum dado muda de formato.
