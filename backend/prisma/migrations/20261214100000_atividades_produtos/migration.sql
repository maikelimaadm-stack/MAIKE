-- ATIVIDADES-E1 — produto, dose e baixa no estoque nas etapas do processo.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - 1 coluna nova em "ApontamentoAtividade", anulável e sem padrão: excluido_em (a exclusão do apontamento
--     passa a ser lógica; as linhas de produto ficam com o estorno).
--   - tabela nova "ModeloProcessoEtapaProduto": produto previsto e dose por ha numa etapa do Modelo de processo
--     (FK para a etapa CASCADE, porque as etapas do modelo são regravadas inteiras; produto RESTRICT).
--   - tabela nova "ProcessoAreaEtapaProduto": a cópia do produto previsto na etapa do processo da área.
--   - tabela nova "ApontamentoAtividadeProduto": cada linha é uma saída do estoque (origem processo_area) e,
--     depois, o estorno dela. FKs RESTRICT para o apontamento, o produto, o depósito e os dois movimentos.
--   - cliente_id, índices tenant-first, CHECK e RLS como as tabelas novas.
-- Nenhuma coluna antiga muda. Nenhum DROP, RENAME, ALTER COLUMN ou DML.
--
-- Reversão operacional (não executada em produção): DROP TABLE das 3 tabelas novas e DROP COLUMN "excluido_em".

