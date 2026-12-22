# MAIKE — Relatórios e importador: runbook de release (D-PROD-732 e D-PROD-733)

> **Estado: `SCHEMA_APPLIED_PROD: SIM`** (2026-12-22, com a liberação do proprietário). O §3 não se aplica outra vez: a guarda recusa.

Molde: [`MAIKE-LIXEIRA-RUNBOOK-RELEASE.md`](./MAIKE-LIXEIRA-RUNBOOK-RELEASE.md) (D-PROD-730).

## 0. O que muda no banco

**Nada é apagado e nenhuma linha é alterada.** Quatro tabelas novas, vazias. Migração `20270130100000_relatorios_e_importador`, SHA-256 `4d2d49a17a90efcbd45aaf1547016fa9656607ee0f5861d8ffab1ea3ec43a07c`.

| Tabela | O quê |
|---|---|
| `Importacao` | Uma linha por planilha enviada: situação, correspondência das colunas e resultado da simulação |
| `ImportacaoLinha` | As linhas da planilha, com a situação e o cadastro que cada uma gerou |
| `ModeloDeImportacao` | A correspondência guardada com nome |
| `RelatorioSalvo` | O relatório que a pessoa guarda só para ela |

RLS ligado, política só para `maike_vercel`, sem acesso de `anon` e `authenticated`. Modo EXPAND, sem autorização de CONTRACT.

**Ordem com o merge:** aplicar **antes**: o preflight do deploy exige as quatro tabelas. O código que já está no ar as ignora.

**Ordem com a do MAK Studio (registros):** uma não depende da outra. Esta entrou primeiro; a do Studio precisa de data posterior. A guarda aceita o histórico com ela (129 concluídas) ou sem ela (128), e recusa se já houver migração de data posterior. Se qualquer outra entrar antes, refazer as contagens.

## 1. Trava e duração

`CREATE TABLE` não trava nada que exista. As chaves para `Cliente` seguram a gravação nela por um instante, com as tabelas novas vazias. Esperado: poucos milissegundos.

## 2. Antes, somente leitura

```sql
SELECT (SELECT system_identifier FROM pg_control_system()) AS sid,                                -- 7692130048193495360
       count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,  -- 129, com a do MAK Studio; 128 sem ela
       count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)  AS ruins        -- 0
  FROM _prisma_migrations;
SELECT to_regclass('public."Importacao"'), to_regclass('public."RelatorioSalvo"');                 -- nulo, nulo
```

Diferente do esperado: parar.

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
  IF EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270130100000_relatorios_e_importador') THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: migration já registrada';
  END IF;
  SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
         count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    INTO n_ok, n_ruim FROM _prisma_migrations;
  IF n_ok NOT IN (128, 129) OR n_ruim <> 0 THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: histórico com % concluídas e % com falha', n_ok, n_ruim;
  END IF;
  IF EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name > '20270130100000_relatorios_e_importador') THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: já há migration posterior';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270125100000_automacoes_com_condicao'
                   AND checksum = 'df867f4f9fede9dd2bd73c97076c074ad432099f493b8b65aa0e9eaacce6723a'
                   AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: a das automações não está concluída com o checksum do repositório';
  END IF;
END $guarda$;

-- >>> início de migration.sql, sem edição
-- MAIKE-RELATORIOS-E-IMPORTADOR — importador de planilhas (a importação, as linhas dela e a correspondência guardada com
-- nome) e o relatório que a pessoa guarda só para ela.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- Só cria: quatro tabelas novas. Nenhuma tabela, linha ou coluna que existe muda.
--
-- Reversão operacional (não executada em produção): DROP das quatro tabelas novas, das linhas para a importação.

