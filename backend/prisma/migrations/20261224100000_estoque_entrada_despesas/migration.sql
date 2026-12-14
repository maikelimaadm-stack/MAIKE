-- MAIKE-ESTOQUE-ENTRADA-DESPESAS — rateio de custo na entrada do Estoque: frete, seguro, imposto, descarga e outras
-- despesas da entrada, divididas entre as linhas por valor ou por quantidade, inclusive a fatura que chega depois.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "EntradaEstoqueDespesa": as despesas vigentes da entrada (tipo, descrição, valor, critério do
--     rateio, fornecedor e documento da despesa), na ordem; a versão anterior fica no evento da entrada.
--   - uniques tenant-first: [cliente_id, id] e [cliente_id, entrada_id, ordem]; índice [cliente_id, fornecedor_id].
--   - FKs RESTRICT para o Cliente, a entrada (composta pelo tenant e pela fazenda) e o Fornecedor (MATCH SIMPLE:
--     despesa sem fornecedor passa).
--   - CHECKs: tipo e critério fechados, valor positivo, ordem de 1 a 20. RLS como as tabelas novas.
--   - coluna anulável, sem DEFAULT, "EntradaEstoqueItem"."custo_despesas": a parte das despesas que coube à linha
--     (nulo = nenhuma, como todas as linhas gravadas até hoje).
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "EntradaEstoqueDespesa" e
-- ALTER TABLE "EntradaEstoqueItem" DROP COLUMN "custo_despesas" (só sem entrada com despesa gravada).

-- CreateTable
CREATE TABLE "EntradaEstoqueDespesa" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "entrada_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "tipo" VARCHAR(16) NOT NULL,
    "descricao" VARCHAR(120),
    "valor" DECIMAL(18,4) NOT NULL,
    "criterio" VARCHAR(16) NOT NULL,
    "fornecedor_id" VARCHAR(64),
    "documento_numero" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EntradaEstoqueDespesa_pkey" PRIMARY KEY ("id")
);

-- AddColumn
ALTER TABLE "EntradaEstoqueItem" ADD COLUMN "custo_despesas" DECIMAL(18,4);

-- CreateIndex
CREATE UNIQUE INDEX "EntradaEstoqueDespesa_cliente_id_id_key" ON "EntradaEstoqueDespesa"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EntradaEstoqueDespesa_cliente_id_entrada_id_ordem_key" ON "EntradaEstoqueDespesa"("cliente_id", "entrada_id", "ordem");

-- CreateIndex
CREATE INDEX "EntradaEstoqueDespesa_cliente_id_fornecedor_id_idx" ON "EntradaEstoqueDespesa"("cliente_id", "fornecedor_id");

-- AddForeignKey
ALTER TABLE "EntradaEstoqueDespesa" ADD CONSTRAINT "EntradaEstoqueDespesa_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntradaEstoqueDespesa" ADD CONSTRAINT "EntradaEstoqueDespesa_entrada_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "entrada_id") REFERENCES "EntradaEstoque"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntradaEstoqueDespesa" ADD CONSTRAINT "EntradaEstoqueDespesa_fornecedor_fkey" FOREIGN KEY ("cliente_id", "fornecedor_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "EntradaEstoqueDespesa" ADD CONSTRAINT "EntradaEstoqueDespesa_valores_check" CHECK ("tipo" IN ('FRETE', 'SEGURO', 'IMPOSTO', 'DESCARGA', 'OUTRA') AND "criterio" IN ('VALOR', 'QUANTIDADE') AND "valor" > 0 AND "ordem" BETWEEN 1 AND 20);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['EntradaEstoqueDespesa'];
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
