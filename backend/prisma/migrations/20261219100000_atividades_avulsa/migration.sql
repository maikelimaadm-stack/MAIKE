-- ATIVIDADES-G1 — lançamento AVULSO (sem planejamento) em "ApontamentoAtividade".
-- GO do proprietário em 11/12/2026 ("Pode aplicar"). Decisão, relatório e runbook em docs/engineering/
-- (MAIKE-ATIVIDADES-CONFIG-*-REPORT.md e MAIKE-ATIVIDADES-AVULSA-CONTRACT-RUNBOOK-RELEASE.md). O número da decisão fica
-- FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS). A mudança é ADITIVA: nenhuma linha muda de
-- valor, nenhuma coluna antiga é removida nem renomeada, nenhuma tabela é criada ou apagada, nenhum DROP, nenhum DML. Só é
-- CONTRACT porque a allowlist EXPAND recusa, em tabela antiga, ALTER COLUMN, CHECK e FK para tabela antiga (o mesmo
-- caminho da D-PROD-216 e da D-PROD-265). Nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): lock_timeout 5s e statement_timeout 120s locais à
--      transação, a trava consultiva do prisma migrate (72707369), o estado esperado (as 3 tabelas existem; a etapa e a
--      quantidade ainda são obrigatórias; as 4 colunas, as 2 FKs e o CHECK novos não existem) e "ApontamentoAtividade"
--      travada em ACCESS EXCLUSIVE até o COMMIT. Toda linha antiga tem a etapa (NOT NULL até aqui), então nenhuma viola
--      o CHECK: a guarda não precisa conferir conteúdo;
--   2. as instruções pinadas em tabela antiga:
--      - "processo_area_etapa_id" deixa de ser obrigatória: o lançamento do planejamento continua com a etapa; o
--        avulso não tem;
--      - "quantidade" deixa de ser obrigatória: nula = não informada (conta como 0 no que foi feito);
--      - 4 colunas NOVAS e anuláveis: area_id/area_nome (o pasto) e tipo_atividade_id/tipo_atividade_nome (o tipo).
--        Só o avulso as preenche; as linhas antigas ficam nulas;
--      - FKs compostas (cliente_id, …) para AreaPastagem e TipoAtividade, RESTRICT;
--      - CHECK: todo apontamento tem ETAPA ou (PASTO + TIPO). Nunca os dois vazios.
--   3. o resto, pela allowlist EXPAND: os 2 índices tenant-first, não únicos.
--
-- Reversão operacional (não executada): apagar as linhas avulsas antes (processo_area_etapa_id IS NULL), depois DROP
-- do CHECK, das FKs e das 4 colunas, e SET NOT NULL na processo_area_etapa_id; na "quantidade", preencher as nulas
-- (ex.: 0) antes do SET NOT NULL.

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
DECLARE
  n bigint;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '120s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."ApontamentoAtividade"') IS NULL OR to_regclass('public."AreaPastagem"') IS NULL
     OR to_regclass('public."TipoAtividade"') IS NULL THEN
    RAISE EXCEPTION 'atividades_avulsa: tabela ausente (apontamento, área ou tipo): schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = to_regclass('public."ApontamentoAtividade"') AND a.attnum > 0 AND NOT a.attisdropped
     AND a.attname IN ('processo_area_etapa_id', 'quantidade') AND a.attnotnull;
  IF n <> 2 THEN
    RAISE EXCEPTION 'atividades_avulsa: a etapa ou a quantidade do apontamento já é anulável: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'ApontamentoAtividade'
     AND column_name IN ('area_id', 'area_nome', 'tipo_atividade_id', 'tipo_atividade_nome');
  IF n <> 0 THEN
    RAISE EXCEPTION 'atividades_avulsa: colunas novas já presentes no apontamento; nada foi alterado';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public."ApontamentoAtividade"')
               AND conname IN ('ApontamentoAtividade_cliente_id_area_id_fkey',
                               'ApontamentoAtividade_cliente_id_tipo_atividade_id_fkey',
                               'ApontamentoAtividade_etapa_ou_avulso_check')) THEN
    RAISE EXCEPTION 'atividades_avulsa: FK ou CHECK novos já presentes no apontamento; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: ninguém grava lançamento enquanto as colunas, as FKs e o CHECK entram.
  LOCK TABLE public."ApontamentoAtividade" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable
ALTER TABLE "ApontamentoAtividade" ALTER COLUMN "processo_area_etapa_id" DROP NOT NULL;
ALTER TABLE "ApontamentoAtividade" ALTER COLUMN "quantidade" DROP NOT NULL;
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "area_id" VARCHAR(64);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "area_nome" VARCHAR(255);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "tipo_atividade_id" VARCHAR(64);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "tipo_atividade_nome" VARCHAR(255);

-- AddForeignKey (compostas: com a coluna nula o PostgreSQL não confere; o avulso sempre preenche os dois pares)
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_area_id_fkey" FOREIGN KEY ("cliente_id", "area_id") REFERENCES "AreaPastagem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_tipo_atividade_id_fkey" FOREIGN KEY ("cliente_id", "tipo_atividade_id") REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CHECK: etapa OU (pasto + tipo), com os nomes gravados junto.
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_etapa_ou_avulso_check" CHECK ("processo_area_etapa_id" IS NOT NULL OR ("area_id" IS NOT NULL AND "area_nome" IS NOT NULL AND "tipo_atividade_id" IS NOT NULL AND "tipo_atividade_nome" IS NOT NULL));

-- CreateIndex (o resto, pela allowlist EXPAND)
CREATE INDEX "ApontamentoAtividade_cliente_id_area_id_idx" ON "ApontamentoAtividade"("cliente_id", "area_id");
CREATE INDEX "ApontamentoAtividade_cliente_id_tipo_atividade_id_idx" ON "ApontamentoAtividade"("cliente_id", "tipo_atividade_id");
