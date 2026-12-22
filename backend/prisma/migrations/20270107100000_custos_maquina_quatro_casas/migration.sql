-- CUSTOS-MAQUINA-CASAS — os três custos de máquina passam de 2 para 4 casas, para a moeda de três casas (dinar) caber
-- inteira: o custo da manutenção no diário da máquina e a mão de obra e o terceiro da manutenção do bem. Decisão e
-- relatório em docs/engineering/ (contas exatas da fase 3). O número da decisão fica FORA deste arquivo de propósito:
-- renumerar a decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS). A mudança só ALARGA: DECIMAL(14,2) vira
-- DECIMAL(16,4) — os mesmos 12 dígitos inteiros e mais 2 casas. Todo valor gravado cabe igual no tipo novo; nenhuma linha
-- muda de valor, nenhuma coluna sai, muda de nome ou de obrigatoriedade, nenhuma tabela é criada ou apagada, nenhum DML.
-- Só é CONTRACT porque a allowlist EXPAND recusa ALTER COLUMN em tabela antiga. Nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): lock_timeout 5s e statement_timeout 300s locais à
--      transação, a trava consultiva do prisma migrate (72707369), o estado esperado (as 2 tabelas existem e as 3
--      colunas ainda são DECIMAL(14,2)) e as 2 tabelas travadas em ACCESS EXCLUSIVE até o COMMIT;
--   2. as 3 instruções pinadas, uma por coluna.
--
-- Reversão operacional (não executada): numa migration nova, de volta a DECIMAL(14,2) (arredonda as casas além da
-- segunda, como o servidor antigo exigia).

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
DECLARE
  n bigint;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '300s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."DiarioMaquina"') IS NULL OR to_regclass('public."ManutencaoBem"') IS NULL THEN
    RAISE EXCEPTION 'custos_maquina_quatro_casas: tabela da máquina ausente: schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public' AND data_type = 'numeric' AND numeric_precision = 14 AND numeric_scale = 2
     AND ((table_name = 'DiarioMaquina' AND column_name = 'custo')
       OR (table_name = 'ManutencaoBem' AND column_name IN ('valor_mao_de_obra', 'valor_terceiro')));
  IF n <> 3 THEN
    RAISE EXCEPTION 'custos_maquina_quatro_casas: as 3 colunas de custo não estão todas em DECIMAL(14,2): migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: ninguém grava custo de máquina enquanto os tipos mudam.
  LOCK TABLE public."DiarioMaquina", public."ManutencaoBem" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable (só alarga: DECIMAL(14,2) → DECIMAL(16,4))
ALTER TABLE "DiarioMaquina" ALTER COLUMN "custo" SET DATA TYPE DECIMAL(16,4);
ALTER TABLE "ManutencaoBem" ALTER COLUMN "valor_mao_de_obra" SET DATA TYPE DECIMAL(16,4);
ALTER TABLE "ManutencaoBem" ALTER COLUMN "valor_terceiro" SET DATA TYPE DECIMAL(16,4);
