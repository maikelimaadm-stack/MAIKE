# MAIKE — Atividades: runbook da migration CONTRACT aditiva do lançamento sem planejamento (D-PROD-531)

> GO do proprietário em 11/12/2026: "Pode aplicar". Cada passo para no primeiro desvio com **`RELEASE_BLOCKED`**.

Decisão: [D-PROD-531](./DECISIONS.md) · Relatório: [`MAIKE-ATIVIDADES-CONFIG-D531-REPORT.md`](./MAIKE-ATIVIDADES-CONFIG-D531-REPORT.md).

## 1. A migration

| Item | Valor |
|---|---|
| Nome | `20261219100000_atividades_avulsa` |
| Natureza | **CONTRACT aditiva**: vigésima quinta entrada de `MIGRATIONS_CONTRACT_APROVADAS`, decisão `D-PROD-531`. Guarda pinada, 9 instruções pinadas e, no resto, 2 índices |
| SHA-256 do arquivo (`MIGRATIONS_APROVADAS`, o checksum de `_prisma_migrations`) | `18ec8661c2c704c95ada504fff678bd5eacb280ba5ec1ef8dab8ba84c54919aa` |
| SHA-256 da guarda (`guarda_sha256`) | `cbbb5276a52325f2d246b3a9a0bd0a2e8f5473377c2cade89bfe573de5be0642` |
| Autorização do runner | `MIGRATION_CONTRACT_AUTORIZADO=D-PROD-531` (caminho A) |
| Release | **isolada**: é a única migration nova da release |

O que muda em `ApontamentoAtividade` (nada sai do banco):

- `processo_area_etapa_id` e `quantidade` deixam de ser obrigatórias;
- 4 colunas novas e anuláveis: `area_id`, `area_nome`, `tipo_atividade_id`, `tipo_atividade_nome`;
- 2 FKs compostas (`cliente_id`, …) para `AreaPastagem` e `TipoAtividade`, RESTRICT;
- o CHECK `ApontamentoAtividade_etapa_ou_avulso_check`: etapa OU (pasto + tipo);
- 2 índices tenant-first.

Toda linha antiga tem a etapa, então nenhuma viola o CHECK.

## 2. Ordem da release e a janela de risco

1. GO escrito do proprietário (11/12/2026).
2. Antes (§3, só leitura).
3. Aplicar (§4).
4. Logo depois, o merge da PR #628 na `main`. A publicação sobe o servidor novo.
5. Depois (§5, só leitura).

**Janela de risco:** nenhuma. O servidor antigo não lê as colunas novas, continua gravando a etapa e a quantidade, e
o CHECK aceita essas linhas. A trava ACCESS EXCLUSIVE dura só a transação (segundos).

## 3. Antes (só leitura)

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,
       count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS abertas,
       bool_or(migration_name = '20261219100000_atividades_avulsa') AS ja_existe
  FROM "_prisma_migrations";                     -- esperado: 105, 0, false
SELECT migration_name, checksum FROM "_prisma_migrations" ORDER BY started_at DESC LIMIT 1;
  -- 20261218100000_registro_global, b8df7723cd7db8bb724b7814a73de19b2e6cd9ad083018999353965913cf5558
SELECT column_name, is_nullable FROM information_schema.columns
 WHERE table_name = 'ApontamentoAtividade' AND column_name IN ('processo_area_etapa_id', 'quantidade');  -- NO, NO
SELECT count(*) FROM "ApontamentoAtividade";     -- anotar
```

## 4. Aplicar

- **Caminho A**, runner oficial: `node scripts/deploy/premerge-migrate.mjs --sha <SHA> --contract D-PROD-531 --aplicar`.
- **Caminho B**: uma `execute_sql`, numa transação só: a guarda do histórico (aborta se não houver exatamente
  **105 concluídas e 0 abertas**, se a última não for `20261218100000_registro_global` com o checksum acima ou se a
  nova já existir), o `migration.sql` **integral** e o registro em `_prisma_migrations` com o checksum pinado e
  `applied_steps_count = 1`. Qualquer erro desfaz tudo.

## 5. Depois (só leitura)

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) FROM "_prisma_migrations";  -- 106
SELECT checksum FROM "_prisma_migrations" WHERE migration_name = '20261219100000_atividades_avulsa';  -- o pinado
SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'ApontamentoAtividade'
   AND column_name IN ('processo_area_etapa_id', 'quantidade', 'area_id', 'area_nome', 'tipo_atividade_id', 'tipo_atividade_nome');
  -- as 6, todas YES
SELECT conname FROM pg_constraint WHERE conrelid = '"ApontamentoAtividade"'::regclass
   AND conname IN ('ApontamentoAtividade_cliente_id_area_id_fkey', 'ApontamentoAtividade_cliente_id_tipo_atividade_id_fkey', 'ApontamentoAtividade_etapa_ou_avulso_check');  -- 3
SELECT count(*) FROM "ApontamentoAtividade";     -- igual ao de antes
```

## 6. Reversão

Não há reversão automática. Numa migration nova: apagar as linhas avulsas (`processo_area_etapa_id IS NULL`), DROP do
CHECK, das FKs, dos índices e das 4 colunas; preencher a `quantidade` nula (ex.: 0) e SET NOT NULL nas duas.

## Registro

| Passo | Quando | Quem | Resultado |
|---|---|---|---|
| GO da migration | 2026-12-11 | proprietário | "Pode aplicar" |
| Antes (§3) | 2026-12-11 | Claude | confere: 105 concluídas, 0 abertas, não existia; última `20261218100000_registro_global` com checksum `b8df7723…5558`; etapa e quantidade NOT NULL; 0 linhas; os UNIQUE (`cliente_id`, `id`) de `AreaPastagem` e `TipoAtividade` existem |
