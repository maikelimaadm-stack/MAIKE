-- MAIKE-ESTOQUE-FINANCEIRO-VINCULOS — vínculo persistente entre o documento do Estoque (entrada e saída manual) e o
-- lançamento da Central de Lançamentos, para a mesma compra (ou venda) nunca mexer no estoque duas vezes; documento
-- na saída manual; chave normalizada do documento (espaços, pontuação e zeros à esquerda fora) para o aviso de
-- documentos semelhantes.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - "OperacaoFinanceira".efeito_estoque (GERA | VINCULADO | NENHUM), anulável, sem DEFAULT. Nulo = documento
--     anterior: a API lê nulo com mercadoria como GERA (o lançamento movimentou o estoque, como sempre fez) e sem
--     mercadoria como NENHUM. Nenhuma linha existente é tocada (sem DML).
--   - "EntradaEstoque".operacao_financeira_id e "SaidaEstoque".operacao_financeira_id, anuláveis: o lançamento da
--     Central ligado ao documento do Estoque. Sem FK (a prova EXPAND recusa FK entre duas tabelas antigas); a API
--     confere tenant, fazenda, parceiro, situação e "um vínculo por documento" sob trava, na mesma transação.
--   - "SaidaEstoque".documento_numero (como na entrada) e "documento_chave" na entrada e na saída (a chave
--     normalizada); nulo nos registros antigos (a API cai no número quando a chave falta).
--   - 4 índices NÃO únicos, tenant-first: (cliente_id, empresa_id, documento_chave) e (cliente_id,
--     operacao_financeira_id) em cada tabela. Sem UNIQUE: a prova EXPAND recusa UNIQUE em tabela antiga; a
--     unicidade do vínculo é da API, sob a trava do lançamento.
--   - sem CHECK: a prova EXPAND recusa CHECK em tabela antiga; o domínio de efeito_estoque é conferido pela API.
-- Nenhuma tabela nova, nenhum CHECK, UNIQUE, FK, DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP dos 4 índices e das 6 colunas (só sem vínculo, documento de
-- saída ou efeito gravado que se queira manter).

-- AddColumn
ALTER TABLE "OperacaoFinanceira" ADD COLUMN "efeito_estoque" VARCHAR(12);

-- AddColumn
ALTER TABLE "EntradaEstoque" ADD COLUMN "documento_chave" VARCHAR(64);
ALTER TABLE "EntradaEstoque" ADD COLUMN "operacao_financeira_id" VARCHAR(64);

-- AddColumn
ALTER TABLE "SaidaEstoque" ADD COLUMN "documento_chave" VARCHAR(64);
ALTER TABLE "SaidaEstoque" ADD COLUMN "documento_numero" VARCHAR(64);
ALTER TABLE "SaidaEstoque" ADD COLUMN "operacao_financeira_id" VARCHAR(64);

-- CreateIndex
CREATE INDEX "EntradaEstoque_cliente_id_empresa_id_documento_chave_idx" ON "EntradaEstoque"("cliente_id", "empresa_id", "documento_chave");

-- CreateIndex
CREATE INDEX "EntradaEstoque_cliente_id_operacao_financeira_id_idx" ON "EntradaEstoque"("cliente_id", "operacao_financeira_id");

-- CreateIndex
CREATE INDEX "SaidaEstoque_cliente_id_empresa_id_documento_chave_idx" ON "SaidaEstoque"("cliente_id", "empresa_id", "documento_chave");

-- CreateIndex
CREATE INDEX "SaidaEstoque_cliente_id_operacao_financeira_id_idx" ON "SaidaEstoque"("cliente_id", "operacao_financeira_id");
