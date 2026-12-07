# MAIKE — UA pela regra da fazenda e forragem em kg MS: runbook de release EXPAND (D-PROD-454)

> **Estado: APLICADA EM PRODUÇÃO em 2026-12-07 às 18:42:00 UTC, pelo caminho B.** `SCHEMA_APPLIED_PROD: SIM`. Registro no §7.
>
> Cada passo exige o GO do proprietário. Se algo sair do esperado, o passo para com **`RELEASE_BLOCKED`**.

Decisão: [D-PROD-454](./DECISIONS.md) · Relatório: [`MAIKE-UA-FORRAGEM-REPORT.md`](./MAIKE-UA-FORRAGEM-REPORT.md).

## 0. O que muda no banco

| Item | Valor |
|---|---|
| Migration | `20261210100000_ua_forragem` |
| Natureza | **Só EXPAND** (detalhe abaixo da tabela) |
| SHA-256 pinado (`MIGRATIONS_APROVADAS`) | `d0f90b0e0b714694d3e96262389c781fb6af9ecc119930132bac43af4000dacb` |
| `_prisma_migrations` (leitura de 2026-12-07) | Hoje: 95 concluídas e 0 abertas; a última é `20261209100000_leitura_cocho_acesso_contract`. Depois desta: **96** |
| Tabelas (leitura de 2026-12-07) | `Empresa`: 1 linha; `CADCATEGORIA`: 10; `CADCULTURAS`: 11. Nenhuma das 16 colunas existe |

A migration só acrescenta 16 colunas, todas anuláveis e sem DEFAULT:

- `Empresa`: `ua_modelo` e `ua_percentual_pv`;
- `CADCATEGORIA`: `ua_cabeca`;
- `CADCULTURAS`: `kg_ms_por_cm` e `crescimento_jan` … `crescimento_dez`.

Nenhuma coluna que já existe muda, e nenhum dado é migrado.

**Por que aplicar ANTES do merge:**

- O servidor novo lê e devolve as colunas novas na empresa, nas categorias, nas culturas e nas áreas. Sem a migration, essas rotas respondem 500.
- O servidor antigo não conhece as colunas, e elas são anuláveis. Por isso ele segue igual com o banco já migrado, e **não há janela** de risco.
- A hospedagem não aplica migrations sozinha (D-PROD-28).

**Valores nulos depois da migration:** com as colunas novas vazias, nada muda para quem usa o sistema.

- A UA continua por peso (450 kg).
- A forragem usa as sugestões por grupo da espécie.

## 1. Caminhos

- **A — runner oficial (padrão, D-PROD-74):** numa máquina protegida, com as variáveis de migração:
  1. `node scripts/deploy/premerge-migrate.mjs --sha <SHA_APROVADO>`;
  2. depois `--verificar-alvo`;
  3. depois `--aplicar`.
- **B — conector do banco, uma única execução:** só com autorização **escrita e específica do proprietário para esta migration**. Fica registrado como desvio da D-PROD-74, como nos precedentes (D-PROD-396 e D-PROD-437). Tudo vai numa transação:
  1. a guarda: 95 concluídas, 0 abertas, a migration ainda não registrada e 0 das 16 colunas; senão, `RELEASE_BLOCKED`;
  2. o conteúdo do `migration.sql`;
  3. o registro em `_prisma_migrations`, com o nome e o checksum acima.

## 2. Antes (só leitura)

1. `_prisma_migrations`: 95 concluídas, nenhuma aberta, e a última é `20261209100000_leitura_cocho_acesso_contract`.
2. `20261210100000_ua_forragem` ainda não está registrada.
3. Nenhuma das 16 colunas existe.

## 3. Aplicar (com o GO)

Pelo caminho A ou B. Se qualquer leitura sair do esperado → **`RELEASE_BLOCKED`**.

## 4. Depois (só leitura)

1. `_prisma_migrations`: 96 concluídas e 0 abertas, com o checksum igual ao pinado.
2. As 16 colunas existem, todas anuláveis, com estes tipos:
   - `Empresa.ua_modelo`: varchar(16);
   - `Empresa.ua_percentual_pv`: numeric(4,2);
   - `CADCATEGORIA.ua_cabeca`: numeric(5,3);
   - `CADCULTURAS.kg_ms_por_cm` e `crescimento_*`: numeric(6,1).
3. Nenhuma linha mudou: as contagens de `Empresa`, `CADCATEGORIA` e `CADCULTURAS` são as do §0, e as colunas novas estão nulas.

## 5. Merge

Só depois do §4, com o CI verde e a ordem do proprietário: merge da PR desta missão.

## 6. Reversão (não executada em produção)

Um `ALTER TABLE … DROP COLUMN` para cada uma das 16 colunas e a remoção do registro em `_prisma_migrations`. Nenhuma coluna antiga perde dado.

Fazer isso só com o servidor antigo no ar: o servidor novo lê essas colunas.

## 7. Registro da aplicação (2026-12-07)

- **GO:** o proprietário respondeu no chat "GO migration". O runner do caminho A precisa de uma máquina protegida com as variáveis de migração, e ela não estava disponível nesta sessão. Por isso a aplicação foi pelo caminho B, registrado como desvio da D-PROD-74 só para esta migration, como na D-PROD-437.
- **Antes da aplicação:**
  - o `migration.sql` local tinha o SHA-256 pinado (`d0f90b0e…dacb`) e era igual ao commit;
  - leitura no banco: 95 concluídas e 0 abertas;
  - a última era `20261209100000_leitura_cocho_acesso_contract`;
  - a migration ainda não estava registrada;
  - 0 das 16 colunas existiam;
  - `Empresa` tinha 1 linha, `CADCATEGORIA` 10 e `CADCULTURAS` 11.
- **Aplicação:** uma única `execute_sql`, numa transação `BEGIN … COMMIT`, em três partes:
  1. a guarda `DO $$`, que exigia 95 concluídas, 0 abertas, a última certa, a migration ausente e 0 colunas (senão, `RELEASE_BLOCKED`);
  2. os 16 `ALTER TABLE … ADD COLUMN` do `migration.sql`;
  3. o `INSERT` em `_prisma_migrations` com o checksum `d0f90b0e0b714694d3e96262389c781fb6af9ecc119930132bac43af4000dacb`.

  `finished_at` 2026-12-07 18:42:00 UTC.
- **Depois:**
  - 96 concluídas e 0 abertas, com o checksum igual ao pinado;
  - as 16 colunas existem, todas anuláveis:
    - `Empresa.ua_modelo`: varchar(16);
    - `Empresa.ua_percentual_pv`: numeric(4,2);
    - `CADCATEGORIA.ua_cabeca`: numeric(5,3);
    - `CADCULTURAS.kg_ms_por_cm` e `crescimento_jan` … `crescimento_dez`: numeric(6,1);
  - as contagens continuam 1, 10 e 11, e as colunas novas estão todas nulas.
- **Merge:** ainda não. Ele espera o CI verde e a ordem do proprietário (§5).
