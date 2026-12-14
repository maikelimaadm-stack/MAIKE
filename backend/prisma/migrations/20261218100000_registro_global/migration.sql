-- MAIKE-ID-GLOBAL — o número sequencial de cada lançamento por organização ("ID Global").
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "registro_global": um número (id_global) por lançamento (entidade + registro_id) do tenant, com
--     quem gravou (usuario_id), de qual aparelho (aparelho_id, anulável) e em qual requisição (request_id).
--   - uniques tenant-first: [cliente_id, id_global] (número nunca repetido) e [cliente_id, entidade, registro_id]
--     (o mesmo lançamento nunca ganha dois números); índice [cliente_id, createdAt].
--   - FKs RESTRICT para o Cliente e, composta pelo tenant, para o Usuario (MATCH SIMPLE: usuario_id nulo passa).
--   - CHECK: o número é positivo. RLS como as tabelas novas.
-- Nenhuma tabela antiga muda. Nenhum DROP, RENAME, ALTER COLUMN ou DML.
--
-- Reversão operacional (não executada em produção): DROP TABLE "registro_global".

-- CreateTable
CREATE TABLE "registro_global" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "id_global" INTEGER NOT NULL,
    "entidade" VARCHAR(128) NOT NULL,
    "registro_id" VARCHAR(128) NOT NULL,
    "usuario_id" VARCHAR(64),
    "aparelho_id" VARCHAR(64),
    "request_id" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registro_global_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "registro_global_cliente_id_createdAt_idx" ON "registro_global"("cliente_id", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "registro_global_cliente_id_id_global_key" ON "registro_global"("cliente_id", "id_global");

-- CreateIndex
CREATE UNIQUE INDEX "registro_global_cliente_id_entidade_registro_id_key" ON "registro_global"("cliente_id", "entidade", "registro_id");

-- AddForeignKey
ALTER TABLE "registro_global" ADD CONSTRAINT "registro_global_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registro_global" ADD CONSTRAINT "registro_global_cliente_id_usuario_id_fkey" FOREIGN KEY ("cliente_id", "usuario_id") REFERENCES "Usuario"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Domínio: o serviço só grava número reservado pela sequência; o banco é a última barreira.
ALTER TABLE "registro_global" ADD CONSTRAINT "registro_global_id_global_check" CHECK ("id_global" > 0);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['registro_global'];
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
