# MAIKE-CUSTO-CASAS — o custo unitário do estoque com 8 casas, para o total digitado ficar exato (D-PROD-552)

**Data:** 2026-12-11 · **Decisão:** D-PROD-552 · **Tipo:** banco (CONTRACT que só alarga) e servidor · **GO do dono:** "Pode mudar o banco" (11/12/2026) · **Build novo do app:** não

## O problema

Com o custo unitário gravado com 4 casas, um total digitado que não divide exato pela quantidade não volta igual: R$ 1000,00 em 3 unidades grava 333,3333, e 333,3333 × 3 = 999,9999. Com 8 casas, 333,33333333 × 3 = 999,99999999, que arredonda para 1000,0000 no total da linha (4 casas, como hoje).

## O que mudou

| Onde | Antes | Agora |
|---|---|---|
| Banco (10 colunas de custo unitário do estoque) | `DECIMAL(14,4)` | `DECIMAL(18,8)` (só `ALTER COLUMN … SET DATA TYPE`; a parte inteira continua com 10 dígitos) |
| `entradaEstoqueRegras.js` | custo unitário até 4 casas (`PADRAO_DECIMAL`) | até 8 casas (`PADRAO_CUSTO`); a quantidade continua com 4 |
| Custo por kg da camada e `valor_unitario` do movimento de entrada | arredondados a 4 casas | arredondados a 8 casas (`CASAS_CUSTO_UNITARIO`) |
| Total da linha da entrada | 4 casas | 4 casas (não muda) |
| Resposta da entrada (`custo_unitario`, `custo_kg`) | `"3.5000"` | `"3.50000000"` |
| Custo médio, saídas, fatias consumidas, devolução | 4 casas | 4 casas (não muda nesta PR) |

Colunas alargadas: `EntradaEstoqueItem.custo_unitario`, `EntradaEstoqueItem.custo_kg`, `EstoqueLoteNota.custo_unitario`, `MovimentacaoEstoque.valor_unitario`, `MovimentacaoEstoque.custo_medio_antes`, `MovimentacaoEstoque.custo_medio_depois`, `SaidaEstoqueItem.custo_unitario`, `AjusteEstoqueItem.custo_unitario`, `OperacaoFinanceiraConsumoLote.custo_unitario`, `AbastecimentoBemConsumoLote.custo_unitario`.

## Migration

- Nome: `20261220100000_estoque_custo_oito_casas` (depois da `20261219100000_atividades_avulsa`).
- Tipo: CONTRACT (a allowlist EXPAND recusa `ALTER COLUMN` em tabela antiga), vigésima sexta entrada de `MIGRATIONS_CONTRACT_APROVADAS`, decisão `D-PROD-552`.
- Guarda `DO $$` pinada: `lock_timeout`, `statement_timeout`, trava consultiva, as 7 tabelas existem, as 10 colunas estão em `numeric(14,4)` (senão aborta sem mudar nada) e `LOCK TABLE … IN ACCESS EXCLUSIVE MODE`. Depois, as 10 instruções `ALTER TABLE … ALTER COLUMN … SET DATA TYPE DECIMAL(18,8)`. Nada é apagado nem recriado; nenhum DML.
- sha256 do arquivo (= checksum em `_prisma_migrations`): `67cdd4027ba2b46f6e5420580b4af4ddceb9c2b2645d4467346251d1240f3b74`.
- sha256 da guarda: `f93222cddbde58439997a49cc51bf95621b00b8d953cbe8a7b24d516e76700ad`.
- O runner (`deploy:migrate`) só aplica com `MIGRATION_CONTRACT_AUTORIZADO=D-PROD-552`, e nunca junto de outra CONTRACT.

## Conferência ANTES (produção, schema `public`, só leitura, 2026-12-11 17:2x UTC)

`_prisma_migrations`: 106 concluídas, 0 abertas, a nova não existia; a última é `20261219100000_atividades_avulsa` com o checksum `18ec8661…19aa`. Tipo das 10 colunas: `numeric(14,4)`.

> A primeira conferência desta fatia somou também o schema `backup_2026_12_11` (cópia de hoje, com as mesmas tabelas). Os números abaixo são só do `public`, o banco que o sistema usa. A migration não toca no backup.

