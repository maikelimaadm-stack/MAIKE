-- MAK IA — base de conhecimento (POP, nota, manual) e anotações da pessoa para o assistente.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "DocumentoConhecimento": o texto que o assistente consulta; `empresa_id` nulo vale para todas as
--     empresas do tenant; `versao` sobe a cada alteração.
--   - tabela nova "MemoriaAssistente": anotações curtas que a própria pessoa guarda; o assistente só lê.
--   - uniques tenant-first: [cliente_id, id] nas duas. Índices [cliente_id, empresa_id, ativo] e
--     [cliente_id, usuario_id, createdAt].
--   - FKs RESTRICT para o Cliente. CHECKs: tipo fechado, versão positiva, textos não vazios. RLS como as tabelas novas.
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "MemoriaAssistente"; DROP TABLE "DocumentoConhecimento".

-- CreateTable
CREATE TABLE "DocumentoConhecimento" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64),
    "tipo" VARCHAR(16) NOT NULL,
    "titulo" VARCHAR(160) NOT NULL,
    "texto" VARCHAR(50000) NOT NULL,
    "versao" INTEGER NOT NULL DEFAULT 1,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_por" VARCHAR(64) NOT NULL,
    "atualizado_por" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentoConhecimento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemoriaAssistente" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "texto" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemoriaAssistente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentoConhecimento_cliente_id_empresa_id_ativo_idx" ON "DocumentoConhecimento"("cliente_id", "empresa_id", "ativo");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoConhecimento_cliente_id_id_key" ON "DocumentoConhecimento"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "MemoriaAssistente_cliente_id_usuario_id_createdAt_idx" ON "MemoriaAssistente"("cliente_id", "usuario_id", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MemoriaAssistente_cliente_id_id_key" ON "MemoriaAssistente"("cliente_id", "id");

-- AddForeignKey
ALTER TABLE "DocumentoConhecimento" ADD CONSTRAINT "DocumentoConhecimento_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoriaAssistente" ADD CONSTRAINT "MemoriaAssistente_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "DocumentoConhecimento" ADD CONSTRAINT "DocumentoConhecimento_tipo_check" CHECK ("tipo" IN ('pop', 'nota', 'manual'));

ALTER TABLE "DocumentoConhecimento" ADD CONSTRAINT "DocumentoConhecimento_versao_check" CHECK ("versao" >= 1);

ALTER TABLE "DocumentoConhecimento" ADD CONSTRAINT "DocumentoConhecimento_texto_check" CHECK (length(btrim("titulo")) > 0 AND length(btrim("texto")) > 0);

ALTER TABLE "MemoriaAssistente" ADD CONSTRAINT "MemoriaAssistente_texto_check" CHECK (length(btrim("texto")) > 0);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['DocumentoConhecimento', 'MemoriaAssistente'];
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
