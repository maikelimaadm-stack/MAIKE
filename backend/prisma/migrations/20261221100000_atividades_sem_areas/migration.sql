-- ATIVIDADES — lançamento "Sem áreas" (o custo vai para um centro de custo) e máquina lançada sem horas.
-- Aplicar só com o GO escrito do proprietário (o runner pede a decisão exata). Decisão e relatório em docs/engineering/
-- (MAIKE-ATIVIDADES-SEM-AREAS-CONFIG-*-REPORT.md). O número da decisão fica FORA deste arquivo de propósito: renumerar a
-- decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS). A mudança é ADITIVA: nenhuma linha muda de
-- valor, nenhuma coluna antiga é removida nem renomeada, nenhuma tabela é criada ou apagada, nenhum DROP TABLE, nenhum
-- DML. Só é CONTRACT porque a allowlist EXPAND recusa, em tabela antiga, ALTER COLUMN, CHECK e FK para tabela antiga.
-- Nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): lock_timeout 5s e statement_timeout 120s locais à
--      transação, a trava consultiva do prisma migrate (72707369), o estado esperado (as 3 tabelas existem; as 2 colunas
--      novas e a FK nova não existem; os 2 CHECKs de hoje existem; as 3 leituras da máquina ainda são obrigatórias) e as
--      2 tabelas travadas em ACCESS EXCLUSIVE até o COMMIT. As linhas de hoje cumprem os CHECKs novos (toda linha de
--      apontamento tem etapa ou pasto + tipo, sem centro de custo; toda linha de máquina tem as 3 leituras com
--      final > inicial e uso = final − inicial): a guarda não precisa conferir conteúdo;
--   2. as instruções pinadas em tabela antiga:
--      - "ApontamentoAtividade": 2 colunas NOVAS e anuláveis, centro_custo_id e centro_custo_nome (o lançamento sem
--        áreas); a FK composta (cliente_id, empresa_id, centro_custo_id) para "CentroCusto", RESTRICT (o centro é da
--        mesma fazenda); o CHECK etapa OU avulso trocado: o avulso tem tipo e ou (pasto, sem centro) ou (centro, sem
--        pasto);
--      - "ApontamentoAtividadeMaquina": leitura_inicial, leitura_final e uso deixam de ser obrigatórias; o CHECK das
--        leituras trocado: ou sem nenhuma leitura (a máquina lançada sem horas) ou as 3, com final > inicial ≥ 0 e
--        uso = final − inicial;
--   3. o resto, pela allowlist EXPAND: o índice tenant-first, não único, do centro de custo.
--
-- Reversão operacional (não executada): apagar (excluir) antes os lançamentos sem área e as linhas de máquina sem
-- leitura; depois DROP do CHECK novo e recriar o antigo, DROP da FK, do índice e das 2 colunas; nas 3 leituras, SET NOT
-- NULL e recriar o CHECK antigo.

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
DECLARE
  n bigint;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '120s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."ApontamentoAtividade"') IS NULL OR to_regclass('public."ApontamentoAtividadeMaquina"') IS NULL
     OR to_regclass('public."CentroCusto"') IS NULL THEN
    RAISE EXCEPTION 'atividades_sem_areas: tabela ausente (apontamento, máquina ou centro de custo): schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'ApontamentoAtividade'
     AND column_name IN ('centro_custo_id', 'centro_custo_nome');
  IF n <> 0 THEN
    RAISE EXCEPTION 'atividades_sem_areas: colunas novas já presentes no apontamento; nada foi alterado';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public."ApontamentoAtividade"')
               AND conname = 'ApontamentoAtividade_cliente_id_empresa_id_centro_custo_id_fkey') THEN
    RAISE EXCEPTION 'atividades_sem_areas: FK nova já presente no apontamento; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM pg_constraint
   WHERE (conrelid = to_regclass('public."ApontamentoAtividade"') AND conname = 'ApontamentoAtividade_etapa_ou_avulso_check')
      OR (conrelid = to_regclass('public."ApontamentoAtividadeMaquina"') AND conname = 'ApontamentoAtividadeMaquina_leitura_check');
  IF n <> 2 THEN
    RAISE EXCEPTION 'atividades_sem_areas: os CHECKs de hoje (etapa ou avulso; leituras da máquina) não estão como esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = to_regclass('public."ApontamentoAtividadeMaquina"') AND a.attnum > 0 AND NOT a.attisdropped
     AND a.attname IN ('leitura_inicial', 'leitura_final', 'uso') AND a.attnotnull;
  IF n <> 3 THEN
    RAISE EXCEPTION 'atividades_sem_areas: as leituras da máquina já são anuláveis: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: ninguém grava lançamento nem máquina enquanto as colunas, a FK e os CHECKs mudam.
  LOCK TABLE public."ApontamentoAtividade", public."ApontamentoAtividadeMaquina" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable: o centro de custo do lançamento sem áreas (nome gravado junto).
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "centro_custo_id" VARCHAR(64);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "centro_custo_nome" VARCHAR(255);

-- AddForeignKey (composta pela fazenda: com a coluna nula o PostgreSQL não confere)
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_empresa_id_centro_custo_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "centro_custo_id") REFERENCES "CentroCusto"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CHECK: etapa OU (tipo + (pasto sem centro OU centro sem pasto)), com os nomes gravados junto.
ALTER TABLE "ApontamentoAtividade" DROP CONSTRAINT "ApontamentoAtividade_etapa_ou_avulso_check";
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_etapa_ou_avulso_check" CHECK ("processo_area_etapa_id" IS NOT NULL OR ("tipo_atividade_id" IS NOT NULL AND "tipo_atividade_nome" IS NOT NULL AND (("area_id" IS NOT NULL AND "area_nome" IS NOT NULL AND "centro_custo_id" IS NULL) OR ("area_id" IS NULL AND "area_nome" IS NULL AND "centro_custo_id" IS NOT NULL AND "centro_custo_nome" IS NOT NULL))));

-- AlterTable: a máquina pode ir sem horas (sem leituras).
ALTER TABLE "ApontamentoAtividadeMaquina" ALTER COLUMN "leitura_inicial" DROP NOT NULL;
ALTER TABLE "ApontamentoAtividadeMaquina" ALTER COLUMN "leitura_final" DROP NOT NULL;
ALTER TABLE "ApontamentoAtividadeMaquina" ALTER COLUMN "uso" DROP NOT NULL;

-- CHECK: sem nenhuma leitura OU as 3, com final > inicial ≥ 0 e uso = final − inicial.
ALTER TABLE "ApontamentoAtividadeMaquina" DROP CONSTRAINT "ApontamentoAtividadeMaquina_leitura_check";
ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_leitura_check" CHECK (("leitura_inicial" IS NULL AND "leitura_final" IS NULL AND "uso" IS NULL) OR ("leitura_inicial" IS NOT NULL AND "leitura_final" IS NOT NULL AND "leitura_inicial" >= 0 AND "leitura_final" > "leitura_inicial" AND "uso" = "leitura_final" - "leitura_inicial"));

-- CreateIndex (o resto, pela allowlist EXPAND)
CREATE INDEX "ApontamentoAtividade_cliente_id_centro_custo_id_idx" ON "ApontamentoAtividade"("cliente_id", "centro_custo_id");
