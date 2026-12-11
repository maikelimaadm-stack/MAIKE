-- ESTOQUE-CUSTO-CASAS — o custo unitário do estoque passa de 4 para 8 casas, para o total digitado na entrada ser
-- gravado exato (ex.: 1.000,00 por 3 kg = 333,33333333/kg, e 3 × 333,33333333 volta a 1.000,0000 no total da linha).
-- GO do proprietário em 11/12/2026 ("Pode mudar o banco"). Decisão, relatório e runbook em docs/engineering/
-- (MAIKE-CUSTO-CASAS-*-REPORT.md). O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca
-- muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS). A mudança só ALARGA: DECIMAL(14,4) vira
-- DECIMAL(18,8) — os mesmos 10 dígitos inteiros e mais 4 casas. Todo valor gravado cabe igual no tipo novo; nenhuma linha
-- muda de valor, nenhuma coluna sai, muda de nome ou de obrigatoriedade, nenhuma tabela é criada ou apagada, nenhum DML.
-- Só é CONTRACT porque a allowlist EXPAND recusa ALTER COLUMN em tabela antiga. Nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): lock_timeout 5s e statement_timeout 300s locais à
--      transação, a trava consultiva do prisma migrate (72707369), o estado esperado (as 7 tabelas existem e as 10
--      colunas ainda são DECIMAL(14,4)) e as 7 tabelas travadas em ACCESS EXCLUSIVE até o COMMIT;
--   2. as 10 instruções pinadas, uma por coluna de custo unitário do estoque:
--      - a linha da entrada: custo na unidade digitada e custo por kg (ou L) do estoque;
--      - a camada (lote) do estoque;
--      - o movimento: valor unitário e custo médio antes e depois;
--      - a linha da saída manual e a do ajuste;
--      - a fatia consumida da compra/venda e a do abastecimento.
--
-- Reversão operacional (não executada): numa migration nova, de volta a DECIMAL(14,4) (arredonda as casas além da
-- quarta, como o servidor antigo fazia).

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
DECLARE
  n bigint;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '300s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."EntradaEstoqueItem"') IS NULL OR to_regclass('public."EstoqueLoteNota"') IS NULL
     OR to_regclass('public."MovimentacaoEstoque"') IS NULL OR to_regclass('public."SaidaEstoqueItem"') IS NULL
     OR to_regclass('public."AjusteEstoqueItem"') IS NULL OR to_regclass('public."OperacaoFinanceiraConsumoLote"') IS NULL
     OR to_regclass('public."AbastecimentoBemConsumoLote"') IS NULL THEN
    RAISE EXCEPTION 'estoque_custo_oito_casas: tabela do estoque ausente: schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public' AND data_type = 'numeric' AND numeric_precision = 14 AND numeric_scale = 4
     AND ((table_name = 'EntradaEstoqueItem' AND column_name IN ('custo_unitario', 'custo_kg'))
       OR (table_name = 'EstoqueLoteNota' AND column_name = 'custo_unitario')
       OR (table_name = 'MovimentacaoEstoque' AND column_name IN ('valor_unitario', 'custo_medio_antes', 'custo_medio_depois'))
       OR (table_name = 'SaidaEstoqueItem' AND column_name = 'custo_unitario')
       OR (table_name = 'AjusteEstoqueItem' AND column_name = 'custo_unitario')
       OR (table_name = 'OperacaoFinanceiraConsumoLote' AND column_name = 'custo_unitario')
       OR (table_name = 'AbastecimentoBemConsumoLote' AND column_name = 'custo_unitario'));
  IF n <> 10 THEN
    RAISE EXCEPTION 'estoque_custo_oito_casas: as 10 colunas de custo não estão todas em DECIMAL(14,4): migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: ninguém grava estoque enquanto os tipos mudam.
  LOCK TABLE public."EntradaEstoqueItem", public."EstoqueLoteNota", public."MovimentacaoEstoque", public."SaidaEstoqueItem",
    public."AjusteEstoqueItem", public."OperacaoFinanceiraConsumoLote", public."AbastecimentoBemConsumoLote" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable (só alarga: DECIMAL(14,4) → DECIMAL(18,8))
ALTER TABLE "EntradaEstoqueItem" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8);
ALTER TABLE "EntradaEstoqueItem" ALTER COLUMN "custo_kg" SET DATA TYPE DECIMAL(18,8);
ALTER TABLE "EstoqueLoteNota" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8);
ALTER TABLE "MovimentacaoEstoque" ALTER COLUMN "valor_unitario" SET DATA TYPE DECIMAL(18,8);
ALTER TABLE "MovimentacaoEstoque" ALTER COLUMN "custo_medio_antes" SET DATA TYPE DECIMAL(18,8);
ALTER TABLE "MovimentacaoEstoque" ALTER COLUMN "custo_medio_depois" SET DATA TYPE DECIMAL(18,8);
ALTER TABLE "SaidaEstoqueItem" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8);
ALTER TABLE "AjusteEstoqueItem" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8);
ALTER TABLE "OperacaoFinanceiraConsumoLote" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8);
ALTER TABLE "AbastecimentoBemConsumoLote" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8);