-- CreateTable
CREATE TABLE "Importacao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "destino" VARCHAR(40) NOT NULL,
    "operacao" VARCHAR(80) NOT NULL,
    "arquivo_nome" VARCHAR(255) NOT NULL,
    "arquivo_formato" VARCHAR(8) NOT NULL,
    "arquivo_bytes" INTEGER NOT NULL,
    "arquivo_digest" VARCHAR(64) NOT NULL,
    "abas" JSONB NOT NULL,
    "avisos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'LIDA',
    "aba" INTEGER,
    "cabecalho" INTEGER,
    "correspondencia" JSONB,
    "simulacao" JSONB,
    "simulacao_digest" VARCHAR(64),
    "simulacoes" INTEGER NOT NULL DEFAULT 0,
    "simulada_em" TIMESTAMP(3),
    "criado_por" VARCHAR(64) NOT NULL,
    "confirmado_por" VARCHAR(64),
    "confirmado_em" TIMESTAMP(3),
    "gravando_ate" TIMESTAMP(3),
    "concluida_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Importacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportacaoLinha" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "importacao_id" VARCHAR(64) NOT NULL,
    "aba" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "celulas" JSONB NOT NULL,
    "situacao" VARCHAR(12) NOT NULL DEFAULT 'LIDA',
    "corpo" JSONB,
    "motivos" JSONB NOT NULL DEFAULT '[]',
    "avisos" JSONB NOT NULL DEFAULT '[]',
    "recibo" VARCHAR(64) NOT NULL,
    "registro_id" VARCHAR(64),
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "gravada_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportacaoLinha_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModeloDeImportacao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "destino" VARCHAR(40) NOT NULL,
    "nome" VARCHAR(80) NOT NULL,
    "documento" JSONB NOT NULL,
    "criado_por" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModeloDeImportacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RelatorioSalvo" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "nome" VARCHAR(120) NOT NULL,
    "documento" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RelatorioSalvo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Importacao_cliente_id_empresa_id_createdAt_idx" ON "Importacao"("cliente_id", "empresa_id", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Importacao_cliente_id_id_key" ON "Importacao"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "ImportacaoLinha_cliente_id_importacao_id_situacao_idx" ON "ImportacaoLinha"("cliente_id", "importacao_id", "situacao");

-- CreateIndex
CREATE UNIQUE INDEX "ImportacaoLinha_cliente_id_id_key" ON "ImportacaoLinha"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ImportacaoLinha_cliente_id_recibo_key" ON "ImportacaoLinha"("cliente_id", "recibo");