-- AlterTable
ALTER TABLE "ApontamentoAtividade" ADD COLUMN     "excluido_em" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ModeloProcessoEtapaProduto" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "modelo_processo_etapa_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "produto_id" VARCHAR(64) NOT NULL,
    "dose_por_ha" DECIMAL(14,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModeloProcessoEtapaProduto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessoAreaEtapaProduto" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "processo_area_etapa_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "produto_id" VARCHAR(64) NOT NULL,
    "produto_nome" VARCHAR(255) NOT NULL,
    "unidade" VARCHAR(16) NOT NULL,
    "dose_por_ha" DECIMAL(14,4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcessoAreaEtapaProduto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApontamentoAtividadeProduto" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "apontamento_atividade_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "produto_id" VARCHAR(64) NOT NULL,
    "local_estoque_id" VARCHAR(64) NOT NULL,
    "unidade" VARCHAR(8) NOT NULL,
    "quantidade" DECIMAL(14,4) NOT NULL,
    "fator" DECIMAL(14,4) NOT NULL,
    "quantidade_estoque" DECIMAL(14,4) NOT NULL,
    "movimentacao_estoque_id" VARCHAR(64) NOT NULL,
    "movimentacao_estorno_id" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApontamentoAtividadeProduto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ModeloProcessoEtapaProduto_cliente_id_produto_id_idx" ON "ModeloProcessoEtapaProduto"("cliente_id", "produto_id");

-- CreateIndex
CREATE UNIQUE INDEX "ModeloProcessoEtapaProduto_cliente_id_id_key" ON "ModeloProcessoEtapaProduto"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ModeloProcessoEtapaProduto_cliente_id_modelo_processo_etapa_key" ON "ModeloProcessoEtapaProduto"("cliente_id", "modelo_processo_etapa_id", "produto_id");

-- CreateIndex
CREATE INDEX "ProcessoAreaEtapaProduto_cliente_id_produto_id_idx" ON "ProcessoAreaEtapaProduto"("cliente_id", "produto_id");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessoAreaEtapaProduto_cliente_id_id_key" ON "ProcessoAreaEtapaProduto"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessoAreaEtapaProduto_cliente_id_processo_area_etapa_id__key" ON "ProcessoAreaEtapaProduto"("cliente_id", "processo_area_etapa_id", "produto_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeProduto_cliente_id_apontamento_atividad_idx" ON "ApontamentoAtividadeProduto"("cliente_id", "apontamento_atividade_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeProduto_cliente_id_empresa_id_idx" ON "ApontamentoAtividadeProduto"("cliente_id", "empresa_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeProduto_cliente_id_produto_id_idx" ON "ApontamentoAtividadeProduto"("cliente_id", "produto_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeProduto_cliente_id_local_estoque_id_idx" ON "ApontamentoAtividadeProduto"("cliente_id", "local_estoque_id");

-- CreateIndex
CREATE UNIQUE INDEX "ApontamentoAtividadeProduto_cliente_id_id_key" ON "ApontamentoAtividadeProduto"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ApontamentoAtividadeProduto_cliente_id_movimentacao_estoque_key" ON "ApontamentoAtividadeProduto"("cliente_id", "movimentacao_estoque_id");

-- CreateIndex
CREATE UNIQUE INDEX "ApontamentoAtividadeProduto_cliente_id_movimentacao_estorno_key" ON "ApontamentoAtividadeProduto"("cliente_id", "movimentacao_estorno_id");

-- AddForeignKey
ALTER TABLE "ModeloProcessoEtapaProduto" ADD CONSTRAINT "ModeloProcessoEtapaProduto_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeloProcessoEtapaProduto" ADD CONSTRAINT "ModeloProcessoEtapaProduto_cliente_id_modelo_processo_etap_fkey" FOREIGN KEY ("cliente_id", "modelo_processo_etapa_id") REFERENCES "ModeloProcessoEtapa"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeloProcessoEtapaProduto" ADD CONSTRAINT "ModeloProcessoEtapaProduto_cliente_id_produto_id_fkey" FOREIGN KEY ("cliente_id", "produto_id") REFERENCES "Produto"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessoAreaEtapaProduto" ADD CONSTRAINT "ProcessoAreaEtapaProduto_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessoAreaEtapaProduto" ADD CONSTRAINT "ProcessoAreaEtapaProduto_cliente_id_processo_area_etapa_id_fkey" FOREIGN KEY ("cliente_id", "processo_area_etapa_id") REFERENCES "ProcessoAreaEtapa"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessoAreaEtapaProduto" ADD CONSTRAINT "ProcessoAreaEtapaProduto_cliente_id_produto_id_fkey" FOREIGN KEY ("cliente_id", "produto_id") REFERENCES "Produto"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeProduto" ADD CONSTRAINT "ApontamentoAtividadeProduto_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeProduto" ADD CONSTRAINT "ApontamentoAtividadeProduto_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeProduto" ADD CONSTRAINT "ApontamentoAtividadeProduto_cliente_id_apontamento_ativida_fkey" FOREIGN KEY ("cliente_id", "apontamento_atividade_id") REFERENCES "ApontamentoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeProduto" ADD CONSTRAINT "ApontamentoAtividadeProduto_cliente_id_produto_id_fkey" FOREIGN KEY ("cliente_id", "produto_id") REFERENCES "Produto"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeProduto" ADD CONSTRAINT "ApontamentoAtividadeProduto_cliente_id_local_estoque_id_fkey" FOREIGN KEY ("cliente_id", "local_estoque_id") REFERENCES "LocalEstoque"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeProduto" ADD CONSTRAINT "ApontamentoAtividadeProduto_cliente_id_movimentacao_estoqu_fkey" FOREIGN KEY ("cliente_id", "movimentacao_estoque_id") REFERENCES "MovimentacaoEstoque"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeProduto" ADD CONSTRAINT "ApontamentoAtividadeProduto_cliente_id_movimentacao_estorn_fkey" FOREIGN KEY ("cliente_id", "movimentacao_estorno_id") REFERENCES "MovimentacaoEstoque"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Domínio: o serviço valida antes com mensagem clara; o banco é a última barreira.
ALTER TABLE "ModeloProcessoEtapaProduto" ADD CONSTRAINT "ModeloProcessoEtapaProduto_dose_check" CHECK ("dose_por_ha" > 0);

ALTER TABLE "ProcessoAreaEtapaProduto" ADD CONSTRAINT "ProcessoAreaEtapaProduto_dose_check" CHECK ("dose_por_ha" > 0);

ALTER TABLE "ApontamentoAtividadeProduto" ADD CONSTRAINT "ApontamentoAtividadeProduto_quantidade_check" CHECK ("quantidade" > 0 AND "fator" > 0 AND "quantidade_estoque" > 0);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['ModeloProcessoEtapaProduto', 'ProcessoAreaEtapaProduto', 'ApontamentoAtividadeProduto'];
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
