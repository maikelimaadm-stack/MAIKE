# Estoque: ponto de reposição por depósito (D-PROD-578)

## Pedido

Item 3 do plano de estoque aprovado pelo dono: dizer, por depósito, quando um produto precisa ser reposto e quanto comprar.

## Antes

- Só existia o `estoque_minimo` geral do produto, sem depósito e sem máximo.

## Depois

- Tabela `ProdutoReposicaoLocal` (migration EXPAND `20261226100000_estoque_reposicao_local`, com RLS): ponto de reposição e estoque máximo opcional por empresa, produto e depósito.
- `GET /estoque/reposicao?empresa_id=…`: cada par com o saldo do depósito, se pede reposição (saldo ≤ ponto) e quanto repor (até o máximo, ou até o ponto). Filtros `produto_id`, `local_estoque_id` e `so_pedindo`.
- `PUT /estoque/reposicao` cria ou edita; `DELETE /estoque/reposicao/:id` apaga. Guarda `estoque.ajuste`, com auditoria.
- Só aceita depósito que tem o produto (regra do dono para listas de depósito). Máximo tem que ser maior que o ponto.
- Excluir o produto ou o depósito apaga as configurações dele.

## Arquivos

| Arquivo | Mudança |
|---|---|
| `backend/prisma/migrations/20261226100000_estoque_reposicao_local/migration.sql` | tabela nova com RLS |
| `backend/prisma/schema.prisma` | modelo `ProdutoReposicaoLocal` |
| `backend/src/modules/estoqueConsulta/estoqueReposicao.js` | leitura, gravação e exclusão |
| `backend/src/modules/estoqueConsulta/estoqueConsultaRoutes.js` | as 3 rotas |
| `backend/src/modules/produtos/produtoService.js`, `backend/src/modules/locaisEstoque/localEstoqueService.js` | exclusão apaga a configuração |
| `scripts/deploy/premergeMigrateLib.mjs`, `scripts/deploy/preflightSchemaLib.mjs` | manifesto, RLS pinado e preflight |
| `backend/tests/estoqueReposicao.test.mjs` | testes novos |

## Produção

- Aplicar a migration só com o GO escrito do dono, antes do merge.

## Fora desta missão

- A tela (web, iPhone e Android), na PR visual separada.
- Próxima: documento repetido (nota + fornecedor).
