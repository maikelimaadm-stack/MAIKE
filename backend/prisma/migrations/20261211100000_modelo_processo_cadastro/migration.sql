-- ATIVIDADES-B — Modelo de processo (a "receita" de um serviço em várias etapas, cadastrada uma vez).
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "ModeloProcesso" (nome único por cliente, vale para, descrição, ativo);
--   - tabela nova "ModeloProcessoEtapa" (filha do modelo: ordem 1..n, tipo de atividade com o nome em cache,
--     dias depois da anterior 0..365, observação). O dia previsto NÃO é gravado: é calculado.
--   - FK da etapa para o modelo ON DELETE CASCADE (excluir o modelo leva as etapas); FK da etapa para o
--     TipoAtividade ON DELETE RESTRICT (tipo usado em etapa não sai; inative).
--   - cliente_id, índices tenant-first, CHECKs de domínio e RLS como as tabelas novas.
-- Nenhuma tabela antiga muda. Nenhum DROP, RENAME, ALTER COLUMN ou DML.
--
-- Reversão operacional (não executada em produção): DROP TABLE "ModeloProcessoEtapa" e DROP TABLE "ModeloProcesso".

-- CreateTable
CREATE TABLE "ModeloProcesso" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "nome" VARCHAR(255) NOT NULL,
    "vale_para" VARCHAR(16) NOT NULL DEFAULT 'PASTAGEM',
    "descricao" VARCHAR(2000),
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModeloProcesso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModeloProcessoEtapa" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "modelo_processo_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "tipo_atividade_id" VARCHAR(64) NOT NULL,
    "tipo_atividade_nome" VARCHAR(255) NOT NULL,
    "dias_apos_anterior" INTEGER NOT NULL DEFAULT 0,
    "observacao" VARCHAR(2000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModeloProcessoEtapa_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ModeloProcesso_cliente_id_ativo_idx" ON "ModeloProcesso"("cliente_id", "ativo");

-- CreateIndex
CREATE UNIQUE INDEX "ModeloProcesso_cliente_id_id_key" ON "ModeloProcesso"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ModeloProcesso_cliente_id_nome_key" ON "ModeloProcesso"("cliente_id", "nome");

-- CreateIndex
CREATE INDEX "ModeloProcessoEtapa_cliente_id_tipo_atividade_id_idx" ON "ModeloProcessoEtapa"("cliente_id", "tipo_atividade_id");

-- CreateIndex
CREATE UNIQUE INDEX "ModeloProcessoEtapa_cliente_id_id_key" ON "ModeloProcessoEtapa"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ModeloProcessoEtapa_cliente_id_modelo_processo_id_ordem_key" ON "ModeloProcessoEtapa"("cliente_id", "modelo_processo_id", "ordem");

-- AddForeignKey
ALTER TABLE "ModeloProcesso" ADD CONSTRAINT "ModeloProcesso_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeloProcessoEtapa" ADD CONSTRAINT "ModeloProcessoEtapa_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeloProcessoEtapa" ADD CONSTRAINT "ModeloProcessoEtapa_cliente_id_modelo_processo_id_fkey" FOREIGN KEY ("cliente_id", "modelo_processo_id") REFERENCES "ModeloProcesso"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeloProcessoEtapa" ADD CONSTRAINT "ModeloProcessoEtapa_cliente_id_tipo_atividade_id_fkey" FOREIGN KEY ("cliente_id", "tipo_atividade_id") REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Domínios: o serviço valida antes com mensagem clara; o banco é a última barreira.
ALTER TABLE "ModeloProcesso" ADD CONSTRAINT "ModeloProcesso_vale_para_check" CHECK ("vale_para" IN ('PASTAGEM', 'LAVOURA', 'AMBOS'));

ALTER TABLE "ModeloProcessoEtapa" ADD CONSTRAINT "ModeloProcessoEtapa_ordem_check" CHECK ("ordem" >= 1);

ALTER TABLE "ModeloProcessoEtapa" ADD CONSTRAINT "ModeloProcessoEtapa_dias_apos_anterior_check" CHECK ("dias_apos_anterior" BETWEEN 0 AND 365);

-- A etapa 1 começa no dia 0 (o servidor força; o banco confere).
ALTER TABLE "ModeloProcessoEtapa" ADD CONSTRAINT "ModeloProcessoEtapa_primeira_dia_zero_check" CHECK ("ordem" > 1 OR "dias_apos_anterior" = 0);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['ModeloProcesso', 'ModeloProcessoEtapa'];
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
