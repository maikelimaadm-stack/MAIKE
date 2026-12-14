-- Lote operacional independente da categoria e do identificador (EXPAND-ONLY).
--
-- Cria o catálogo mínimo interno "LoteOperacional" (identidade estável por
-- cliente + fazenda) e acrescenta colunas anuláveis sem DEFAULT em:
--   - "Empresa"."visualizacao_rebanho" (preferência visual da fazenda no mapa)
--   - "PosicaoRebanho"."lote_operacional_id" (opcional; nulo = Sem lote)
--   - "CADANIMAIS"."lote_operacional_id" (opcional na entrada; nulo = Sem lote)
--
-- Compatível com banco e código anteriores: nenhum dado existente é alterado ou
-- apagado; posições antigas permanecem com lote_operacional_id = NULL (Sem lote)
-- e chave_identidade preservada sem colisão.

-- CreateTable
CREATE TABLE "LoteOperacional" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "nome" VARCHAR(120) NOT NULL,
    "nome_normalizado" VARCHAR(120) NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoteOperacional_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Empresa" ADD COLUMN "visualizacao_rebanho" VARCHAR(24);

-- AlterTable
ALTER TABLE "PosicaoRebanho" ADD COLUMN "lote_operacional_id" VARCHAR(64);

-- AlterTable
ALTER TABLE "CADANIMAIS" ADD COLUMN "lote_operacional_id" VARCHAR(64);

-- CreateIndex
CREATE UNIQUE INDEX "LoteOperacional_cliente_id_id_key" ON "LoteOperacional"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LoteOperacional_cliente_id_empresa_id_id_key" ON "LoteOperacional"("cliente_id", "empresa_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LoteOperacional_cliente_id_empresa_id_nome_normalizado_key" ON "LoteOperacional"("cliente_id", "empresa_id", "nome_normalizado");

-- CreateIndex
CREATE INDEX "LoteOperacional_cliente_id_empresa_id_ativo_idx" ON "LoteOperacional"("cliente_id", "empresa_id", "ativo");

-- CreateIndex
CREATE INDEX "LoteOperacional_cliente_id_empresa_id_updatedAt_id_idx" ON "LoteOperacional"("cliente_id", "empresa_id", "updatedAt", "id");

-- CreateIndex
CREATE INDEX "PosicaoRebanho_cliente_id_empresa_id_lote_operacional_id_idx" ON "PosicaoRebanho"("cliente_id", "empresa_id", "lote_operacional_id");

-- CreateIndex
CREATE INDEX "CADANIMAIS_cliente_id_empresa_id_lote_operacional_id_idx" ON "CADANIMAIS"("cliente_id", "empresa_id", "lote_operacional_id");

-- AddForeignKey
ALTER TABLE "LoteOperacional" ADD CONSTRAINT "LoteOperacional_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoteOperacional" ADD CONSTRAINT "LoteOperacional_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosicaoRebanho" ADD CONSTRAINT "PosicaoRebanho_cliente_id_lote_operacional_id_fkey" FOREIGN KEY ("cliente_id", "lote_operacional_id") REFERENCES "LoteOperacional"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CADANIMAIS" ADD CONSTRAINT "CADANIMAIS_cliente_id_lote_operacional_id_fkey" FOREIGN KEY ("cliente_id", "lote_operacional_id") REFERENCES "LoteOperacional"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: nome e nome_normalizado nunca vazios.
ALTER TABLE "LoteOperacional" ADD CONSTRAINT "LoteOperacional_nome_nao_vazio_check" CHECK (char_length(btrim("nome")) > 0 AND char_length(btrim("nome_normalizado")) > 0);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['LoteOperacional'];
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
