-- MAIKE-FINANCEIRO-VALORES-AQUISICAO — valores da compra na Central de Lançamentos: desconto e acréscimo por linha
-- (valor ou percentual sobre o bruto), desconto e acréscimo gerais em percentual (rateados só entre as mercadorias) e
-- despesas de aquisição (frete, seguro, imposto, descarga, outra) que entram no custo das mercadorias, cobradas no
-- próprio documento ou fora dele.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "OperacaoFinanceiraDespesa": as despesas vigentes do lançamento (tipo, descrição, valor, critério do
--     rateio, cobrança, fornecedor e documento da despesa), na ordem; a versão anterior fica no snapshot do evento.
--   - uniques tenant-first: [cliente_id, id] e [cliente_id, operacao_id, ordem]; índices [cliente_id, empresa_id,
--     operacao_id] e [cliente_id, fornecedor_id].
--   - FKs RESTRICT para o Cliente, o lançamento (composta pelo tenant e pela fazenda) e o Fornecedor (MATCH SIMPLE:
--     despesa sem fornecedor passa).
--   - CHECKs na tabela nova: tipo, critério e cobrança fechados, valor positivo, ordem de 1 a 20. RLS como as tabelas
--     novas.
--   - "OperacaoFinanceira": 8 colunas anuláveis sem DEFAULT (tipo e percentual do desconto e do acréscimo gerais,
--     valor geral de cada um, despesas no documento e fora dele); nulo = documento anterior: geral em valor, igual ao
--     desconto/acréscimo do cabeçalho, e nenhuma despesa.
--   - "OperacaoFinanceiraItem": 8 colunas anuláveis sem DEFAULT (tipo, valor informado e valor apurado do desconto e
--     do acréscimo da linha, despesas no documento e fora dele); nulo = nenhum ajuste e nenhuma despesa (zero).
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda de valor; nenhum CHECK em tabela antiga.
--
-- Reversão operacional (não executada em produção): DROP TABLE "OperacaoFinanceiraDespesa" e DROP COLUMN das 16
-- colunas novas (só sem lançamento gravado com os campos novos).

-- CreateTable
CREATE TABLE "OperacaoFinanceiraDespesa" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "operacao_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "tipo" VARCHAR(16) NOT NULL,
    "descricao" VARCHAR(120),
    "valor" DECIMAL(18,4) NOT NULL,
    "criterio" VARCHAR(16) NOT NULL,
    "cobranca" VARCHAR(24) NOT NULL,
    "fornecedor_id" VARCHAR(64),
    "documento_numero" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OperacaoFinanceiraDespesa_pkey" PRIMARY KEY ("id")
);

-- AddColumn
ALTER TABLE "OperacaoFinanceira" ADD COLUMN "desconto_tipo" VARCHAR(12);

-- AddColumn
ALTER TABLE "OperacaoFinanceira" ADD COLUMN "desconto_percentual" DECIMAL(9,6);

-- AddColumn
ALTER TABLE "OperacaoFinanceira" ADD COLUMN "acrescimo_tipo" VARCHAR(12);

-- AddColumn
ALTER TABLE "OperacaoFinanceira" ADD COLUMN "acrescimo_percentual" DECIMAL(9,6);

-- AddColumn
ALTER TABLE "OperacaoFinanceira" ADD COLUMN "valor_desconto_geral" DECIMAL(18,4);

-- AddColumn
ALTER TABLE "OperacaoFinanceira" ADD COLUMN "valor_acrescimo_geral" DECIMAL(18,4);

-- AddColumn
ALTER TABLE "OperacaoFinanceira" ADD COLUMN "valor_despesas_documento" DECIMAL(18,4);

-- AddColumn
ALTER TABLE "OperacaoFinanceira" ADD COLUMN "valor_despesas_externas" DECIMAL(18,4);

-- AddColumn
ALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "desconto_tipo" VARCHAR(12);

-- AddColumn
ALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "desconto_informado" DECIMAL(18,6);

-- AddColumn
ALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "valor_desconto_item" DECIMAL(18,4);

-- AddColumn
ALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "acrescimo_tipo" VARCHAR(12);

-- AddColumn
ALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "acrescimo_informado" DECIMAL(18,6);

-- AddColumn
ALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "valor_acrescimo_item" DECIMAL(18,4);

-- AddColumn
ALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "valor_despesas_documento" DECIMAL(18,4);

-- AddColumn
ALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "valor_despesas_externas" DECIMAL(18,4);

-- CreateIndex
CREATE UNIQUE INDEX "OperacaoFinanceiraDespesa_cliente_id_id_key" ON "OperacaoFinanceiraDespesa"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OperacaoFinanceiraDespesa_cliente_id_operacao_id_ordem_key" ON "OperacaoFinanceiraDespesa"("cliente_id", "operacao_id", "ordem");

-- CreateIndex
CREATE INDEX "OperacaoFinanceiraDespesa_cliente_id_empresa_id_operacao_id_idx" ON "OperacaoFinanceiraDespesa"("cliente_id", "empresa_id", "operacao_id");

-- CreateIndex
CREATE INDEX "OperacaoFinanceiraDespesa_cliente_id_fornecedor_id_idx" ON "OperacaoFinanceiraDespesa"("cliente_id", "fornecedor_id");

-- AddForeignKey
ALTER TABLE "OperacaoFinanceiraDespesa" ADD CONSTRAINT "OperacaoFinanceiraDespesa_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperacaoFinanceiraDespesa" ADD CONSTRAINT "OperacaoFinanceiraDespesa_operacao_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "operacao_id") REFERENCES "OperacaoFinanceira"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperacaoFinanceiraDespesa" ADD CONSTRAINT "OperacaoFinanceiraDespesa_fornecedor_fkey" FOREIGN KEY ("cliente_id", "fornecedor_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "OperacaoFinanceiraDespesa" ADD CONSTRAINT "OperacaoFinanceiraDespesa_valores_check" CHECK ("tipo" IN ('FRETE', 'SEGURO', 'IMPOSTO', 'DESCARGA', 'OUTRA') AND "criterio" IN ('VALOR', 'QUANTIDADE') AND "cobranca" IN ('NESTE_DOCUMENTO', 'FORA_DO_DOCUMENTO') AND "valor" > 0 AND "ordem" BETWEEN 1 AND 20);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['OperacaoFinanceiraDespesa'];
BEGIN
  FOREACH tbl IN ARRAY tabelas
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', tbl);
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'maike_vercel') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol_name, tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO maike_vercel USING (true) WITH CHECK (true)', pol_name, tbl);
    END IF;
  END LOOP;
END $$;
