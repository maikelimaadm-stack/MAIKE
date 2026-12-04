-- MAIKE-COCHO (fatia 2, contas) — a posição do rebanho (o grupo: pasto × categoria) passa a guardar o fator de
-- consumo: quanto o grupo come em relação ao esperado da formulação, aprendido no fechamento de cada ciclo do cocho e
-- levado junto com o gado. Decisão, contrato e relatório em docs/engineering/. O número da decisão fica FORA deste
-- arquivo de propósito: renumerar a decisão nunca muda o checksum aplicado.
--
-- EXPAND-ONLY: nenhuma tabela antiga perde ou muda coluna; nenhuma linha muda de valor.
--   "PosicaoRebanho" — "fator_consumo" (DECIMAL(6,4)), ANULÁVEL, sem DEFAULT (nulo = 1,00 e "ainda não aprendeu").
-- Nenhum DROP, RENAME, ALTER COLUMN, CHECK, NOT NULL em coluna existente ou DML.
--
-- Reversão operacional (não executada em produção): DROP da coluna.

-- AlterTable
ALTER TABLE "PosicaoRebanho" ADD COLUMN     "fator_consumo" DECIMAL(6,4);
