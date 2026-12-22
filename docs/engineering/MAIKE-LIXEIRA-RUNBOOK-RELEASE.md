# MAIKE — Lixeira de 30 dias: runbook de release (D-PROD-730)

> **Estado: `SCHEMA_APPLIED_PROD: SIM`** (2026-12-22, 11:07 UTC; ver §8). Liberada pelo proprietário.

Molde: [`MAIKE-RASTREABILIDADE-E-INDICES-RUNBOOK-RELEASE.md`](./MAIKE-RASTREABILIDADE-E-INDICES-RUNBOOK-RELEASE.md) (D-PROD-703).

## 0. O que muda no banco

**Nada é apagado e nenhuma linha é alterada.** Uma tabela nova, vazia. Migration `20270108100000_lixeira`, SHA-256
`36be6b906e88f2f3a4df86b417035841ed64465b0ad0d896314b96636b9ee7ec` (pinado em `MIGRATIONS_APROVADAS` = checksum do Prisma).

| Parte | O quê |
|---|---|
| `ItemLixeira` | Uma linha por exclusão: tipo, nome, fazenda, quem excluiu, quando vence, e a cópia do que saiu (`dados`) |
| Índices | 1 único e 2 comuns, com `cliente_id` primeiro (R10) |
| Regras | 3 `CHECK` (jeito de voltar, situação, e "sem cópia depois de restaurado ou removido") e FK `RESTRICT` para `Cliente` |
| Acesso | RLS ligado, política só para `maike_vercel`, `REVOKE` de `anon` e `authenticated` |

**Classificador (`premerge-migrate`):** modo EXPAND, sem autorização de CONTRACT. O bloco `DO` do RLS tem hash pinado.

**Ordem com o merge:** aplicar **antes**. O código novo grava na tabela em toda exclusão: sem ela, qualquer exclusão falha, e o
preflight do deploy barra a publicação (`COLUNAS_EXIGIDAS`). O código de hoje ignora a tabela.

## 1. Trava e duração

`CREATE TABLE` não trava nada que exista. A FK toma `SHARE ROW EXCLUSIVE` em `Cliente` por um instante, com a tabela nova vazia:
leituras seguem, gravação em `Cliente` espera até o `COMMIT`. Esperado: poucos milissegundos.

## 2. Antes — somente leitura

```sql
SELECT (SELECT system_identifier FROM pg_control_system()) AS sid,                                -- 7692130048193495360
       count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,  -- 125 (recontar)
       count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)  AS ruins        -- 0
  FROM _prisma_migrations;
SELECT to_regclass('public."ItemLixeira"');                                                       -- nulo
```

Contagem diferente do esperado: parar.

## 3. Aplicar

Uma única chamada, numa transação só. Qualquer falha desfaz tudo.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(72707371);
DO $guarda$
DECLARE n_ok int; n_ruim int;
BEGIN
  IF (SELECT system_identifier FROM pg_control_system()) <> 7692130048193495360 THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: alvo divergente';
  END IF;
  IF EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270108100000_lixeira') THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: migration já registrada';
  END IF;
  SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
         count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    INTO n_ok, n_ruim FROM _prisma_migrations;
  IF n_ok <> 125 OR n_ruim <> 0 THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: histórico com % concluídas e % com falha', n_ok, n_ruim;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270107110000_rastreabilidade_e_indices'
                   AND checksum = 'bdd48cb01d1a965bb9790d099c55a2b666100bd983fe56765f9296b348c99f21'
                   AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: a anterior não está concluída com o checksum do repositório';
  END IF;
END $guarda$;

-- >>> início de migration.sql, sem edição
-- LIXEIRA — o que foi excluído fica guardado por 30 dias e pode voltar.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only: uma tabela nova, vazia. Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--   - "ItemLixeira": uma linha por exclusão. `dados` guarda as linhas apagadas, por tabela; some quando o item é
--     restaurado ou removido.
--   - unique tenant-first [cliente_id, id]; índices da lista e da busca pelo registro.
--   - FK RESTRICT para o Cliente. CHECKs dos domínios fechados. RLS como as tabelas novas.
--
-- Reversão operacional (não executada em produção): DROP TABLE "ItemLixeira" (perde o que estiver na lixeira).

-- CreateTable
CREATE TABLE "ItemLixeira" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64),
    "entidade" VARCHAR(64) NOT NULL,
    "registro_id" VARCHAR(64) NOT NULL,
    "nome" VARCHAR(255) NOT NULL,
    "modo" VARCHAR(16) NOT NULL,
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'NA_LIXEIRA',
    "dados" JSONB,
    "ligacoes" JSONB,
    "excluido_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "excluido_por_id" VARCHAR(64),
    "expira_em" TIMESTAMP(3) NOT NULL,
    "restaurado_em" TIMESTAMP(3),
    "restaurado_por_id" VARCHAR(64),
    "restaurado_como_id" VARCHAR(64),
    "removido_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItemLixeira_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ItemLixeira_cliente_id_situacao_excluido_em_id_idx" ON "ItemLixeira"("cliente_id", "situacao", "excluido_em", "id");

