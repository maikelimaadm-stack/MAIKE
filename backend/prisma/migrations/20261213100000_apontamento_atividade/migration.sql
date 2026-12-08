-- ATIVIDADES-D — Lançar a etapa: o apontamento do dia e a situação de cada etapa do processo.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - 3 colunas novas em "ProcessoAreaEtapa", anuláveis e sem padrão: situacao (VARCHAR(16)), data_conclusao (DATE)
--     e motivo_pulo. Situação vazia = PENDENTE para o servidor (as etapas que já existem, sem backfill); as etapas
--     novas já nascem com 'PENDENTE'. A situação é conferida no serviço (sem CHECK de domínio), como a do processo.
--   - tabela nova "ApontamentoAtividade" (o que foi feito num dia numa etapa: data pura, quantidade > 0, a unidade
--     copiada do tipo de atividade, se concluiu a etapa, observação, quem lançou). empresa_id vem do processo.
--   - FK do apontamento para a etapa ON DELETE RESTRICT: é ela que impede excluir um processo com apontamento.
--   - cliente_id, índices tenant-first, CHECK e RLS como as tabelas novas.
-- Nenhuma coluna antiga muda. Nenhum DROP, RENAME, ALTER COLUMN ou DML.
--
-- Reversão operacional (não executada em produção): DROP TABLE "ApontamentoAtividade" e DROP COLUMN das 3 colunas.

-- AlterTable (uma coluna por comando, anuláveis e sem padrão: a regra EXPAND do deploy)
ALTER TABLE "ProcessoAreaEtapa" ADD COLUMN "situacao" VARCHAR(16);

ALTER TABLE "ProcessoAreaEtapa" ADD COLUMN "data_conclusao" DATE;

ALTER TABLE "ProcessoAreaEtapa" ADD COLUMN "motivo_pulo" VARCHAR(2000);

-- CreateTable
CREATE TABLE "ApontamentoAtividade" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "processo_area_etapa_id" VARCHAR(64) NOT NULL,
    "data" DATE NOT NULL,
    "quantidade" DECIMAL(14,4) NOT NULL,
    "medido_em" VARCHAR(16) NOT NULL,
    "concluiu_etapa" BOOLEAN NOT NULL DEFAULT false,
    "observacao" VARCHAR(2000),
    "usuario_id" VARCHAR(64) NOT NULL,
    "usuario_nome" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApontamentoAtividade_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ApontamentoAtividade_cliente_id_processo_area_etapa_id_data_idx" ON "ApontamentoAtividade"("cliente_id", "processo_area_etapa_id", "data");

-- CreateIndex
CREATE INDEX "ApontamentoAtividade_cliente_id_empresa_id_idx" ON "ApontamentoAtividade"("cliente_id", "empresa_id");

-- CreateIndex
CREATE UNIQUE INDEX "ApontamentoAtividade_cliente_id_id_key" ON "ApontamentoAtividade"("cliente_id", "id");

-- AddForeignKey
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_processo_area_etapa_id_fkey" FOREIGN KEY ("cliente_id", "processo_area_etapa_id") REFERENCES "ProcessoAreaEtapa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes com mensagem clara; o banco é a última barreira.
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_quantidade_check" CHECK ("quantidade" > 0);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['ApontamentoAtividade'];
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
