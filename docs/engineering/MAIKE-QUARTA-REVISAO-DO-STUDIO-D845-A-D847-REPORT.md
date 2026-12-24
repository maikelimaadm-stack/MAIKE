# Quarta revisão do Studio e estoque inicial por planilha (D-PROD-845 a 847)

**Data:** 2026-12-24 · **Tipo:** servidor e tela, sem migração · **Decisões:** D-PROD-845, 846 e 847 em `DECISIONS.md`

## O que muda para quem usa

| Onde | Antes | Depois |
|---|---|---|
| Importar | 15% entrava como 0,15; "-" entrava como texto; linha de total virava cadastro | Entra o que a planilha mostra; vazio é vazio; total fica de fora e é dito |
| Importar | Registro alterado por outra pessoa depois da conferência era sobrescrito | A linha é recusada, com o motivo |
| Relatórios | A pagar somava com a receber, e entrada com saída, já na abertura | O lado separa os grupos; o total aparece quando se escolhe um lado |
| Automações | A revisão confirmada não reprogramava o plano, e era proposta de novo | O plano anda |
| Automações | Corrigida depois de falhar, esperava o dia seguinte | Roda na hora |
| Importar | O estoque inicial só entrava à mão, produto por produto | Vem na planilha, com depósito, quantidade, custo e lote |
| Automações | "Mês passado" avisava só no primeiro mês | Avisa a cada mês |

## Riscos olhados

- **Avisar duas vezes:** a chave da situação só muda para os três períodos fechados; as outras regras em andamento não repetem aviso.
- **Relatório já guardado não muda:** a separação dos lados vale ao montar ou agrupar de novo.
- **Permissão:** quem recebe o aviso no lugar de quem saiu é quem publicou e os administradores, que já viam os dados.

## Conferido

Contra PostgreSQL: `plataformaAutomacoes`, `plataformaImportador`, `plataformaImportadorMudar`, `plataformaImportadorStudio`, `plataformaImportadorEstoque`. Sem banco: `plataformaImportadorLeitura`, `plataformaAutomacoesMotor`, `plataformaRelatoriosMotor`. Telas: as de `makAutomacoes`, `makRelatorios`, `makIndicador` e `makImportar`.

**Reversão:** reverter os commits.