| Coluna | linhas | não nulas | soma | mínimo | máximo |
|---|---|---|---|---|---|
| EntradaEstoqueItem.custo_unitario | 8 | 8 | 497.2000 | 2.8500 | 112.0000 |
| EntradaEstoqueItem.custo_kg | 8 | 8 | 497.2000 | 2.8500 | 112.0000 |
| EstoqueLoteNota.custo_unitario | 9 | 9 | 500.6500 | 2.8500 | 112.0000 |
| MovimentacaoEstoque.valor_unitario | 12 | 12 | 578.0000 | 2.8500 | 112.0000 |
| MovimentacaoEstoque.custo_medio_antes | 12 | 0 | — | — | — |
| MovimentacaoEstoque.custo_medio_depois | 12 | 0 | — | — | — |
| SaidaEstoqueItem.custo_unitario | 3 | 3 | 77.3500 | 3.2000 | 68.0000 |
| AjusteEstoqueItem.custo_unitario | 0 | 0 | — | — | — |
| OperacaoFinanceiraConsumoLote.custo_unitario | 0 | 0 | — | — | — |
| AbastecimentoBemConsumoLote.custo_unitario | 0 | 0 | — | — | — |

## Aplicação (caminho B do runbook das CONTRACT, como na D-PROD-531)

Uma `execute_sql` numa transação só: guarda do histórico (106 concluídas, 0 abertas, última `20261219100000_atividades_avulsa` com o checksum pinado, a nova ainda ausente; senão `RELEASE_BLOCKED` e nada muda), o `migration.sql` **integral** (com a guarda própria e o `LOCK TABLE`) e o registro em `_prisma_migrations` com o checksum `67cdd4027ba2b46f6e5420580b4af4ddceb9c2b2645d4467346251d1240f3b74` e `applied_steps_count = 1`. Concluída em 2026-12-11 17:22:56 UTC, antes do merge. O servidor antigo lê e grava normalmente nas colunas mais largas (arredonda para 4 casas, como antes).

## Conferência DEPOIS (produção, schema `public`)

- `_prisma_migrations`: 107 concluídas; `20261220100000_estoque_custo_oito_casas` com o checksum pinado e `finished_at` preenchido.
- As 10 colunas em `numeric(18,8)`.
- Linhas, não nulas, soma, mínimo e máximo **iguais** aos de antes, coluna por coluna (só com mais zeros à direita, por exemplo 497.20000000). Nenhum valor mudou.

## Testes

- `backend/tests/entradaEstoqueCustoCasas.test.mjs` (novo, regras puras): 6 passaram.
- `backend/tests/estoqueEntradas.test.mjs` (com banco): 333,33333333 × 3 grava total 1000,0000, com camada, movimento e linha em 8 casas; SACO 33,33333333 × 3 dá custo por kg 1,33333333 e total 100,0000; 9 casas, 11 dígitos inteiros ou quantidade com 5 casas recusam (400) sem gravar nada.
- Testes que esperavam o custo da entrada com 4 casas passaram a esperar 8: `estoqueEntradasEdicao`, `estoqueUnidadeCadastro`, `produtoUnidadesConversao`.
- Ensaios de migration: a nova CONTRACT entra nas listas e contagens das CONTRACT anteriores (`categoriaManejoCadcategoria`, `estoqueEntradasMotivos`, `leituraCochoAcessoContract`, `rebanhoCadanimaisRenomesContract`, `patrimonioSimplifica`). No ensaio do Patrimônio, as colunas alargadas ficam fora da impressão da estrutura (como as outras mudanças posteriores) e entram no retrato das linhas lidas como `DECIMAL(14,4)` (o valor não muda; só o texto).
- Barreira: `scripts/tests/deploy/premerge-migrate.test.mjs` (B72a a B72c), `migrations.test.mjs` (B38) e `alvo-banco.test.mjs`: 443 passaram, 0 falharam.
- Suíte do backend inteira em 4 partes, PostgreSQL 16 local: 2777 passaram; as 6 falhas da primeira rodada eram textos de 4 casas e o retrato do ensaio, corrigidos e conferidos de novo arquivo por arquivo (0 falhas).

## R13, R14 e R15

Nenhum nome de outro app ou empresa. A regra vale igual no app (iPhone e Android), no site no computador e no site no celular: o servidor é o mesmo. O cliente também passou a 8 casas no valor unitário da entrada (`LIMITES_CUSTO` em `src/lib/estoqueEntradasRegras.js` e o campo de valor unitário da Entrada): digitar o total grava o total digitado; `tests/smoke/estoqueEntradaTotalD551.test.js` atualizado (7 passaram).

## Processo de PR

`CLAUDE.md` ganhou a seção "Como abrir PRs", pedida pelo proprietário: uma PR por pedido, poucos pushes, no máximo 2 PRs abertas por frente, nunca config e visual juntos.
