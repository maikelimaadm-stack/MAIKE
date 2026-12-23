# Importar planilha também muda o que já existe (D-PROD-806)

**Data:** 2026-12-23 · **Tipo:** servidor, sem migração · **Decisão:** D-PROD-806 em `DECISIONS.md`

## O que muda para quem usa

| Onde | Antes | Depois |
|---|---|---|
| Linha que já está no cadastro | Sempre ficava de fora | Quem confere escolhe: deixar de fora, ou mudar o cadastro com o que a planilha traz |
| Coluna ou célula vazia | — | Não apaga nada |
| Registro de módulo criado | — | Muda pelo mesmo comando da tela, com as mesmas regras; confirmado não muda |
| Planilha de correção | "1.234" e "+55…" voltavam em dúvida ou com apóstrofo | Voltam como estavam |
| Condição "entre" com os valores trocados | Era aceita e nunca acontecia | É acusada ao montar |

A tela que oferece a escolha vem na PR seguinte: sem ela, nada muda no site.

## Riscos olhados

- **Permissão:** só quem pode editar o cadastro recebe a opção, e isso é conferido de novo ao conferir e ao gravar.
- **O cadastro mudou entre conferir e gravar:** a linha é recusada.
- **O servidor caiu no meio:** a linha que já gravou é reconhecida como igual, e não muda de novo.
- **Limite aceito:** se o servidor cair entre mudar e marcar a linha, e a pessoa então cancelar a importação, a mudança não aparece no histórico da importação. A trilha do cadastro guarda.

## Conferido

Contra PostgreSQL: `plataformaImportadorMudar`, `plataformaImportador`, `plataformaImportadorStudio`, `plataformaAutomacoesStudio` e `plataformaRelatoriosStudio`. Sem banco: leitura da planilha e motor de condições.

**Reversão:** reverter o commit. O que já mudou fica, com o valor de antes na trilha.
