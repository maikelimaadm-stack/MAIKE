-- LIXEIRA — o que foi excluído fica guardado por 30 dias e pode voltar.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only: uma tabela nova, vazia. Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--   - "ItemLixeira": uma linha por exclusão. `dados` guarda as linhas apagadas, por tabela; some quando o item é
--     restaurado ou removido.
--   - unique tenant-first [cliente_id, id]; índices da lista e da busca pelo registro.
--   - FK RESTRICT para o Cliente. CHECKs dos domínios fechados. RLS como as tabelas novas.
--
-- Reversão operacional (não executada em produção): DROP TABLE "ItemLixeira" (perde o que estiver na lixeira).

-- CreateTable
CREATE TABLE "ItemLixeira" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64),
    "entidade" VARCHAR(64) NOT NULL,
    "registro_id" VARCHAR(64) NOT NULL,
    "nome" VARCHAR(255) NOT NULL,
    "modo" VARCHAR(16) NOT NULL,
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'NA_LIXEIRA',
    "dados" JSONB,
    "ligacoes" JSONB,
    "excluido_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "excluido_por_id" VARCHAR(64),
    "expira_em" TIMESTAMP(3) NOT NULL,
    "restaurado_em" TIMESTAMP(3),
    "restaurado_por_id" VARCHAR(64),
    "restaurado_como_id" VARCHAR(64),
    "removido_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItemLixeira_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ItemLixeira_cliente_id_situacao_excluido_em_id_idx" ON "ItemLixeira"("cliente_id", "situacao", "excluido_em", "id");

-- CreateIndex
CREATE INDEX "ItemLixeira_cliente_id_entidade_registro_id_idx" ON "ItemLixeira"("cliente_id", "entidade", "registro_id");

-- CreateIndex
CREATE UNIQUE INDEX "ItemLixeira_cliente_id_id_key" ON "ItemLixeira"("cliente_id", "id");

-- AddForeignKey
ALTER TABLE "ItemLixeira" ADD CONSTRAINT "ItemLixeira_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "ItemLixeira" ADD CONSTRAINT "ItemLixeira_modo_check" CHECK ("modo" IN ('COPIA', 'REFAZER', 'SEM_VOLTA'));

ALTER TABLE "ItemLixeira" ADD CONSTRAINT "ItemLixeira_situacao_check" CHECK ("situacao" IN ('NA_LIXEIRA', 'RESTAURADO', 'REMOVIDO'));

ALTER TABLE "ItemLixeira" ADD CONSTRAINT "ItemLixeira_dados_check" CHECK ("situacao" = 'NA_LIXEIRA' OR ("dados" IS NULL AND "ligacoes" IS NULL));

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['ItemLixeira'];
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
