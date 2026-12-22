-- MAK STUDIO — base de definições: o que se cria sem programar (módulo, aplicativo e outros tipos), com rascunho,
-- versões e publicação para teste e para todos.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "Definicao": uma linha por definição; `rascunho` é o documento em edição; `versao` é a trava de edição
--     ao mesmo tempo; `versao_teste` e `versao_real` são os números publicados.
--   - tabela nova "DefinicaoVersao": o documento publicado, por número; o servidor só acrescenta, nunca altera.
--   - uniques tenant-first: [cliente_id, id] e [cliente_id, definicao_id, numero]. Índice [cliente_id, tipo, situacao].
--   - FKs RESTRICT para o Cliente e, com o cliente junto, da versão para a definição: versão de um cliente não aponta
--     para a definição de outro. CHECKs: situação da lista, números positivos, documentos como objeto JSON e publicado
--     só com versão. RLS como as tabelas novas.
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "DefinicaoVersao"; DROP TABLE "Definicao".

-- CreateTable
CREATE TABLE "Definicao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "tipo" VARCHAR(24) NOT NULL,
    "nome" VARCHAR(120) NOT NULL,
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'rascunho',
    "rascunho" JSONB NOT NULL,
    "versao" INTEGER NOT NULL DEFAULT 1,
    "versao_teste" INTEGER,
    "versao_real" INTEGER,
    "acesso" JSONB NOT NULL DEFAULT '{}',
    "criado_por" VARCHAR(64) NOT NULL,
    "alterado_por" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Definicao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DefinicaoVersao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "definicao_id" VARCHAR(64) NOT NULL,
    "numero" INTEGER NOT NULL,
    "documento" JSONB NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "criado_por" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DefinicaoVersao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Definicao_cliente_id_tipo_situacao_idx" ON "Definicao"("cliente_id", "tipo", "situacao");

-- CreateIndex
CREATE UNIQUE INDEX "Definicao_cliente_id_id_key" ON "Definicao"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DefinicaoVersao_cliente_id_definicao_id_numero_key" ON "DefinicaoVersao"("cliente_id", "definicao_id", "numero");

-- AddForeignKey
ALTER TABLE "Definicao" ADD CONSTRAINT "Definicao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefinicaoVersao" ADD CONSTRAINT "DefinicaoVersao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefinicaoVersao" ADD CONSTRAINT "DefinicaoVersao_cliente_id_definicao_id_fkey" FOREIGN KEY ("cliente_id", "definicao_id") REFERENCES "Definicao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "Definicao" ADD CONSTRAINT "Definicao_situacao_check" CHECK ("situacao" IN ('rascunho', 'publicado', 'desativado', 'arquivado'));

ALTER TABLE "Definicao" ADD CONSTRAINT "Definicao_versao_check" CHECK ("versao" >= 1 AND ("situacao" NOT IN ('publicado', 'desativado') OR "versao_teste" IS NOT NULL));

ALTER TABLE "Definicao" ADD CONSTRAINT "Definicao_documento_check" CHECK (jsonb_typeof("rascunho") = 'object' AND jsonb_typeof("acesso") = 'object');

ALTER TABLE "DefinicaoVersao" ADD CONSTRAINT "DefinicaoVersao_documento_check" CHECK ("numero" >= 1 AND jsonb_typeof("documento") = 'object');

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['Definicao', 'DefinicaoVersao'];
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
