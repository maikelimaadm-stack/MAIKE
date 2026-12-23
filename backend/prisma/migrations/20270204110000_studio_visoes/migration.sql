-- MAK STUDIO — as visões guardadas: a lista de um módulo criado como alguém a deixou, com um nome.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "VisaoStudio": uma linha por visão; `dados` é o documento conferido por uma lista fechada de chaves (busca,
--     filtros, ordem, colunas e forma); `de_todos` diz se aparece para quem usa o módulo ou só para o dono; `versao` é a trava de
--     edição ao mesmo tempo; `ambiente` separa teste de real.
--   - unique e índice tenant-first (as visões de um módulo numa empresa). FKs, sempre com o cliente junto: RESTRICT para o
--     Cliente e a definição; CASCADE para a empresa (a visão é um jeito de ver, e não prende a fazenda que se apaga). CHECKs: ambiente, versão, nome não vazio e documento no formato certo e de tamanho pequeno.
--     RLS como as tabelas novas.
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "VisaoStudio".

-- CreateTable
CREATE TABLE "VisaoStudio" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "definicao_id" VARCHAR(64) NOT NULL,
    "ambiente" VARCHAR(8) NOT NULL,
    "dono_id" VARCHAR(64) NOT NULL,
    "de_todos" BOOLEAN NOT NULL DEFAULT false,
    "nome" VARCHAR(60) NOT NULL,
    "dados" JSONB NOT NULL,
    "versao" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VisaoStudio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VisaoStudio_modulo_idx" ON "VisaoStudio"("cliente_id", "definicao_id", "empresa_id", "ambiente", "dono_id");

-- CreateIndex
CREATE UNIQUE INDEX "VisaoStudio_cliente_id_id_key" ON "VisaoStudio"("cliente_id", "id");

-- AddForeignKey
ALTER TABLE "VisaoStudio" ADD CONSTRAINT "VisaoStudio_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisaoStudio" ADD CONSTRAINT "VisaoStudio_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisaoStudio" ADD CONSTRAINT "VisaoStudio_cliente_id_definicao_id_fkey" FOREIGN KEY ("cliente_id", "definicao_id") REFERENCES "Definicao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "VisaoStudio" ADD CONSTRAINT "VisaoStudio_dominio_check" CHECK ("ambiente" IN ('teste', 'real') AND "versao" >= 1 AND btrim("nome") <> '');

ALTER TABLE "VisaoStudio" ADD CONSTRAINT "VisaoStudio_dados_check" CHECK (jsonb_typeof("dados") = 'object' AND octet_length("dados"::text) <= 131072);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['VisaoStudio'];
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
