# Estoque × Financeiro — etapa 03 (D-PROD-672)

## O que muda
- Desconto e acréscimo por item, em valor ou percentual (Financeiro e entrada do Estoque).
- Desconto e acréscimo gerais do documento, rateados só entre mercadorias (maiores restos).
- Despesas de aquisição no Financeiro (`despesas[]`: tipo, valor, critério VALOR/QUANTIDADE, cobrança NESTE_DOCUMENTO/FORA_DO_DOCUMENTO, fornecedor e documento opcionais), somadas ao custo.
- `resumo_valores` padronizado na resposta.
- Mesma conta no servidor (`backend/src/modules/financeiro/valoresAquisicao.js`) e na prévia (`src/lib/rateioCabecalho.js`, `src/lib/estoqueEntradasRegras.js`), com vetores compartilhados.

## Exemplo (cenário 04 da auditoria)
Mercadorias A = 1.000 e B = 2.000, desconto geral 300, frete 300 por valor: A = 1.000 − 100 + 100 = 1.000; B = 2.000 − 200 + 200 = 2.000. Frete de outro fornecedor (cenário 09): entra no custo e gera obrigação separada.

## Recusas novas
`ajuste_em_custo_zero` (400), `implantacao_sem_ajustes` (400), `liquido_nao_positivo` (422), `ajuste_geral_sem_linha` (422).

## Migrations
EXPAND, só colunas anuláveis e uma tabela nova com RLS. Não aplicadas; aplicar com o GO escrito do proprietário antes do merge.

## Pendente
- Campos na tela (etapa 04, PR visual).
- A listagem (GET) ainda não devolve os campos novos.
