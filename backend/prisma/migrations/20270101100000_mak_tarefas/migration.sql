-- MAK IA — tarefas longas do assistente (relatório por páginas): ficam no servidor, com dono, empresa, prazo, cursor e
-- reserva com prazo (lease), para o chat seguir livre enquanto um agendador processa página por página.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "TarefaAssistente": uma linha por tarefa; `chave` evita a mesma tarefa duas vezes (pedido repetido);
--     `cursor` é o ponto de retomada; `lease_ate` é a reserva de quem processa (vencida, outro pode retomar).
--   - uniques tenant-first: [cliente_id, id] e [cliente_id, chave]; índice tenant-first por pessoa. O agendador varre
--     as pendentes de todos os tenants sem índice próprio (tabela pequena; regra dos índices tenant-first).
--   - FK RESTRICT para o Cliente. CHECKs: estado da lista e parâmetros como objeto JSON. RLS como as tabelas novas.
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "TarefaAssistente".

-- CreateTable
CREATE TABLE "TarefaAssistente" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "tipo" VARCHAR(40) NOT NULL,
    "estado" VARCHAR(16) NOT NULL DEFAULT 'pendente',
    "chave" VARCHAR(200) NOT NULL,
    "parametros" JSONB NOT NULL DEFAULT '{}',
    "cursor" JSONB,
    "resultado" JSONB,
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "erro" VARCHAR(500),
    "lease_ate" TIMESTAMP(3),
    "prazo_em" TIMESTAMP(3) NOT NULL,
    "concluida_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TarefaAssistente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TarefaAssistente_cliente_id_id_key" ON "TarefaAssistente"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TarefaAssistente_cliente_id_chave_key" ON "TarefaAssistente"("cliente_id", "chave");

-- CreateIndex
CREATE INDEX "TarefaAssistente_cliente_id_usuario_id_createdAt_idx" ON "TarefaAssistente"("cliente_id", "usuario_id", "createdAt");

-- AddForeignKey
ALTER TABLE "TarefaAssistente" ADD CONSTRAINT "TarefaAssistente_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "TarefaAssistente" ADD CONSTRAINT "TarefaAssistente_estado_check" CHECK ("estado" IN ('pendente', 'executando', 'concluida', 'cancelada', 'falhou', 'expirada'));
ALTER TABLE "TarefaAssistente" ADD CONSTRAINT "TarefaAssistente_parametros_check" CHECK (jsonb_typeof("parametros") = 'object');

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['TarefaAssistente'];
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
