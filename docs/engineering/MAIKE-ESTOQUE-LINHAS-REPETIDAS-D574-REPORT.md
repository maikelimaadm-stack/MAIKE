# Estoque: o mesmo produto em várias linhas (D-PROD-574)

## Pedido

Conferir a análise de estoque feita fora do repositório (itens E01 a E13) e consertar o que fazia sentido agora. A conferência, contra a `main` `3f044e9`, confirmou a análise; só a trava do produto repetido (EST-01/EST-02) entrou nesta missão. Comparações com app de referência ficaram fora (exagero para o tamanho do MAIKE hoje).

## Antes

- A entrada, a saída e a transferência de vários produtos recusavam o mesmo produto no mesmo depósito em duas linhas ("some as quantidades numa linha só"), no servidor e nas telas.
- Dois lotes da mesma ureia na mesma nota precisavam de duas entradas.
- O banco tinha dois índices únicos por produto e depósito: `EntradaEstoqueItem_par_vigente_key` (parcial) e `SaidaEstoqueItem_par_key`.

## Depois

- As três operações aceitam o produto repetido; cada linha é aplicada em sequência e, se a soma passa do saldo, nada é gravado.
- A edição da saída e a exclusão da transferência de vários produtos funcionam com linhas repetidas.
- Migration CONTRACT `20261223100000_estoque_linhas_repetidas` tira os 2 índices (guarda pinada, trava da tabela, aborta se algo não estiver como esperado).

## Arquivos

| Arquivo | Mudança |
|---|---|
| `backend/src/modules/estoqueEntradas/entradaEstoqueRegras.js` | sai `par_duplicado` |
| `backend/src/modules/estoqueSaidas/saidaEstoqueRegras.js` | sai `par_duplicado` |
| `backend/src/modules/estoqueSaidas/saidaEstoqueService.js` | "nada depois" ignora a linha irmã |
| `backend/src/modules/movimentacoesEstoque/movimentacaoEstoqueComandoService.js` | sai `produto_repetido` |
| `backend/src/modules/movimentacoesEstoque/transferenciaEstornoService.js` | o grupo é desfeito do par mais recente para o mais antigo |
| `src/lib/estoqueEntradasRegras.js`, `src/lib/estoqueSaidasRegras.js` | sai a recusa da tela |
| `backend/prisma/schema.prisma` | sai o `@@unique` da saída; comentário da entrada |
| `backend/prisma/migrations/20261223100000_estoque_linhas_repetidas/migration.sql` | os 2 `DROP INDEX` |
| `scripts/deploy/premergeMigrateLib.mjs` | checksum e entrada CONTRACT D-PROD-574 |
| testes de barreira e de migrations antigas | a pasta nova entra nas listas |

## Fora desta missão

- Ajuste de inventário, lote vencido (D-PROD-550) e o produto repetido no lançamento de atividade.
- Próximas, uma PR por vez: rateio de custo na entrada, reserva de insumos pela atividade planejada, ponto de reposição por depósito e documento repetido (nota + fornecedor).

## Aplicação em produção

Só com o GO escrito do dono, com ensaio em transação desfeita antes. O GO para esta migration foi dado.

## R14/R15/R16

Mesma regra no app (iPhone e Android) e no site. Sem build novo do app, sem tela nova, sem cor nova.
