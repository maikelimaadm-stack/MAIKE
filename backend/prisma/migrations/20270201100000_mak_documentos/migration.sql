-- MAK IA — os documentos que a pessoa manda para a conversa (foto, PDF, planilha): quem mandou, onde está guardado e o que
-- foi lido, já conferido. O arquivo em si fica no depósito PRIVADO, nunca nesta tabela.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only: uma tabela nova, vazia. Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--   - uniques tenant-first: [cliente_id, id] e [cliente_id, empresa_id, usuario_id, sha256] (o mesmo arquivo não entra duas vezes).
--   - FK RESTRICT para o Cliente. CHECKs dos domínios. RLS como as tabelas novas.
--
-- Reversão operacional (não executada em produção): DROP TABLE "DocumentoAssistente" (e esvaziar o depósito).

-- CreateTable
CREATE TABLE "DocumentoAssistente" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "canal" VARCHAR(16) NOT NULL DEFAULT 'chat',
    "nome" VARCHAR(200) NOT NULL,
    "formato" VARCHAR(16) NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "caminho" VARCHAR(300) NOT NULL,
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'recebido',
    "leitura" JSONB,
    "lido_em" TIMESTAMP(3),
    "usos" JSONB NOT NULL DEFAULT '[]',
    "expira_em" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentoAssistente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentoAssistente_cliente_id_expira_em_idx" ON "DocumentoAssistente"("cliente_id", "expira_em");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoAssistente_cliente_id_id_key" ON "DocumentoAssistente"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoAssistente_cliente_id_empresa_id_usuario_id_sha256_key" ON "DocumentoAssistente"("cliente_id", "empresa_id", "usuario_id", "sha256");

-- AddForeignKey
ALTER TABLE "DocumentoAssistente" ADD CONSTRAINT "DocumentoAssistente_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "DocumentoAssistente" ADD CONSTRAINT "DocumentoAssistente_situacao_check" CHECK ("situacao" IN ('recebido', 'lendo', 'lido', 'nao_lido'));

ALTER TABLE "DocumentoAssistente" ADD CONSTRAINT "DocumentoAssistente_tamanho_check" CHECK ("tamanho" > 0);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['DocumentoAssistente'];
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
