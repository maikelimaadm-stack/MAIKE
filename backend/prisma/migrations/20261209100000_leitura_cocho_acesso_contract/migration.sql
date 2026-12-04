-- MAIKE-COCHO, fatia 5b — sai a coluna "acesso" da leitura de cocho. Desde a fatia 5 (leitura como ajuste) o app não
-- pergunta nem manda mais o acesso; o servidor novo aceita e ignora o campo vindo de app antigo ou da fila do aparelho
-- e não o devolve mais. Decisão, relatório e runbook em docs/engineering/ (MAIKE-COCHO-FATIA5-D441-REPORT.md e
-- MAIKE-LEITURA-COCHO-ACESSO-CONTRACT-*.md). O número da decisão fica FORA deste arquivo de propósito: renumerar a
-- decisão nunca muda o checksum aplicado.
--
-- MODO CONTRACT (exceção fechada à D-PROD-72 item 3 e à D-PROD-107 R7, como as anteriores). O classificador do premerge
-- só a aceita pela entrada fechada de MIGRATIONS_CONTRACT_APROVADAS: guarda DO com hash pinado como PRIMEIRA instrução,
-- depois exatamente as 2 instruções abaixo, nesta ordem e com texto pinado. Sem DROP TABLE e sem resto: nada é criado.
--
-- O que muda, na ordem:
--  1. "LEITURACOCHO" perde o CHECK do acesso ("LEITURACOCHO_acesso_check", BOM | RUIM), escrito à parte para que nada
--     saia sem estar no texto (o DROP COLUMN o levaria junto);
--  2. "LEITURACOCHO" perde a coluna "acesso" (VARCHAR(8) NOT NULL). O valor gravado em cada leitura se perde; escore,
--     estrutura, a sobra e o resto da linha não mudam. Nenhuma outra tabela é tocada.
--
-- A guarda (falha fechada; qualquer recusa desfaz TUDO, nada é aplicado):
--  - lock_timeout 5s e statement_timeout 300s locais à transação; pg_advisory_xact_lock(72707369), a mesma trava do
--    prisma migrate;
--  - a tabela existe, a coluna "acesso" existe e o CHECK dela existe com o nome pinado;
--  - recusa se alguma função ou procedure de schema não-sistema cita "LEITURACOCHO" pelo nome físico (o texto dela
--    poderia citar a coluna que sai e quebraria depois);
--  - LOCK de "LEITURACOCHO" em ACCESS EXCLUSIVE antes de remover.
-- A guarda NÃO depende de a tabela estar vazia: com leituras gravadas, só o acesso delas se perde (o runbook anota a
-- contagem antes). Visão, regra ou objeto de fora que dependa da coluna faz o DROP falhar (sem CASCADE) e desfaz tudo.
--
-- Ordem da release: o servidor novo não lê nem grava a coluna; o servidor antigo grava "acesso" (NOT NULL) na criação
-- da leitura e o lê na listagem — esta migration entra logo antes do merge da PR, pelo runbook
-- (MAIKE-LEITURA-COCHO-ACESSO-CONTRACT-RUNBOOK-RELEASE.md), e a janela entre os dois fica no runbook.
--
-- Reversão: não há reversão automática. A coluna volta numa migration nova (VARCHAR(8) com DEFAULT 'BOM' e o CHECK),
-- junto com o servidor antigo; os valores gravados só voltam do backup anotado no runbook.

-- 1. Guarda (PRIMEIRA instrução; hash pinado em MIGRATIONS_CONTRACT_APROVADAS).
DO $$
DECLARE
  n bigint;
  rotinas text;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '300s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."LEITURACOCHO"') IS NULL THEN
    RAISE EXCEPTION 'leitura_cocho_acesso: tabela das leituras de cocho ausente: schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = to_regclass('public."LEITURACOCHO"') AND a.attname = 'acesso' AND a.attnum > 0 AND NOT a.attisdropped;
  IF n <> 1 THEN
    RAISE EXCEPTION 'leitura_cocho_acesso: LEITURACOCHO não tem a coluna acesso: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = to_regclass('public."LEITURACOCHO"') AND c.conname = 'LEITURACOCHO_acesso_check' AND c.contype = 'c') THEN
    RAISE EXCEPTION 'leitura_cocho_acesso: o CHECK do acesso não existe com o nome esperado; nada foi alterado';
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO rotinas
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema') AND ns.nspname NOT LIKE 'pg\_%'
     AND p.prosrc ~ '"LEITURACOCHO"';
  IF rotinas IS NOT NULL THEN
    RAISE EXCEPTION 'leitura_cocho_acesso: função ou procedure cita a tabela das leituras de cocho (%): quebraria depois; nada foi alterado', rotinas;
  END IF;

  LOCK TABLE public."LEITURACOCHO" IN ACCESS EXCLUSIVE MODE;
END $$;

-- 2. O CHECK e a coluna do acesso (sem CASCADE e sem IF EXISTS).
ALTER TABLE "LEITURACOCHO" DROP CONSTRAINT "LEITURACOCHO_acesso_check";
ALTER TABLE "LEITURACOCHO" DROP COLUMN "acesso";
