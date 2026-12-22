-- MAIKE-ESTOQUE-FINANCEIRO-LOTE-NA-LINHA — lote do fabricante e validade na linha de mercadoria do lançamento da
-- Central (compra), como já são na linha da entrada manual do Estoque: o rascunho guarda o lote e a confirmação usa o
-- da linha quando o corpo não traz outro.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - "OperacaoFinanceiraItem".lote_fabricante VARCHAR(64) e "OperacaoFinanceiraItem".data_validade DATE, anuláveis,
--     sem DEFAULT (os mesmos tipos de "EntradaEstoqueItem"). Nulo = sem lote na linha (documentos anteriores e
--     serviços); o lote continua podendo vir na confirmação, como antes.
-- Nenhuma tabela nova, nenhum índice, CHECK, UNIQUE, FK, DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha muda.
--
-- Reversão operacional (não executada em produção): ALTER TABLE … DROP COLUMN das 2 colunas.

-- AddColumn
ALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "lote_fabricante" VARCHAR(64);
ALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "data_validade" DATE;