-- CreateIndex
CREATE UNIQUE INDEX "ImportacaoLinha_cliente_id_importacao_id_aba_numero_key" ON "ImportacaoLinha"("cliente_id", "importacao_id", "aba", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "ModeloDeImportacao_cliente_id_id_key" ON "ModeloDeImportacao"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ModeloDeImportacao_cliente_id_destino_nome_key" ON "ModeloDeImportacao"("cliente_id", "destino", "nome");

-- CreateIndex
CREATE UNIQUE INDEX "RelatorioSalvo_cliente_id_id_key" ON "RelatorioSalvo"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RelatorioSalvo_cliente_id_usuario_id_nome_key" ON "RelatorioSalvo"("cliente_id", "usuario_id", "nome");

-- AddForeignKey
ALTER TABLE "Importacao" ADD CONSTRAINT "Importacao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportacaoLinha" ADD CONSTRAINT "ImportacaoLinha_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportacaoLinha" ADD CONSTRAINT "ImportacaoLinha_importacao_fkey" FOREIGN KEY ("cliente_id", "importacao_id") REFERENCES "Importacao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeloDeImportacao" ADD CONSTRAINT "ModeloDeImportacao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RelatorioSalvo" ADD CONSTRAINT "RelatorioSalvo_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Uma gravação por vez: o que se procura antes de dar a vez.
CREATE INDEX "Importacao_gravando_idx" ON "Importacao"("cliente_id", "empresa_id", "destino") WHERE "gravando_ate" IS NOT NULL;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "Importacao" ADD CONSTRAINT "Importacao_situacao_check" CHECK ("situacao" IN ('LIDA', 'MAPEADA', 'SIMULADA', 'GRAVANDO', 'CONCLUIDA', 'CANCELADA'));
ALTER TABLE "Importacao" ADD CONSTRAINT "Importacao_mapeada_check" CHECK ("situacao" IN ('LIDA', 'CANCELADA') OR ("aba" IS NOT NULL AND "cabecalho" IS NOT NULL AND "correspondencia" IS NOT NULL));
ALTER TABLE "Importacao" ADD CONSTRAINT "Importacao_confirmada_check" CHECK ("situacao" NOT IN ('GRAVANDO', 'CONCLUIDA') OR ("simulacao_digest" IS NOT NULL AND "confirmado_por" IS NOT NULL AND "confirmado_em" IS NOT NULL));
ALTER TABLE "ImportacaoLinha" ADD CONSTRAINT "ImportacaoLinha_situacao_check" CHECK ("situacao" IN ('LIDA', 'PRONTA', 'DUPLICADA', 'ERRO', 'PULADA', 'GRAVADA', 'RECUSADA'));
ALTER TABLE "ImportacaoLinha" ADD CONSTRAINT "ImportacaoLinha_gravada_check" CHECK (("situacao" = 'GRAVADA') = ("registro_id" IS NOT NULL));
ALTER TABLE "ImportacaoLinha" ADD CONSTRAINT "ImportacaoLinha_pronta_check" CHECK ("situacao" <> 'PRONTA' OR "corpo" IS NOT NULL);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['Importacao', 'ImportacaoLinha', 'ModeloDeImportacao', 'RelatorioSalvo'];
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
VALUES (gen_random_uuid()::text, '4d2d49a17a90efcbd45aaf1547016fa9656607ee0f5861d8ffab1ea3ec43a07c', now(),
        '20270130100000_relatorios_e_importador', NULL, NULL, now(), 1);
COMMIT;
```

## 4. Depois, somente leitura

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,  -- uma a mais que no §2
       count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)  AS ruins        -- 0
  FROM _prisma_migrations;
SELECT c.relname, c.relrowsecurity,                                                                -- 4 linhas, t, t, f
       has_table_privilege('maike_vercel', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS servidor,
       has_table_privilege('anon', c.oid, 'SELECT') AS anon
  FROM pg_class c WHERE c.oid IN ('"Importacao"'::regclass, '"ImportacaoLinha"'::regclass, '"ModeloDeImportacao"'::regclass,
       '"RelatorioSalvo"'::regclass) ORDER BY 1;
```

Se `servidor` vier `f`, comparar com outra tabela (`'"ItemLixeira"'`). Hoje o servidor conecta como `postgres` e nada para; com a troca para `maike_vercel`, conceder antes.

## 5. Volta

O código anterior volta ao ar; ele não usa as tabelas, que podem ficar. Os cadastros que a importação criou são cadastros comuns e continuam.

Tirar as tabelas **perde** o histórico das importações e os relatórios guardados. Só com a liberação do proprietário:

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TABLE "ImportacaoLinha", "Importacao", "ModeloDeImportacao", "RelatorioSalvo";
COMMIT;
```

O registro em `_prisma_migrations` fica, e uma migração nova formaliza a volta.

## 6. Ensaio local

2026-12-22, PostgreSQL 16, nunca produção. Os blocos dos §2 a §5 foram extraídos deste arquivo e rodados como estão, só com o identificador do banco local no lugar do de produção, num banco com as 128 migrações anteriores:

- aplicar: concluída, 129 no histórico, tabelas vazias, RLS ligado, sem acesso de `anon`;
- aplicar de novo: recusada pela guarda, sem mudar nada;
- com a migração de registros do MAK Studio entre as duas (129 antes): aplicada, 130 no histórico;
- com uma migração de data posterior já no histórico: recusada, sem criar nada;
- `prisma migrate diff` contra o `schema.prisma`: sem diferença;
- volta: as tabelas saem e a estrutura do banco fica igual à de antes, linha por linha.

## 7. Registro

| Data | O quê |
|---|---|
| 2026-12-22 | Preparada e ensaiada só em PostgreSQL 16 local. Nada aplicado em produção |
| 2026-12-22 | Aplicada em produção pelo §3, depois da liberação do proprietário. Conferida: 129 concluídas, 0 com falha, checksum igual, 4 tabelas vazias, RLS ligado, sem acesso de `anon` e `authenticated`; colunas, regras, índices e políticas iguais aos de um banco local |
