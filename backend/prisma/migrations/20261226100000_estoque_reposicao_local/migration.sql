-- MAIKE-ESTOQUE-REPOSICAO — ponto de reposição do produto em cada depósito da fazenda: no ponto ou abaixo dele, o
-- depósito pede reposição; o estoque máximo (opcional) diz até quanto repor.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "ProdutoReposicaoLocal": uma linha por fazenda × produto × local, com o ponto e o máximo.
--   - uniques tenant-first: [cliente_id, id] e [cliente_id, empresa_id, produto_id, local_estoque_id]; índice
--     [cliente_id, local_estoque_id].
--   - FKs RESTRICT para o Cliente, o Produto e o LocalEstoque (compostas pelo tenant).
--   - CHECK: ponto >= 0 e máximo (quando há) maior que o ponto. RLS como as tabelas novas.
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "ProdutoReposicaoLocal".

-- CreateTable
CREATE TABLE "ProdutoReposicaoLocal" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "produto_id" VARCHAR(64) NOT NULL,
    "local_estoque_id" VARCHAR(64) NOT NULL,
    "ponto_reposicao" DECIMAL(14,4) NOT NULL,
    "estoque_maximo" DECIMAL(14,4),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProdutoReposicaoLocal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProdutoReposicaoLocal_cliente_id_id_key" ON "ProdutoReposicaoLocal"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProdutoReposicaoLocal_cliente_id_empresa_id_produto_id_loca_key" ON "ProdutoReposicaoLocal"("cliente_id", "empresa_id", "produto_id", "local_estoque_id");

-- CreateIndex
CREATE INDEX "ProdutoReposicaoLocal_cliente_id_local_estoque_id_idx" ON "ProdutoReposicaoLocal"("cliente_id", "local_estoque_id");

-- AddForeignKey
ALTER TABLE "ProdutoReposicaoLocal" ADD CONSTRAINT "ProdutoReposicaoLocal_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProdutoReposicaoLocal" ADD CONSTRAINT "ProdutoReposicaoLocal_produto_fkey" FOREIGN KEY ("cliente_id", "produto_id") REFERENCES "Produto"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProdutoReposicaoLocal" ADD CONSTRAINT "ProdutoReposicaoLocal_local_fkey" FOREIGN KEY ("cliente_id", "local_estoque_id") REFERENCES "LocalEstoque"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "ProdutoReposicaoLocal" ADD CONSTRAINT "ProdutoReposicaoLocal_valores_check" CHECK ("ponto_reposicao" >= 0 AND ("estoque_maximo" IS NULL OR "estoque_maximo" > "ponto_reposicao"));

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['ProdutoReposicaoLocal'];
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
