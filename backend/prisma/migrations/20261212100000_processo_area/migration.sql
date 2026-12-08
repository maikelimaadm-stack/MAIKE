-- ATIVIDADES-C — Processo na área (um Modelo de processo aplicado num pasto, com a data de início).
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "ProcessoArea" (área e modelo com o nome em retrato, empresa da área, data de início,
--     área trabalhada > 0, situação, motivo do cancelamento, observação). A situação é conferida no serviço
--     (sem CHECK de domínio: a próxima fatia acrescenta a conclusão sem mexer no banco).
--   - tabela nova "ProcessoAreaEtapa" (cópia das etapas do modelo no momento de aplicar: ordem 1..n, tipo de
--     atividade com o nome em retrato, dias depois da anterior 0..365, observação). As datas previstas NÃO são
--     gravadas: são calculadas.
--   - FK da etapa para o processo ON DELETE CASCADE; FKs do processo para a área, o modelo e a empresa e da
--     etapa para o tipo de atividade ON DELETE RESTRICT.
--   - índice único PARCIAL: só 1 processo ABERTO por área.
--   - cliente_id, índices tenant-first, CHECKs e RLS como as tabelas novas.
-- Nenhuma tabela antiga muda. Nenhum DROP, RENAME, ALTER COLUMN ou DML.
--
-- Reversão operacional (não executada em produção): DROP TABLE "ProcessoAreaEtapa" e DROP TABLE "ProcessoArea".

-- CreateTable
CREATE TABLE "ProcessoArea" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "area_id" VARCHAR(64) NOT NULL,
    "area_nome" VARCHAR(255) NOT NULL,
    "modelo_processo_id" VARCHAR(64) NOT NULL,
    "modelo_processo_nome" VARCHAR(255) NOT NULL,
    "data_inicio" DATE NOT NULL,
    "area_trabalhada_ha" DECIMAL(14,4) NOT NULL,
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'ABERTO',
    "motivo_cancelamento" VARCHAR(2000),
    "observacao" VARCHAR(2000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcessoArea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessoAreaEtapa" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "processo_area_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "tipo_atividade_id" VARCHAR(64) NOT NULL,
    "tipo_atividade_nome" VARCHAR(255) NOT NULL,
    "dias_apos_anterior" INTEGER NOT NULL DEFAULT 0,
    "observacao" VARCHAR(2000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcessoAreaEtapa_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProcessoArea_cliente_id_empresa_id_situacao_idx" ON "ProcessoArea"("cliente_id", "empresa_id", "situacao");

-- CreateIndex
CREATE INDEX "ProcessoArea_cliente_id_area_id_idx" ON "ProcessoArea"("cliente_id", "area_id");

-- CreateIndex
CREATE INDEX "ProcessoArea_cliente_id_modelo_processo_id_idx" ON "ProcessoArea"("cliente_id", "modelo_processo_id");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessoArea_cliente_id_id_key" ON "ProcessoArea"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "ProcessoAreaEtapa_cliente_id_tipo_atividade_id_idx" ON "ProcessoAreaEtapa"("cliente_id", "tipo_atividade_id");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessoAreaEtapa_cliente_id_id_key" ON "ProcessoAreaEtapa"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessoAreaEtapa_cliente_id_processo_area_id_ordem_key" ON "ProcessoAreaEtapa"("cliente_id", "processo_area_id", "ordem");

-- AddForeignKey
ALTER TABLE "ProcessoArea" ADD CONSTRAINT "ProcessoArea_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessoArea" ADD CONSTRAINT "ProcessoArea_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessoArea" ADD CONSTRAINT "ProcessoArea_cliente_id_area_id_fkey" FOREIGN KEY ("cliente_id", "area_id") REFERENCES "AreaPastagem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessoArea" ADD CONSTRAINT "ProcessoArea_cliente_id_modelo_processo_id_fkey" FOREIGN KEY ("cliente_id", "modelo_processo_id") REFERENCES "ModeloProcesso"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessoAreaEtapa" ADD CONSTRAINT "ProcessoAreaEtapa_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessoAreaEtapa" ADD CONSTRAINT "ProcessoAreaEtapa_cliente_id_processo_area_id_fkey" FOREIGN KEY ("cliente_id", "processo_area_id") REFERENCES "ProcessoArea"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessoAreaEtapa" ADD CONSTRAINT "ProcessoAreaEtapa_cliente_id_tipo_atividade_id_fkey" FOREIGN KEY ("cliente_id", "tipo_atividade_id") REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Só 1 processo ABERTO por área: o serviço confere antes com mensagem clara; o banco é a última barreira.
CREATE UNIQUE INDEX "ProcessoArea_area_aberto_key" ON "ProcessoArea"("cliente_id", "area_id") WHERE "situacao" = 'ABERTO';

-- Domínios: o serviço valida antes com mensagem clara; o banco é a última barreira.
ALTER TABLE "ProcessoArea" ADD CONSTRAINT "ProcessoArea_area_trabalhada_ha_check" CHECK ("area_trabalhada_ha" > 0);

ALTER TABLE "ProcessoAreaEtapa" ADD CONSTRAINT "ProcessoAreaEtapa_ordem_check" CHECK ("ordem" >= 1);

ALTER TABLE "ProcessoAreaEtapa" ADD CONSTRAINT "ProcessoAreaEtapa_dias_apos_anterior_check" CHECK ("dias_apos_anterior" BETWEEN 0 AND 365);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['ProcessoArea', 'ProcessoAreaEtapa'];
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
