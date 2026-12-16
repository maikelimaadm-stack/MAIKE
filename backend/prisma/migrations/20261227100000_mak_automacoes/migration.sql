-- MAK IA — automações: regras que rodam com o chat fechado e gravam avisos internos.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "Automacao": a regra (gatilho por evento ou uma vez por dia), o cursor na central de eventos e a
--     próxima execução.
--   - tabela nova "AvisoInterno": o que a automação avisa; `chave` única por tenant evita aviso repetido.
--   - uniques tenant-first: [cliente_id, id] nas duas; [cliente_id, chave] no aviso. Índices para o agendador
--     ([cliente_id, ativo, proxima_em]) e para a lista ([cliente_id, empresa_id, createdAt]).
--   - FKs RESTRICT para o Cliente e do aviso para a automação (compostas pelo tenant).
--   - CHECKs: gatilho e ação fechados; hora de 0 a 23 só no gatilho por agenda. RLS como as tabelas novas.
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "AvisoInterno"; DROP TABLE "Automacao".

-- CreateTable
CREATE TABLE "Automacao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "nome" VARCHAR(120) NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "gatilho" VARCHAR(16) NOT NULL,
    "eventos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "agenda_hora" SMALLINT,
    "acao" VARCHAR(32) NOT NULL,
    "parametros" JSONB NOT NULL DEFAULT '{}',
    "cursor_eventos" VARCHAR(256),
    "proxima_em" TIMESTAMP(3),
    "ultima_em" TIMESTAMP(3),
    "ultimo_erro" VARCHAR(500),
    "criado_por" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Automacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvisoInterno" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "automacao_id" VARCHAR(64),
    "modulo" VARCHAR(40) NOT NULL,
    "titulo" VARCHAR(160) NOT NULL,
    "texto" VARCHAR(2000) NOT NULL,
    "chave" VARCHAR(200) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AvisoInterno_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Automacao_cliente_id_empresa_id_idx" ON "Automacao"("cliente_id", "empresa_id");

-- CreateIndex
CREATE INDEX "Automacao_cliente_id_ativo_proxima_em_idx" ON "Automacao"("cliente_id", "ativo", "proxima_em");

-- CreateIndex
CREATE UNIQUE INDEX "Automacao_cliente_id_id_key" ON "Automacao"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "AvisoInterno_cliente_id_empresa_id_createdAt_idx" ON "AvisoInterno"("cliente_id", "empresa_id", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AvisoInterno_cliente_id_id_key" ON "AvisoInterno"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AvisoInterno_cliente_id_chave_key" ON "AvisoInterno"("cliente_id", "chave");

-- AddForeignKey
ALTER TABLE "Automacao" ADD CONSTRAINT "Automacao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisoInterno" ADD CONSTRAINT "AvisoInterno_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisoInterno" ADD CONSTRAINT "AvisoInterno_automacao_fkey" FOREIGN KEY ("cliente_id", "automacao_id") REFERENCES "Automacao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "Automacao" ADD CONSTRAINT "Automacao_gatilho_check" CHECK ("gatilho" IN ('evento', 'agenda'));

ALTER TABLE "Automacao" ADD CONSTRAINT "Automacao_acao_check" CHECK ("acao" IN ('aviso_eventos', 'aviso_reposicao'));

ALTER TABLE "Automacao" ADD CONSTRAINT "Automacao_agenda_check" CHECK (("gatilho" = 'agenda' AND "agenda_hora" BETWEEN 0 AND 23) OR ("gatilho" = 'evento' AND "agenda_hora" IS NULL));

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['Automacao', 'AvisoInterno'];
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
