# MAIKE — Automações com condição e definições: runbook de release (D-PROD-731 e D-PROD-740)

> **Estado: `SCHEMA_APPLIED_PROD: NÃO`.** Só com a liberação escrita do proprietário.

Molde: [`MAIKE-LIXEIRA-RUNBOOK-RELEASE.md`](./MAIKE-LIXEIRA-RUNBOOK-RELEASE.md) (D-PROD-730).

## 0. O que muda no banco

**Nada é apagado e nenhuma linha muda de valor.** Duas migrações, nesta ordem, uma de cada vez:

| Migração | Modo | O quê | SHA-256 |
|---|---|---|---|
| `20270120100000_studio_definicoes` | EXPAND | Tabelas novas `Definicao` e `DefinicaoVersao` | `be8d55d8c563c5251ce906cd4d1c4a422cb71fed7fdb8722902823e5a98f8deb` |
| `20270125100000_automacoes_com_condicao` | CONTRACT aditivo (`D-PROD-731`) | Tabelas novas `AutomacaoExecucao`, `PropostaAutomacao`, `AvisoDaPessoa` e `PreferenciaDeAviso`; 4 colunas em `Automacao` e 10 em `AvisoInterno`, vazias ou com padrão; o `CHECK` da ação passa a aceitar também `regra` | `8045e9cd056744d9b48a0aca719b23e5b0a5259147ead5e1260f5e1219abdb2f` |

As seis tabelas nascem vazias, com RLS, política só para `maike_vercel` e sem acesso de `anon` e `authenticated`.

**Por que CONTRACT, se só acrescenta:** a lista do modo EXPAND recusa coluna obrigatória com padrão, `CHECK` e `UNIQUE` em tabela que já existe. As 20 instruções estão pinadas, uma a uma.

**Ordem com o merge:** as duas **antes**. O código novo lê e grava nelas em toda rodada do agendador e em todo aviso; sem elas o preflight do deploy barra a publicação. O código de hoje funciona igual com o banco novo: ignora as tabelas e as colunas têm padrão.

**Se outra migração entrar antes:** refazer as contagens (126, 127 e 128) e o nome e o SHA-256 da anterior no primeiro bloco.

## 1. Trava e duração

A primeira só cria tabelas. A segunda trava `Automacao` e `AvisoInterno` até o `COMMIT`: coluna com padrão constante não reescreve a tabela, e os `CHECK` leem as linhas uma vez. São tabelas pequenas; esperado, dezenas de milissegundos. Quem estiver lendo o sino espera esse tempo. Sem conseguir a trava em 5 segundos, desiste sem mudar nada.

Evitar o minuto em que o agendador roda (a cada 5 minutos).

## 2. Antes, somente leitura

```sql
SELECT (SELECT system_identifier FROM pg_control_system()) AS sid,                                -- 7692130048193495360
       count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,  -- 126 (recontar)
       count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)  AS ruins        -- 0
  FROM _prisma_migrations;
SELECT to_regclass('public."Definicao"'), to_regclass('public."AutomacaoExecucao"');               -- nulo, nulo
SELECT (SELECT count(*) FROM "Automacao") AS automacoes, (SELECT count(*) FROM "AvisoInterno") AS avisos; -- anotar
```

Diferente do esperado: parar.

## 3. Aplicar as definições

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
  IF EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270120100000_studio_definicoes') THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: migration já registrada';
  END IF;
  SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
         count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    INTO n_ok, n_ruim FROM _prisma_migrations;
  IF n_ok <> 126 OR n_ruim <> 0 THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: histórico com % concluídas e % com falha', n_ok, n_ruim;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270108100000_lixeira'
                   AND checksum = '36be6b906e88f2f3a4df86b417035841ed64465b0ad0d896314b96636b9ee7ec'
                   AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: a anterior não está concluída com o checksum do repositório';
  END IF;
END $guarda$;

