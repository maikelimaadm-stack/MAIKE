# MAIKE — Cocho, fatia 1: runbook de release EXPAND (D-PROD-437)

> **Estado: APLICADA EM PRODUÇÃO em 2026-12-04 às 09:12:09 UTC, pelo caminho B.** `SCHEMA_APPLIED_PROD: SIM`. Registro no §7.
>
> Cada passo exige o GO do proprietário e para no primeiro desvio com **`RELEASE_BLOCKED`**.

Decisão: [D-PROD-437](./DECISIONS.md) · Relatório: [`MAIKE-COCHO-FATIA1-D437-REPORT.md`](./MAIKE-COCHO-FATIA1-D437-REPORT.md).

## 0. O que muda no banco

| Item | Valor |
|---|---|
| Migration | `20261206100000_leitura_cocho_sobra` |
| Natureza | **EXPAND puro**: 5 colunas anuláveis, sem DEFAULT, em `LEITURACOCHO` (`sobra_estimada_kg`, `sobra_esperada_kg`, `desvio_percentual`, `motivo_desvio`, `cocho_precisa`). Nenhuma coluna existente muda; nenhum dado é migrado |
| SHA-256 pinado (`MIGRATIONS_APROVADAS`) | `323e6faab3786cb214dc9537195a5af94767e189bbce917c7bee9ffa944e1b2f` |
| `_prisma_migrations` (leitura de 2026-12-04) | 91 concluídas, 0 abertas, última `20261205100000_rebanho_cadanimais_renomes_contract`; depois **92** |
| `LEITURACOCHO` (leitura de 2026-12-04) | 0 linhas; as 5 colunas ausentes |

**Por que ANTES do merge:** o servidor novo lê e devolve as 5 colunas em toda leitura de cocho. Sem a migration,
`/leituras-cocho` responde 500. O servidor antigo não conhece as colunas e segue igual com o banco migrado
(colunas anuláveis) — **não há janela**. A hospedagem não aplica migrations (D-PROD-28).

## 1. Caminhos

- **A — runner oficial (padrão, D-PROD-74):** `node scripts/deploy/premerge-migrate.mjs --sha <SHA_APROVADO>`,
  depois `--verificar-alvo` e `--aplicar`, numa máquina protegida com as variáveis de migração.
- **B — conector do banco, uma única execução:** só com autorização **escrita e específica do proprietário para esta
  migration**, registrada como desvio da D-PROD-74: o conteúdo do `migration.sql` e o registro em
  `_prisma_migrations` (nome + checksum acima) numa transação, como nos precedentes (D-PROD-396).

## 2. Antes (leituras, sem escrita)

1. `_prisma_migrations`: 91 concluídas, nenhuma aberta, a última é a D-PROD-415.
2. As 5 colunas ausentes em `LEITURACOCHO`.

## 3. Aplicar (com o GO)

Caminho A ou B. Desvio em qualquer leitura → **`RELEASE_BLOCKED`**.

## 4. Depois (leituras)

1. `_prisma_migrations` = 92, checksum igual ao pinado.
2. As 5 colunas em `LEITURACOCHO`, anuláveis.

## 5. Merge

Só depois do §4, com o CI verde: merge da PR #530.

## 6. Reversão (não executada em produção)

`ALTER TABLE "LEITURACOCHO" DROP COLUMN` das 5 colunas — nenhuma tabela antiga perde dado.

## 7. Registro da aplicação (2026-12-04)

- **GO:** o proprietário respondeu no chat "GO migration" depois de ver o caminho B proposto. Isso fica registrado como desvio da D-PROD-74 só para esta migration.
- **Antes (leitura):**
  - 91 concluídas e 0 abertas;
  - a última é `20261205100000_rebanho_cadanimais_renomes_contract`;
  - a migration ainda não estava registrada;
  - 0 das 5 colunas existiam;
  - `LEITURACOCHO` com 0 linhas.
- **Aplicação:** uma única `execute_sql`, numa transação `BEGIN … COMMIT`, com três partes:
  1. a guarda `DO $$` (91/0, a migration ausente, 0 colunas; senão `RELEASE_BLOCKED`);
  2. os 5 `ALTER TABLE "LEITURACOCHO" ADD COLUMN` do `migration.sql`;
  3. o `INSERT` em `_prisma_migrations` com o checksum `323e6faab3786cb214dc9537195a5af94767e189bbce917c7bee9ffa944e1b2f`.

  `finished_at` 2026-12-04 09:12:09 UTC.
- **Depois (leitura):**
  - 92 concluídas e 0 abertas;
  - checksum igual ao pinado;
  - `cocho_precisa` varchar(16), `desvio_percentual` numeric(9), `motivo_desvio` varchar(16), `sobra_esperada_kg` numeric(12) e `sobra_estimada_kg` numeric(12), todas anuláveis;
  - `escore`, `acesso` e `estrutura` continuam `NOT NULL`.
- **Merge da PR #530:** depois deste registro, com o CI verde (§5).
