-- MAK IA — a conversa do assistente guardada no servidor, por pessoa e por fazenda (empresa): fechar o chat ou o app
-- não perde mais as mensagens nem o cartão de lançamento que ainda espera confirmação.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "ConversaAssistente": uma linha por pessoa e fazenda; `mensagens` é a lista das últimas falas
--     (papel, texto e, na fala do assistente, os cartões pendentes com o vale assinado). O serviço corta a lista e o
--     texto de cada fala; o banco só garante que é uma lista.
--   - uniques tenant-first: [cliente_id, id] e [cliente_id, usuario_id, empresa_id] (uma conversa por pessoa e fazenda).
--   - FK RESTRICT para o Cliente. CHECK: `mensagens` é um array JSON. RLS como as tabelas novas.
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "ConversaAssistente".

-- CreateTable
CREATE TABLE "ConversaAssistente" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "mensagens" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConversaAssistente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConversaAssistente_cliente_id_id_key" ON "ConversaAssistente"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ConversaAssistente_cliente_id_usuario_id_empresa_id_key" ON "ConversaAssistente"("cliente_id", "usuario_id", "empresa_id");

-- AddForeignKey
ALTER TABLE "ConversaAssistente" ADD CONSTRAINT "ConversaAssistente_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "ConversaAssistente" ADD CONSTRAINT "ConversaAssistente_mensagens_check" CHECK (jsonb_typeof("mensagens") = 'array');

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['ConversaAssistente'];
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