-- >>> início de migration.sql, sem edição
-- MAK STUDIO — base de definições: o que se cria sem programar (módulo, aplicativo e outros tipos), com rascunho,
-- versões e publicação para teste e para todos.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "Definicao": uma linha por definição; `rascunho` é o documento em edição; `versao` é a trava de edição
--     ao mesmo tempo; `versao_teste` e `versao_real` são os números publicados.
--   - tabela nova "DefinicaoVersao": o documento publicado, por número; o servidor só acrescenta, nunca altera.
--   - uniques tenant-first: [cliente_id, id] e [cliente_id, definicao_id, numero]. Índice [cliente_id, tipo, situacao].
--   - FKs RESTRICT para o Cliente e, com o cliente junto, da versão para a definição: versão de um cliente não aponta
--     para a definição de outro. CHECKs: situação da lista, números positivos, documentos como objeto JSON e publicado
--     só com versão. RLS como as tabelas novas.
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "DefinicaoVersao"; DROP TABLE "Definicao".

-- CreateTable
CREATE TABLE "Definicao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "tipo" VARCHAR(24) NOT NULL,
    "nome" VARCHAR(120) NOT NULL,
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'rascunho',
    "rascunho" JSONB NOT NULL,
    "versao" INTEGER NOT NULL DEFAULT 1,
    "versao_teste" INTEGER,
    "versao_real" INTEGER,
    "acesso" JSONB NOT NULL DEFAULT '{}',
    "criado_por" VARCHAR(64) NOT NULL,
    "alterado_por" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Definicao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DefinicaoVersao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "definicao_id" VARCHAR(64) NOT NULL,
    "numero" INTEGER NOT NULL,
    "documento" JSONB NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "criado_por" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DefinicaoVersao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Definicao_cliente_id_tipo_situacao_idx" ON "Definicao"("cliente_id", "tipo", "situacao");

-- CreateIndex
CREATE UNIQUE INDEX "Definicao_cliente_id_id_key" ON "Definicao"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DefinicaoVersao_cliente_id_definicao_id_numero_key" ON "DefinicaoVersao"("cliente_id", "definicao_id", "numero");

-- AddForeignKey
ALTER TABLE "Definicao" ADD CONSTRAINT "Definicao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefinicaoVersao" ADD CONSTRAINT "DefinicaoVersao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefinicaoVersao" ADD CONSTRAINT "DefinicaoVersao_cliente_id_definicao_id_fkey" FOREIGN KEY ("cliente_id", "definicao_id") REFERENCES "Definicao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "Definicao" ADD CONSTRAINT "Definicao_situacao_check" CHECK ("situacao" IN ('rascunho', 'publicado', 'desativado', 'arquivado'));

ALTER TABLE "Definicao" ADD CONSTRAINT "Definicao_versao_check" CHECK ("versao" >= 1 AND ("situacao" NOT IN ('publicado', 'desativado') OR "versao_teste" IS NOT NULL));

ALTER TABLE "Definicao" ADD CONSTRAINT "Definicao_documento_check" CHECK (jsonb_typeof("rascunho") = 'object' AND jsonb_typeof("acesso") = 'object');

ALTER TABLE "DefinicaoVersao" ADD CONSTRAINT "DefinicaoVersao_documento_check" CHECK ("numero" >= 1 AND jsonb_typeof("documento") = 'object');

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['Definicao', 'DefinicaoVersao'];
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
VALUES (gen_random_uuid()::text, 'be8d55d8c563c5251ce906cd4d1c4a422cb71fed7fdb8722902823e5a98f8deb', now(),
        '20270120100000_studio_definicoes', NULL, NULL, now(), 1);
