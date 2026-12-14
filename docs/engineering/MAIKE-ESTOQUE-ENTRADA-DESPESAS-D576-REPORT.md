# Estoque: rateio de despesas na entrada (D-PROD-576)

## Pedido

Item 1 do plano de estoque aprovado pelo dono: ratear frete, seguro, imposto e descarga no custo da entrada, por valor ou por quantidade, incluindo a fatura que chega depois.

## Antes

- O custo da entrada era só o valor dos produtos. Frete, seguro, imposto e descarga ficavam fora do custo do estoque.
- Uma fatura de frete que chegava depois não tinha onde entrar.

## Depois

- A entrada aceita até 20 despesas (frete, seguro, imposto, descarga ou outra com descrição), cada uma rateada pelo valor ou pela quantidade das linhas.
- O custo por kg de cada linha e o valor do movimento já incluem a parte da despesa; a parte fica gravada em `custo_despesas`.
- Editar a entrada mantém as despesas e refaz o rateio.
- `POST /estoque/entradas/:id/despesas` lança ou troca as despesas depois; o custo médio do produto é recalculado. Produto com lote que já teve saída com o custo do lote gravado: recusa, nada muda.
- Implantação de saldo não aceita despesas.

## Arquivos

| Arquivo | Mudança |
|---|---|
| `backend/prisma/migrations/20261224100000_estoque_entrada_despesas/migration.sql` | tabela `EntradaEstoqueDespesa` (RLS padrão) e coluna `custo_despesas` |
| `backend/prisma/schema.prisma` | modelo novo e relações |
| `backend/src/modules/estoqueEntradas/entradaEstoqueRegras.js` | validação, rateio e custo com despesas |
| `backend/src/modules/estoqueEntradas/entradaEstoqueRoutes.js` | campo `despesas` e a rota da fatura depois |
| `backend/src/modules/estoqueEntradas/entradaEstoqueService.js` | gravar, editar e reavaliar as despesas |
| `backend/src/modules/estoqueRecalculo/estoqueExclusaoRecalculo.js`, `estoqueReplay.js` | reavaliação do custo de entradas já gravadas |
| `scripts/deploy/premergeMigrateLib.mjs` | checksum e hash do bloco RLS |
| `scripts/ops/sql-editor/*.sql` | tabela nova nas listas (117 tabelas, com a do lote operacional) |
| `backend/tests/estoqueEntradaDespesas.test.mjs` | testes novos |

## Fora desta missão

- A tela (web, iPhone e Android), numa PR visual separada.
- Próximas: reserva de insumos pela atividade planejada, ponto de reposição por depósito e documento repetido (nota + fornecedor).

## Aplicação em produção

Só com o GO escrito do dono, com ensaio em transação desfeita antes.

## R14/R15/R16

Mesma regra no app (iPhone e Android) e no site. Sem build novo, sem tela nova nesta PR.