-- CreateIndex
CREATE INDEX "ItemLixeira_cliente_id_entidade_registro_id_idx" ON "ItemLixeira"("cliente_id", "entidade", "registro_id");

-- CreateIndex
CREATE UNIQUE INDEX "ItemLixeira_cliente_id_id_key" ON "ItemLixeira"("cliente_id", "id");

-- AddForeignKey
ALTER TABLE "ItemLixeira" ADD CONSTRAINT "ItemLixeira_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "ItemLixeira" ADD CONSTRAINT "ItemLixeira_modo_check" CHECK ("modo" IN ('COPIA', 'REFAZER', 'SEM_VOLTA'));

ALTER TABLE "ItemLixeira" ADD CONSTRAINT "ItemLixeira_situacao_check" CHECK ("situacao" IN ('NA_LIXEIRA', 'RESTAURADO', 'REMOVIDO'));

ALTER TABLE "ItemLixeira" ADD CONSTRAINT "ItemLixeira_dados_check" CHECK ("situacao" = 'NA_LIXEIRA' OR ("dados" IS NULL AND "ligacoes" IS NULL));

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['ItemLixeira'];
BEGIN
  FOREACH tbl IN ARRAY tabelas
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', tbl);
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'maike_vercel') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol_name, tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO maike_vercel USING (true) WITH CHECK (true)', pol_name, tbl);
    END IF;
  END LOOP;
END $$;
-- <<< fim de migration.sql

INSERT INTO _prisma_migrations
  (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
VALUES (gen_random_uuid()::text, '36be6b906e88f2f3a4df86b417035841ed64465b0ad0d896314b96636b9ee7ec', now(),
        '20270108100000_lixeira', NULL, NULL, now(), 1);
COMMIT;
```

## 4. Depois — somente leitura

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,  -- 126
       count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)  AS ruins        -- 0
  FROM _prisma_migrations;
SELECT c.relrowsecurity, c.relforcerowsecurity, (SELECT count(*) FROM "ItemLixeira") AS linhas    -- t, f, 0
  FROM pg_class c WHERE c.oid = '"ItemLixeira"'::regclass;
SELECT policyname, roles FROM pg_policies WHERE tablename = 'ItemLixeira';                        -- maike_backend_all, maike_vercel
SELECT count(*) FROM pg_indexes WHERE tablename = 'ItemLixeira';                                  -- 4 (com a chave)
SELECT has_table_privilege('maike_vercel', '"ItemLixeira"', 'SELECT, INSERT, UPDATE') AS servidor; -- t
```

Se `servidor` vier `f`, comparar com outra tabela (`'"TarefaAssistente"'`). Hoje o servidor conecta como `postgres` (runbook da
D-PROD-703, §8) e nada para; com a troca para `maike_vercel`, conceder antes.

Depois do merge: excluir um cadastro de teste no app, ver a linha em `ItemLixeira`, restaurar e conferir.

## 5. Volta

Primeiro o código anterior volta ao ar; ele não usa a tabela, que pode ficar. Para tirar a tabela, com a liberação do proprietário:

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TABLE "ItemLixeira";
COMMIT;
```

**Perde o que estiver na lixeira** e, para organização na espera dos 30 dias, a possibilidade de voltar atrás. Nenhum outro dado
muda. Antes, conferir: `SELECT entidade, count(*) FROM "ItemLixeira" WHERE situacao = 'NA_LIXEIRA' GROUP BY 1;`. O registro em
`_prisma_migrations` fica, e uma migration nova formaliza a volta.

## 6. Ligar a remoção definitiva (só com o sim do proprietário)

Desligada por padrão. Com `LIXEIRA_REMOCAO_LIGADA=true` na Vercel (Production), a rodada das automações passa a esvaziar a cópia dos
itens vencidos. **Apaga dados de verdade.** Desligar é tirar a variável; o que já foi removido não volta. O item só sai
uma hora depois do fim do prazo (`FOLGA_DA_REMOCAO_MS`), para não cruzar com uma restauração do último instante.

## 7. Ensaio local

2026-12-22, PostgreSQL 16, nunca produção. Os blocos dos §2 a §5 foram extraídos deste arquivo e rodados como estão, só com o
identificador do banco local no lugar do de produção, num banco com as 125 migrations anteriores:

- aplicar: concluída, 126 no histórico, tabela vazia, RLS ligado, política só do papel do servidor;
- aplicar de novo: recusada pela guarda, sem mudar nada;
- `prisma migrate status` em dia e `prisma migrate diff` contra o `schema.prisma`: sem diferença;
- volta: a tabela sai e o resto do banco fica igual.

## 8. Registro

| Data | O quê |
|---|---|
| 2026-12-22 | Preparada e testada só em PostgreSQL 16 local. Nada aplicado em produção |
| 2026-12-22 | Aplicada em produção pelo §3, com a confirmação do proprietário. Conferência do §4: 126 concluídas, 0 com falha, mesmo SHA-256, tabela vazia, RLS ligado, sem acesso de `anon` e `authenticated` |
