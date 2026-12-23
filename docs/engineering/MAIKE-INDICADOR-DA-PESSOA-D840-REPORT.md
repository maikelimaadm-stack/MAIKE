# Indicador que a pessoa cria: servidor (D-PROD-840)

**Data:** 2026-12-23 · **Tipo:** servidor, sem migração · **Decisão:** D-PROD-840 em `DECISIONS.md`

## O que muda para quem usa

| Onde | Antes | Depois |
|---|---|---|
| Indicadores | Só os 29 do sistema | O total de qualquer relatório, inclusive dos módulos criados, pode virar um |
| Meta | Não existia | "Até" ou "a partir de", com quanto já foi |
| Automação | Olhava só os do sistema | Olha também os publicados, e compara com a meta |

A tela vem na PR seguinte. Pela conversa do MAK IA, a alteração `definir_indicador` já vale.

## Riscos olhados

- **Permissão:** quem não vê a coluna, o filtro ou os dados não recebe o indicador. O de outro cliente ou de outra fazenda não aparece.
- **Custo:** uma consulta a mais por pedido, só para quem tem o Studio ligado; os documentos só são lidos quando algum relatório publicado tem indicador.
- **Relatório que deixa de valer:** o indicador some da lista, e a automação que o olhava para com o motivo.

- **Um relatório ruim não derruba os outros:** o que começa num ano sem anterior fica sem comparação.
- **Revisão à parte:** 13 achados; os 12 que cabiam estão corrigidos (servidor aqui, tela na PR seguinte), cada um com teste. O limite aceito está na decisão.

## Conferido

Contra PostgreSQL: `plataformaIndicadorDaPessoa`, `plataformaDados`, `plataformaRelatorios*`, `plataformaAutomacoes*`, `assistenteConstrutorPlataforma`, `assistenteAutomacoes`.

**Reversão:** reverter o commit.
