-- MAK STUDIO — os comentários num registro de módulo criado.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "RegistroStudioComentario": uma linha por comentário, com o texto (até 2.000 letras), quem escreveu e os ids de
--     quem foi marcado. Apagar preenche "apagado_em" e esvazia o texto: a linha fica, o que se escreveu não.
--   - unique e índice tenant-first (os comentários de um registro, por data). FKs: RESTRICT para o Cliente; CASCADE para o
--     registro, com o cliente e a empresa juntos: o comentário nunca fica preso a um registro de outra empresa. CHECK: há texto
--     enquanto não se apaga, nenhum depois, e a lista de marcados está no formato certo. RLS como as tabelas novas.
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "RegistroStudioComentario".

-- CreateTable
CREATE TABLE "RegistroStudioComentario" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "registro_id" VARCHAR(64) NOT NULL,
    "autor_id" VARCHAR(64) NOT NULL,
    "texto" VARCHAR(2000) NOT NULL,
    "marcados" JSONB NOT NULL DEFAULT '[]',
    "criado_em" TIMESTAMP(3) NOT NULL,
    "apagado_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistroStudioComentario_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RegistroStudioComentario_registro_idx" ON "RegistroStudioComentario"("cliente_id", "registro_id", "criado_em", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RegistroStudioComentario_cliente_id_id_key" ON "RegistroStudioComentario"("cliente_id", "id");

-- AddForeignKey
ALTER TABLE "RegistroStudioComentario" ADD CONSTRAINT "RegistroStudioComentario_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroStudioComentario" ADD CONSTRAINT "RegistroStudioComentario_cliente_id_empresa_id_registro_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "registro_id") REFERENCES "RegistroStudio"("cliente_id", "empresa_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "RegistroStudioComentario" ADD CONSTRAINT "RegistroStudioComentario_conteudo_check" CHECK (("apagado_em" IS NULL) = (btrim("texto") <> '') AND jsonb_typeof("marcados") = 'array');

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['RegistroStudioComentario'];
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