COMMIT;
```

## 4. Aplicar as automações

Só depois do §3 concluído.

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
  IF EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270125100000_automacoes_com_condicao') THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: migration já registrada';
  END IF;
  SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
         count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    INTO n_ok, n_ruim FROM _prisma_migrations;
  IF n_ok <> 127 OR n_ruim <> 0 THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: histórico com % concluídas e % com falha', n_ok, n_ruim;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270120100000_studio_definicoes'
                   AND checksum = 'be8d55d8c563c5251ce906cd4d1c4a422cb71fed7fdb8722902823e5a98f8deb'
                   AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: a anterior não está concluída com o checksum do repositório';
  END IF;
END $guarda$;

-- >>> início de migration.sql, sem edição
-- AUTOMAÇÕES COM CONDIÇÃO — a automação passa a rodar uma regra publicada, com condição; nasce o histórico das
-- rodadas, a proposta que uma pessoa confirma e a central de avisos (lido, arquivado, adiado, preferências).
-- Aplicar só com o GO escrito do proprietário (o runner pede a decisão exata). O número da decisão fica FORA deste
-- arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS). A mudança é ADITIVA: nenhuma linha muda de
-- valor, nenhuma coluna ou tabela é removida, renomeada ou alterada, nenhum DML. Só é CONTRACT porque a allowlist EXPAND
-- recusa, em tabela antiga, coluna obrigatória com padrão, CHECK e UNIQUE. Nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): lock_timeout 5s e statement_timeout 120s locais à
--      transação, a trava consultiva do runner de migrations (72707369), o estado esperado (as 2 tabelas antigas e a
--      base de definições existem; as 14 colunas e as 4 tabelas novas não existem; o CHECK da ação ainda é o antigo) e
--      as 2 tabelas antigas travadas em ACCESS EXCLUSIVE até o COMMIT;
--   2. as instruções pinadas em tabela antiga, uma por instrução:
--      - "Automacao": 4 colunas novas (anuláveis ou com padrão constante); o CHECK da ação sai e volta com o mesmo nome,
--        aceitando também 'regra' (só alarga); o CHECK novo "regra aponta para uma versão, e só ela"; o UNIQUE de uma
--        automação por definição e fazenda (as linhas de hoje têm a definição nula: não colidem);
--      - "AvisoInterno": 10 colunas novas (anuláveis ou com padrão constante), o CHECK da prioridade e o índice parcial
--        dos avisos em aberto;
--   3. o resto, pela allowlist EXPAND: as 4 tabelas novas ("AutomacaoExecucao", "PropostaAutomacao", "AvisoDaPessoa" e
--      "PreferenciaDeAviso"), com índices tenant-first, FKs compostas RESTRICT, CHECKs e RLS.
--
-- Reversão operacional (não executada em produção): DROP TABLE das 4 tabelas novas; as colunas novas podem ficar.

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
DECLARE
  n bigint;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '120s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."Automacao"') IS NULL OR to_regclass('public."AvisoInterno"') IS NULL
     OR to_regclass('public."Definicao"') IS NULL THEN
    RAISE EXCEPTION 'automacoes_com_condicao: tabela ausente (automação, aviso ou definição): schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public'
     AND ((table_name = 'Automacao' AND column_name IN ('definicao_id', 'definicao_versao', 'falhas', 'situacoes'))
       OR (table_name = 'AvisoInterno'
           AND column_name IN ('campos', 'categoria', 'dados', 'destinatarios', 'fonte', 'prioridade', 'registro_id',
                               'registro_tipo', 'resolvido_em', 'situacoes')));
  IF n <> 0 THEN
    RAISE EXCEPTION 'automacoes_com_condicao: colunas novas já presentes na automação ou no aviso: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  IF to_regclass('public."AutomacaoExecucao"') IS NOT NULL OR to_regclass('public."PropostaAutomacao"') IS NOT NULL
     OR to_regclass('public."AvisoDaPessoa"') IS NOT NULL OR to_regclass('public."PreferenciaDeAviso"') IS NOT NULL THEN
    RAISE EXCEPTION 'automacoes_com_condicao: tabelas novas já presentes: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM pg_constraint
   WHERE conrelid = 'public."Automacao"'::regclass AND conname = 'Automacao_acao_check'
     AND pg_get_constraintdef(oid) LIKE '%aviso_eventos%' AND pg_get_constraintdef(oid) LIKE '%aviso_reposicao%'
     AND pg_get_constraintdef(oid) NOT LIKE '%regra%';
  IF n <> 1 THEN
    RAISE EXCEPTION 'automacoes_com_condicao: o CHECK da ação da automação não é o esperado; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: nenhuma rodada e nenhum aviso gravam enquanto as colunas e os CHECKs entram.
  LOCK TABLE public."Automacao", public."AvisoInterno" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable: a regra publicada que a automação roda, as falhas seguidas e as situações já avisadas.
ALTER TABLE "Automacao" ADD COLUMN "definicao_id" VARCHAR(64);
ALTER TABLE "Automacao" ADD COLUMN "definicao_versao" INTEGER;
ALTER TABLE "Automacao" ADD COLUMN "falhas" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Automacao" ADD COLUMN "situacoes" JSONB NOT NULL DEFAULT '{}';

-- AlterTable: a quem o aviso se destina, de que assunto fala, o que o causou e quando deixou de valer.
ALTER TABLE "AvisoInterno" ADD COLUMN "campos" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "AvisoInterno" ADD COLUMN "categoria" VARCHAR(20) NOT NULL DEFAULT 'informacao';
ALTER TABLE "AvisoInterno" ADD COLUMN "dados" JSONB;
ALTER TABLE "AvisoInterno" ADD COLUMN "destinatarios" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "AvisoInterno" ADD COLUMN "fonte" VARCHAR(80);
ALTER TABLE "AvisoInterno" ADD COLUMN "prioridade" VARCHAR(8) NOT NULL DEFAULT 'normal';
ALTER TABLE "AvisoInterno" ADD COLUMN "registro_id" VARCHAR(64);
ALTER TABLE "AvisoInterno" ADD COLUMN "registro_tipo" VARCHAR(80);
ALTER TABLE "AvisoInterno" ADD COLUMN "resolvido_em" TIMESTAMP(3);
ALTER TABLE "AvisoInterno" ADD COLUMN "situacoes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Domínio nas tabelas antigas: a ação passa a aceitar 'regra'; a regra aponta para uma versão, e só ela.
ALTER TABLE "Automacao" DROP CONSTRAINT "Automacao_acao_check";
ALTER TABLE "Automacao" ADD CONSTRAINT "Automacao_acao_check" CHECK ("acao" IN ('aviso_eventos', 'aviso_reposicao', 'regra'));
ALTER TABLE "Automacao" ADD CONSTRAINT "Automacao_regra_check" CHECK (("acao" = 'regra') = ("definicao_id" IS NOT NULL AND "definicao_versao" IS NOT NULL));
ALTER TABLE "AvisoInterno" ADD CONSTRAINT "AvisoInterno_prioridade_check" CHECK ("prioridade" IN ('normal', 'alta', 'critica'));

-- Uma automação por definição e fazenda; os avisos em aberto, que o agendador procura a cada passada.
CREATE UNIQUE INDEX "Automacao_cliente_id_definicao_id_empresa_id_key" ON "Automacao"("cliente_id", "definicao_id", "empresa_id");
CREATE INDEX "AvisoInterno_em_aberto_idx" ON "AvisoInterno"("cliente_id", "automacao_id") WHERE "resolvido_em" IS NULL;

-- CreateTable
CREATE TABLE "AutomacaoExecucao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "automacao_id" VARCHAR(64) NOT NULL,
    "versao" INTEGER,
    "resultado" VARCHAR(16) NOT NULL,
    "fatos" INTEGER NOT NULL DEFAULT 0,
    "encontradas" INTEGER NOT NULL DEFAULT 0,
    "avisos" INTEGER NOT NULL DEFAULT 0,
    "propostas" INTEGER NOT NULL DEFAULT 0,
    "duracao_ms" INTEGER NOT NULL DEFAULT 0,
    "erro" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomacaoExecucao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropostaAutomacao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "automacao_id" VARCHAR(64),
    "versao" INTEGER,
    "operacao" VARCHAR(80) NOT NULL,
    "titulo" VARCHAR(160) NOT NULL,
    "url" VARCHAR(255) NOT NULL,
    "corpo" JSONB NOT NULL,
    "fonte" VARCHAR(80) NOT NULL,
    "campos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'PENDENTE',
    "chave" VARCHAR(200) NOT NULL,
    "origem" VARCHAR(64) NOT NULL,
    "vence_em" TIMESTAMP(3) NOT NULL,
    "decidida_por" VARCHAR(64),
    "decidida_em" TIMESTAMP(3),
    "resultado" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropostaAutomacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvisoDaPessoa" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "aviso_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "lido_em" TIMESTAMP(3),
    "arquivado_em" TIMESTAMP(3),
    "adiado_ate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AvisoDaPessoa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreferenciaDeAviso" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "desligadas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "silencio_de" SMALLINT,
    "silencio_ate" SMALLINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PreferenciaDeAviso_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AutomacaoExecucao_cliente_id_automacao_id_createdAt_idx" ON "AutomacaoExecucao"("cliente_id", "automacao_id", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AutomacaoExecucao_cliente_id_id_key" ON "AutomacaoExecucao"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "PropostaAutomacao_cliente_id_empresa_id_situacao_createdAt_idx" ON "PropostaAutomacao"("cliente_id", "empresa_id", "situacao", "createdAt");

-- CreateIndex
CREATE INDEX "PropostaAutomacao_cliente_id_automacao_id_idx" ON "PropostaAutomacao"("cliente_id", "automacao_id");

-- CreateIndex
CREATE UNIQUE INDEX "PropostaAutomacao_cliente_id_id_key" ON "PropostaAutomacao"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PropostaAutomacao_cliente_id_chave_key" ON "PropostaAutomacao"("cliente_id", "chave");

-- CreateIndex
CREATE INDEX "AvisoDaPessoa_cliente_id_aviso_id_idx" ON "AvisoDaPessoa"("cliente_id", "aviso_id");

-- CreateIndex
CREATE UNIQUE INDEX "AvisoDaPessoa_cliente_id_id_key" ON "AvisoDaPessoa"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AvisoDaPessoa_cliente_id_usuario_id_aviso_id_key" ON "AvisoDaPessoa"("cliente_id", "usuario_id", "aviso_id");

-- CreateIndex
CREATE UNIQUE INDEX "PreferenciaDeAviso_cliente_id_id_key" ON "PreferenciaDeAviso"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PreferenciaDeAviso_cliente_id_usuario_id_key" ON "PreferenciaDeAviso"("cliente_id", "usuario_id");

-- AddForeignKey
ALTER TABLE "AutomacaoExecucao" ADD CONSTRAINT "AutomacaoExecucao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomacaoExecucao" ADD CONSTRAINT "AutomacaoExecucao_automacao_fkey" FOREIGN KEY ("cliente_id", "automacao_id") REFERENCES "Automacao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropostaAutomacao" ADD CONSTRAINT "PropostaAutomacao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropostaAutomacao" ADD CONSTRAINT "PropostaAutomacao_automacao_fkey" FOREIGN KEY ("cliente_id", "automacao_id") REFERENCES "Automacao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisoDaPessoa" ADD CONSTRAINT "AvisoDaPessoa_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisoDaPessoa" ADD CONSTRAINT "AvisoDaPessoa_aviso_fkey" FOREIGN KEY ("cliente_id", "aviso_id") REFERENCES "AvisoInterno"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreferenciaDeAviso" ADD CONSTRAINT "PreferenciaDeAviso_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Índices parciais: uma proposta em aberto por situação; o que o agendador procura a cada passada.
CREATE UNIQUE INDEX "PropostaAutomacao_em_aberto_key" ON "PropostaAutomacao"("cliente_id", "automacao_id", "origem") WHERE "situacao" IN ('PENDENTE', 'CONFIRMANDO');
CREATE INDEX "PropostaAutomacao_a_vencer_idx" ON "PropostaAutomacao"("vence_em") WHERE "situacao" = 'PENDENTE';

-- Domínio das tabelas novas: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "PropostaAutomacao" ADD CONSTRAINT "PropostaAutomacao_situacao_check" CHECK ("situacao" IN ('PENDENTE', 'CONFIRMANDO', 'CONFIRMADA', 'RECUSADA', 'VENCIDA', 'ENCERRADA'));
ALTER TABLE "PreferenciaDeAviso" ADD CONSTRAINT "PreferenciaDeAviso_silencio_check" CHECK (("silencio_de" IS NULL AND "silencio_ate" IS NULL) OR ("silencio_de" BETWEEN 0 AND 23 AND "silencio_ate" BETWEEN 0 AND 23 AND "silencio_de" <> "silencio_ate"));

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['AutomacaoExecucao', 'PropostaAutomacao', 'AvisoDaPessoa', 'PreferenciaDeAviso'];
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
VALUES (gen_random_uuid()::text, '8045e9cd056744d9b48a0aca719b23e5b0a5259147ead5e1260f5e1219abdb2f', now(),
        '20270125100000_automacoes_com_condicao', NULL, NULL, now(), 1);
COMMIT;
```

