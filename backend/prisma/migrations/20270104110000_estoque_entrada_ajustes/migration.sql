-- MAIKE-ESTOQUE-ENTRADA-AJUSTES — desconto e acréscimo na entrada do Estoque, com as mesmas regras da compra na Central
-- de Lançamentos: por linha (em valor ou em percentual sobre o bruto da linha) e gerais da entrada (em valor ou em
-- percentual sobre a soma dos subtotais), rateados entre as linhas pelo subtotal. O custo da camada passa a ser
-- (líquido + despesas) ÷ quantidade de estoque.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - 6 colunas anuláveis, sem DEFAULT, em "EntradaEstoqueItem": desconto_tipo, desconto_informado, valor_desconto,
--     acrescimo_tipo, acrescimo_informado, valor_acrescimo (o valor é o da linha + a parte do geral).
--   - 6 colunas anuláveis, sem DEFAULT, em "EntradaEstoque": desconto_geral_tipo, desconto_geral_informado,
--     valor_desconto_geral, acrescimo_geral_tipo, acrescimo_geral_informado, valor_acrescimo_geral.
--   - nulo = nenhum ajuste, como todas as linhas e entradas gravadas até hoje.
--   - sem CHECK: a prova EXPAND recusa CHECK em tabela antiga; o domínio (tipo VALOR | PERCENTUAL, tipo e informado
--     juntos, percentual de 0 a 100, valores não negativos, líquido > 0) é conferido pela API antes de gravar.
-- Nenhuma tabela nova, nenhum índice, CHECK, DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP das 12 colunas (só sem entrada com desconto ou acréscimo
-- gravado).

-- AddColumn
ALTER TABLE "EntradaEstoqueItem" ADD COLUMN "desconto_tipo" VARCHAR(12);
ALTER TABLE "EntradaEstoqueItem" ADD COLUMN "desconto_informado" DECIMAL(18,6);
ALTER TABLE "EntradaEstoqueItem" ADD COLUMN "valor_desconto" DECIMAL(18,4);
ALTER TABLE "EntradaEstoqueItem" ADD COLUMN "acrescimo_tipo" VARCHAR(12);
ALTER TABLE "EntradaEstoqueItem" ADD COLUMN "acrescimo_informado" DECIMAL(18,6);
ALTER TABLE "EntradaEstoqueItem" ADD COLUMN "valor_acrescimo" DECIMAL(18,4);

-- AddColumn
ALTER TABLE "EntradaEstoque" ADD COLUMN "desconto_geral_tipo" VARCHAR(12);
ALTER TABLE "EntradaEstoque" ADD COLUMN "desconto_geral_informado" DECIMAL(18,6);
ALTER TABLE "EntradaEstoque" ADD COLUMN "valor_desconto_geral" DECIMAL(18,4);
ALTER TABLE "EntradaEstoque" ADD COLUMN "acrescimo_geral_tipo" VARCHAR(12);
ALTER TABLE "EntradaEstoque" ADD COLUMN "acrescimo_geral_informado" DECIMAL(18,6);
ALTER TABLE "EntradaEstoque" ADD COLUMN "valor_acrescimo_geral" DECIMAL(18,4);
