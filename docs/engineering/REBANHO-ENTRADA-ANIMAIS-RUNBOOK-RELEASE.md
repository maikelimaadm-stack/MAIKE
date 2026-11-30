# MAIKE — Rebanho por pasto × categoria, etapa 2: runbook de release EXPAND (D-PROD-396)

> **Estado: APLICADA EM PRODUÇÃO em 2026-11-30 (caminho B).** `SCHEMA_APPLIED_PROD: SIM`.
>
> Cada passo exige o GO do proprietário e para no primeiro desvio com **`RELEASE_BLOCKED`**. Valores entre `<…>` são
> preenchidos na hora, a partir de leituras reais, nunca copiados deste texto.

Decisão: [D-PROD-396](./DECISIONS.md) · Plano: [`REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md`](./REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md) ·
Relatório: [`REBANHO-ENTRADA-ANIMAIS-ETAPA2-REPORT.md`](./REBANHO-ENTRADA-ANIMAIS-ETAPA2-REPORT.md).

## 0. O que muda no banco

| Item | Valor |
|---|---|
| Migration | `20261201100000_entrada_animais_linhas` |
| Natureza | **EXPAND puro** (`classificarMigrations` → `modo: EXPAND`, 0 violações): tabela NOVA `CADANIMAISLINHA` (linhas da entrada, uma por categoria) com índices, FKs compostas pelo tenant e o RLS padrão; **8 colunas anuláveis sem DEFAULT** em `Lote` (`peso_origem_total_kg`, `peso_chegada_total_kg`, `preco_forma`, `preco_valor`, `valor_comissao`, `valor_outras_despesas`, `divisor_arroba`, `operacao_financeira_id`). Nenhuma coluna existente muda; nenhum dado é migrado |
| SHA-256 pinado (`MIGRATIONS_APROVADAS`) | `0b15862d085c60833bdbea25b71fe524db72382e836892914a1ec49922e87f39` |
| Bloco RLS (`DO_RLS_APROVADOS`) | `fcecc490998d652a803fd6ceb0fd9d4bc2782a8a40ef9c02c36f54ef2f80b54d` |
| `_prisma_migrations` | recontar no §2 (esperado: as da `main` concluídas, 0 abertas; depois +1) |
| Tabelas em `public` | recontar; depois **+1** (`CADANIMAISLINHA`) |

**Por que antes do merge:** o runtime novo lê `Lote.linhas` e as 8 colunas novas em toda leitura de lotes: sem a
migration, `/lotes` responde 500. O runtime antigo não conhece a tabela nem as colunas e segue igual com o banco
migrado (colunas anuláveis, tabela nova vazia) — **não há janela**.

**Efeito:** `Lote` fica em `ACCESS EXCLUSIVE` só no instante dos `ADD COLUMN` (catálogo; sem DEFAULT, nada é
reescrito) e na FK da tabela nova (valida 0 linhas).

## 1. Caminhos

- **A — runner oficial (padrão, D-PROD-74):** numa máquina protegida, com `MIGRATION_DATABASE_URL` (sessão/direta,
  nunca o pooler 6543), `MIGRATION_EXPECTED_SYSTEM_IDENTIFIER` e `DATABASE_URL` do mesmo banco:
  ```bash
  node scripts/deploy/premerge-migrate.mjs --sha <SHA_APROVADO>
  node scripts/deploy/premerge-migrate.mjs --sha <SHA_APROVADO> --verificar-alvo
  node scripts/deploy/premerge-migrate.mjs --sha <SHA_APROVADO> --aplicar
  ```
- **B — conector Supabase, uma única `execute_sql`:** só com autorização **escrita e específica do proprietário para
  esta migration**, registrada como desvio da D-PROD-74: o conteúdo do `migration.sql` e o registro em
  `_prisma_migrations` (nome + checksum acima) numa transação, como nos precedentes executados.

## 2. Antes (leituras, sem escrita)

1. `_prisma_migrations`: quantas concluídas, nenhuma aberta, a última é a mais recente da `main`.
2. `to_regclass('public."CADANIMAISLINHA"') IS NULL` e as 8 colunas ausentes em `Lote`.
3. Contagem de `Lote` por cliente (fica igual depois).

## 3. Aplicar (com o GO)

Caminho A ou B. Desvio em qualquer leitura → **`RELEASE_BLOCKED`**.

## 4. Depois (leituras)

1. `_prisma_migrations` +1, checksum igual ao pinado.
2. `CADANIMAISLINHA` existe, vazia, com RLS ligado e a política `maike_backend_all`; `anon`/`authenticated` sem grant.
3. As 8 colunas em `Lote`, todas nulas; a contagem de `Lote` por cliente igual à do §2.

## 5. Reversão (não executada em produção)

`DROP TABLE "CADANIMAISLINHA"` e `ALTER TABLE "Lote" DROP COLUMN` das 8 colunas novas — nenhuma tabela antiga
depende delas. Só antes de qualquer entrada com linhas gravada.

## 6. Registro

| Passo | Quando | Quem | Resultado |
|---|---|---|---|
| GO do proprietário | 2026-11-30 | proprietário | "GO migration etapa 2" e "pode aplicar a migration", por escrito no chat (desvio registrado da D-PROD-74, caminho B) |
| Antes (§2) | 2026-11-30 | agente | 86 concluídas (a última `20261130200000_tarefas_padrao_campo`), 0 abertas; `CADANIMAISLINHA` ausente; 0 das 8 colunas; 84 lotes |
| Aplicação | 2026-11-30 | agente | uma `execute_sql`: guarda (86/0, a anterior concluída, a nova ausente) + `migration.sql` integral + registro em `_prisma_migrations`, numa transação. A 1ª tentativa ficou sem resposta na confirmação do conector e não executou (conferido antes da 2ª) |
| Depois (§4) | 2026-11-30 | agente | 87 concluídas, 0 abertas, checksum `0b15862d…7f39` igual ao pinado; `CADANIMAISLINHA` vazia, RLS ligado sem FORCE, política `maike_backend_all`, 0 grants a `anon`/`authenticated`; as 8 colunas em `Lote`, todas nulas; 84 lotes (igual) |