## 5. Depois, somente leitura

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,  -- 128
       count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)  AS ruins        -- 0
  FROM _prisma_migrations;
SELECT (SELECT count(*) FROM "Automacao") AS automacoes, (SELECT count(*) FROM "AvisoInterno") AS avisos; -- iguais ao §2
SELECT c.relname, c.relrowsecurity,                                                                -- 6 linhas, t, t, f
       has_table_privilege('maike_vercel', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS servidor,
       has_table_privilege('anon', c.oid, 'SELECT') AS anon
  FROM pg_class c WHERE c.oid IN ('"Definicao"'::regclass, '"DefinicaoVersao"'::regclass, '"AutomacaoExecucao"'::regclass,
       '"PropostaAutomacao"'::regclass, '"AvisoDaPessoa"'::regclass, '"PreferenciaDeAviso"'::regclass) ORDER BY 1;
SELECT count(*) FROM "Automacao" WHERE "definicao_id" IS NOT NULL OR "falhas" <> 0;                -- 0
```

Se `servidor` vier `f`, comparar com outra tabela (`'"ItemLixeira"'`). Hoje o servidor conecta como `postgres` e nada para; com a troca para `maike_vercel`, conceder antes.

Depois do merge: abrir o sino do chat e esperar uma rodada do agendador (5 minutos) sem erro no registro.

## 6. Volta

**Antes do merge:** nada a fazer. O código de hoje ignora o que é novo.

**Depois do merge:** o código anterior volta ao ar e o banco pode ficar como está. O código anterior não conhece a ação `regra`; se já houver alguma ligada, desligar antes, com a liberação do proprietário, porque muda dado:

```sql
SELECT count(*) FROM "Automacao" WHERE "acao" = 'regra' AND "ativo";  -- 0: nada a fazer
UPDATE "Automacao" SET "ativo" = false WHERE "acao" = 'regra';
```

**Desfazer o banco inteiro** só faz sentido se ninguém usou. **Perde** regras, versões, histórico, propostas e o que cada pessoa leu ou arquivou. Com a liberação do proprietário:

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $volta$
BEGIN
  IF EXISTS (SELECT 1 FROM "Automacao" WHERE "acao" = 'regra') OR EXISTS (SELECT 1 FROM "Definicao") THEN
    RAISE EXCEPTION 'há regra ou definição gravada: decidir com o proprietário antes de desfazer';
  END IF;
END $volta$;
DROP TABLE "PreferenciaDeAviso", "AvisoDaPessoa", "PropostaAutomacao", "AutomacaoExecucao", "DefinicaoVersao", "Definicao";
DROP INDEX "AvisoInterno_em_aberto_idx";
ALTER TABLE "AvisoInterno" DROP COLUMN "campos", DROP COLUMN "categoria", DROP COLUMN "dados", DROP COLUMN "destinatarios",
  DROP COLUMN "fonte", DROP COLUMN "prioridade", DROP COLUMN "registro_id", DROP COLUMN "registro_tipo",
  DROP COLUMN "resolvido_em", DROP COLUMN "situacoes";
ALTER TABLE "Automacao" DROP CONSTRAINT "Automacao_regra_check", DROP CONSTRAINT "Automacao_acao_check",
  DROP COLUMN "definicao_id", DROP COLUMN "definicao_versao", DROP COLUMN "falhas", DROP COLUMN "situacoes",
  ADD CONSTRAINT "Automacao_acao_check" CHECK ("acao" IN ('aviso_eventos', 'aviso_reposicao'));
COMMIT;
```

Os registros em `_prisma_migrations` ficam, e uma migração nova formaliza a volta.

## 7. Ensaio local

2026-12-22, PostgreSQL 16, nunca produção. Os blocos dos §2 a §6 foram extraídos deste arquivo e rodados como estão, só com o identificador do banco local no lugar do de produção, num banco com as 126 migrações anteriores, 3 automações e 20 mil avisos:

- aplicar: 0,04 s as definições e 0,1 s as automações; 128 no histórico, tabelas novas vazias, RLS ligado, sem acesso de `anon`;
- as linhas de `Automacao` e `AvisoInterno` ficaram idênticas (soma de conferência das colunas antigas, antes e depois);
- aplicar de novo: as duas recusadas pela guarda, sem mudar nada;
- `prisma migrate status` em dia e `prisma migrate diff` contra o `schema.prisma`: sem diferença;
- volta completa: recusada com uma definição gravada; sem ela, a estrutura do banco voltou a ser igual à de antes, linha por linha, e os dados também.

## 8. Registro

| Data | O quê |
|---|---|
| 2026-12-22 | Preparadas e ensaiadas só em PostgreSQL 16 local. Nada aplicado em produção |
