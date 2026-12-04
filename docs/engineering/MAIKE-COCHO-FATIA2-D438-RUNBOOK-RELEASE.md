# MAIKE — Cocho, fatia 2: runbook de release EXPAND (D-PROD-438)

> **Estado: APLICADA EM PRODUÇÃO em 2026-12-04 às 09:47:56 UTC, pelo caminho B.** `SCHEMA_APPLIED_PROD: SIM`. Registro no §7.
>
> Cada passo exige o GO do proprietário e para no primeiro desvio com **`RELEASE_BLOCKED`**.

Decisão: [D-PROD-438](./DECISIONS.md) · Relatório: [`MAIKE-COCHO-FATIA2-D438-REPORT.md`](./MAIKE-COCHO-FATIA2-D438-REPORT.md).

## 0. O que muda no banco

| Item | Valor |
|---|---|
| Migration | `20261207100000_posicao_rebanho_fator_consumo` |
| Natureza | **EXPAND puro**: uma coluna anulável, sem DEFAULT, em `PosicaoRebanho` (`fator_consumo` DECIMAL(6,4); nulo = 1,00, "ainda não aprendeu"). Nenhuma coluna existente muda; nenhum dado é migrado |
| SHA-256 pinado (`MIGRATIONS_APROVADAS`) | `2d6ec9875b1b099a1968f8e5a8b1329ecc327085c9f8b803e1d2c60ddfb1ea89` |
| `_prisma_migrations` (leitura de 2026-12-04) | 92 concluídas, 0 abertas, a última é `20261206100000_leitura_cocho_sobra`; depois **93** |
| `PosicaoRebanho` (leitura de 2026-12-04) | 99 linhas; a coluna ausente |

**Por que ANTES do merge:**
- O servidor novo lê a coluna em TODA consulta da posição do rebanho (Prisma lista as colunas do model). Sem a migration, o mapa, o rebanho e o cocho respondem 500.
- O servidor antigo não conhece a coluna e segue igual com o banco migrado, porque ela é anulável. Por isso **não há janela**.
- A hospedagem não aplica migrations (D-PROD-28).

## 1. Caminhos

- **A — runner oficial (padrão, D-PROD-74):** rode `node scripts/deploy/premerge-migrate.mjs --sha <SHA_APROVADO>`, depois `--verificar-alvo` e `--aplicar`, numa máquina protegida com as variáveis de migração.
- **B — conector do banco, uma única execução:**
  - Só com autorização **escrita e específica do proprietário para esta migration**, registrada como desvio da D-PROD-74.
  - Executa numa transação: a guarda, o conteúdo do `migration.sql` e o registro em `_prisma_migrations` (nome + checksum acima).
  - Segue o precedente da fatia 1 ([runbook D-PROD-437, §7](./MAIKE-COCHO-FATIA1-D437-RUNBOOK-RELEASE.md)).

## 2. Antes (leituras, sem escrita)

1. `_prisma_migrations`: 92 concluídas, nenhuma aberta, a última é a da D-PROD-437.
2. `PosicaoRebanho.fator_consumo` ausente.

## 3. Aplicar (com o GO)

Caminho A ou B. Desvio em qualquer leitura → **`RELEASE_BLOCKED`**.

## 4. Depois (leituras)

1. `_prisma_migrations` = 93, com checksum igual ao pinado.
2. `PosicaoRebanho.fator_consumo` existe, numeric(6,4) e anulável; as 99 linhas continuam com o fator nulo.

## 5. Merge

Só depois do §4, com o CI verde: merge da PR da fatia 2.

## 6. Reversão (não executada em produção)

`ALTER TABLE "PosicaoRebanho" DROP COLUMN "fator_consumo"`. Só o fator aprendido se perde; nenhum outro dado.

## 7. Registro da aplicação (2026-12-04)

- **GO:** o proprietário escreveu no chat "Gi migration tá autorizado", lido como o GO desta migration pelo caminho B. Fica registrado como desvio da D-PROD-74 só para esta migration.
- **Antes (leitura):**
  - 92 migrations concluídas e 0 abertas;
  - a última é `20261206100000_leitura_cocho_sobra`;
  - a coluna ainda não existia;
  - 99 posições.
- **Aplicação:** uma única `execute_sql`, numa transação `BEGIN … COMMIT`, com três partes:
  1. a guarda `DO $$`: 92/0, a migration ainda ausente, a coluna ausente e a última migration conferida; qualquer diferença dá `RELEASE_BLOCKED`;
  2. o `ALTER TABLE "PosicaoRebanho" ADD COLUMN "fator_consumo" DECIMAL(6,4)` do `migration.sql`;
  3. o `INSERT` em `_prisma_migrations` com o checksum `2d6ec9875b1b099a1968f8e5a8b1329ecc327085c9f8b803e1d2c60ddfb1ea89`.

  `finished_at`: 2026-12-04 09:47:56 UTC.
- **Depois (leitura):**
  - 93 migrations concluídas e 0 abertas;
  - o checksum é igual ao pinado;
  - `fator_consumo` é numeric(6,4), anulável e sem DEFAULT;
  - as 99 posições continuam com o fator nulo (0 com fator).
- **Merge da PR #531:** depois deste registro, com o CI verde (§5).
