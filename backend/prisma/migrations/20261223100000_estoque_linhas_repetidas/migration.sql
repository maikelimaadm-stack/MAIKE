-- ESTOQUE-LINHAS-REPETIDAS — o mesmo produto no mesmo depósito pode vir em várias linhas da mesma entrada ou da mesma
-- saída (lotes, validades ou custos diferentes). Cada linha continua identificada pela ordem (as chaves
-- EntradaEstoqueItem_linha_key e SaidaEstoqueItem_linha_key ficam) e vira o seu próprio movimento; nada é somado.
-- Aplicar só com o GO escrito do proprietário. Decisão e relatório em docs/engineering/ (MAIKE-ESTOQUE-LINHAS-REPETIDAS-
-- *-REPORT.md). O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS). A mudança só AFROUXA: saem 2 índices únicos
-- que recusavam a repetição. Nenhuma coluna, tabela, constraint ou linha muda, nenhum DML. O índice do ajuste
-- (AjusteEstoqueItem_par_key) fica. Só é CONTRACT porque a allowlist EXPAND recusa DROP INDEX em tabela antiga. Nesta
-- ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): lock_timeout 5s e statement_timeout 300s locais à
--      transação, a trava consultiva do prisma migrate (72707369), o estado esperado (as 2 tabelas e os 2 índices
--      existem) e as 2 tabelas travadas em ACCESS EXCLUSIVE até o COMMIT;
--   2. as 2 instruções pinadas: o índice parcial da linha vigente da entrada e o índice do par da saída.
--
-- Reversão operacional (não executada): numa migration nova, recriar os 2 índices — só funciona se nenhuma entrada ou
-- saída tiver gravado o mesmo produto no mesmo depósito em duas linhas.

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '300s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."EntradaEstoqueItem"') IS NULL OR to_regclass('public."SaidaEstoqueItem"') IS NULL THEN
    RAISE EXCEPTION 'estoque_linhas_repetidas: tabela do estoque ausente: schema fora do esperado; nada foi alterado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'EntradaEstoqueItem' AND indexname = 'EntradaEstoqueItem_par_vigente_key')
     OR NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'SaidaEstoqueItem' AND indexname = 'SaidaEstoqueItem_par_key') THEN
    RAISE EXCEPTION 'estoque_linhas_repetidas: os 2 índices do par não existem: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: ninguém grava entrada ou saída enquanto os índices saem.
  LOCK TABLE public."EntradaEstoqueItem", public."SaidaEstoqueItem" IN ACCESS EXCLUSIVE MODE;
END $$;

-- DropIndex (só afrouxa: o mesmo produto no mesmo depósito em várias linhas)
DROP INDEX "EntradaEstoqueItem_par_vigente_key";
DROP INDEX "SaidaEstoqueItem_par_key";
