-- MAIKE-REBANHO-PASTO-CATEGORIA, etapa 3D — as colunas da entrada de animais ganham os nomes do plano (seção 1.1):
-- "numero_lote" vira "numero_entrada", "motivo_entrada" vira "tipo" e "area_entrada_id"/"area_entrada_nome" viram
-- "area_destino_id"/"area_destino_nome". Plano, decisão, relatório e runbook em docs/engineering/
-- (REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md e REBANHO-ETAPA3D-*.md). O número da decisão fica FORA deste arquivo de
-- propósito: renumerar a decisão nunca muda o checksum aplicado.
--
-- MODO CONTRACT (exceção fechada à D-PROD-72 item 3 e à D-PROD-107 R7, como as anteriores). O classificador do premerge
-- só a aceita pela entrada fechada de MIGRATIONS_CONTRACT_APROVADAS: guarda DO com hash pinado como PRIMEIRA instrução,
-- depois exatamente as 6 instruções abaixo, nesta ordem e com texto pinado. Sem DROP e sem resto: NADA é apagado e
-- nenhum valor muda — só o nome de 4 colunas, de 1 índice único e de 1 FK.
--
-- O que muda, na ordem:
--  1. "CADANIMAIS"."numero_lote" → "numero_entrada" (mesmo valor; a unique [cliente_id, numero_entrada] continua a
--     mesma, só com o nome novo: "CADANIMAIS_cliente_id_numero_entrada_key");
--  2. "CADANIMAIS"."motivo_entrada" → "tipo";
--  3. "CADANIMAIS"."area_entrada_id" → "area_destino_id" e "area_entrada_nome" → "area_destino_nome" (a FK para a área
--     continua a mesma, só com o nome novo: "CADANIMAIS_cliente_id_area_destino_id_fkey").
-- Os nomes novos do índice e da FK seguem a convenção do Prisma (tabela_colunas_key / tabela_colunas_fkey).
--
-- A guarda (falha fechada; qualquer recusa desfaz TUDO, nada é aplicado):
--  - lock_timeout 5s e statement_timeout 300s locais à transação; pg_advisory_xact_lock(72707369), a mesma trava do
--    prisma migrate;
--  - a tabela existe, as 4 colunas de nome antigo existem e nenhuma das 4 de nome novo existe;
--  - o índice único e a FK existem com os nomes antigos pinados, e os nomes novos estão livres;
--  - recusa se alguma função ou procedure de schema não-sistema cita "CADANIMAIS" pelo nome físico (o texto dela
--    citaria a coluna antiga e quebraria depois); visão e regra acompanham o RENAME sozinhas (guardam a coluna pelo
--    número, não pelo nome);
--  - LOCK de "CADANIMAIS" em ACCESS EXCLUSIVE antes de renomear.
--
-- Ordem da release: o servidor novo lê e grava só os nomes novos no banco; o servidor antigo lê e grava os nomes antigos
-- — esta migration entra logo antes do merge da PR, pelo runbook (REBANHO-ETAPA3D-RUNBOOK-RELEASE.md), e a janela entre
-- os dois fica no runbook. A API continua aceitando e devolvendo os nomes antigos (janela de compatibilidade do app).
--
-- Reversão: os mesmos RENAME ao contrário (nenhum dado foi apagado), numa migration nova, junto com o servidor antigo.

-- 1. Guarda (PRIMEIRA instrução; hash pinado em MIGRATIONS_CONTRACT_APROVADAS).
DO $$
DECLARE
  antigas constant text[] := ARRAY['numero_lote', 'motivo_entrada', 'area_entrada_id', 'area_entrada_nome'];
  novas constant text[] := ARRAY['numero_entrada', 'tipo', 'area_destino_id', 'area_destino_nome'];
  n bigint;
  rotinas text;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '300s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."CADANIMAIS"') IS NULL THEN
    RAISE EXCEPTION 'cadanimais_renomes: tabela das entradas ausente: schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = to_regclass('public."CADANIMAIS"') AND a.attname = ANY (antigas) AND a.attnum > 0 AND NOT a.attisdropped;
  IF n <> 4 THEN
    RAISE EXCEPTION 'cadanimais_renomes: CADANIMAIS tem % das 4 colunas de nome antigo: migration já aplicada ou schema fora do esperado; nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = to_regclass('public."CADANIMAIS"') AND a.attname = ANY (novas) AND a.attnum > 0 AND NOT a.attisdropped;
  IF n <> 0 THEN
    RAISE EXCEPTION 'cadanimais_renomes: CADANIMAIS já tem % das 4 colunas de nome novo: schema fora do esperado; nada foi alterado', n;
  END IF;
  IF to_regclass('public."CADANIMAIS_cliente_id_numero_lote_key"') IS NULL
     OR to_regclass('public."CADANIMAIS_cliente_id_numero_entrada_key"') IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = to_regclass('public."CADANIMAIS"') AND c.conname = 'CADANIMAIS_cliente_id_area_entrada_id_fkey')
     OR EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conname = 'CADANIMAIS_cliente_id_area_destino_id_fkey') THEN
    RAISE EXCEPTION 'cadanimais_renomes: o índice único do número ou a FK da área não existem com o nome antigo, ou o nome novo já está em uso; nada foi alterado';
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO rotinas
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema') AND ns.nspname NOT LIKE 'pg\_%'
     AND p.prosrc ~ '"CADANIMAIS"';
  IF rotinas IS NOT NULL THEN
    RAISE EXCEPTION 'cadanimais_renomes: função ou procedure cita a tabela das entradas (%): quebraria depois; nada foi alterado', rotinas;
  END IF;

  LOCK TABLE public."CADANIMAIS" IN ACCESS EXCLUSIVE MODE;
END $$;

-- 2. As 4 colunas (sem CASCADE e sem IF EXISTS; o valor de cada linha não muda).
ALTER TABLE "CADANIMAIS" RENAME COLUMN "numero_lote" TO "numero_entrada";
ALTER TABLE "CADANIMAIS" RENAME COLUMN "motivo_entrada" TO "tipo";
ALTER TABLE "CADANIMAIS" RENAME COLUMN "area_entrada_id" TO "area_destino_id";
ALTER TABLE "CADANIMAIS" RENAME COLUMN "area_entrada_nome" TO "area_destino_nome";

-- 3. O índice único do número e a FK da área, com o nome que o Prisma dá às colunas novas.
ALTER INDEX "CADANIMAIS_cliente_id_numero_lote_key" RENAME TO "CADANIMAIS_cliente_id_numero_entrada_key";
ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "CADANIMAIS_cliente_id_area_entrada_id_fkey" TO "CADANIMAIS_cliente_id_area_destino_id_fkey";
