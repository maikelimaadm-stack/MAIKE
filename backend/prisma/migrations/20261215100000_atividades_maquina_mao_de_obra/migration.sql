-- ATIVIDADES-E2 — máquina e mão de obra no lançamento da etapa do processo.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "ApontamentoAtividadeMaquina": a máquina (bem) de um apontamento, o implemento opcional, as
--     leituras inicial e final do medidor e o uso (final − inicial). A leitura final entra na série do medidor do
--     bem. FKs RESTRICT para o apontamento e para os bens (pela fazenda: cliente_id, empresa_id, id).
--   - tabela nova "ApontamentoAtividadeMaoObra": o parceiro (papel Funcionário) de um apontamento, em horas ou
--     diárias. FKs RESTRICT para o apontamento e o parceiro.
--   - as duas guardam o custo unitário do cadastro no dia (anulável; a conta é da fatia F) e `excluido_em`:
--     as linhas nunca são apagadas.
--   - cliente_id, índices tenant-first, CHECK e RLS como as tabelas novas.
-- Nenhuma coluna antiga muda. Nenhum DROP, RENAME, ALTER COLUMN ou DML.
--
-- Reversão operacional (não executada em produção): DROP TABLE das 2 tabelas novas.

-- CreateTable
CREATE TABLE "ApontamentoAtividadeMaquina" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "apontamento_atividade_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "bem_id" VARCHAR(64) NOT NULL,
    "implemento_bem_id" VARCHAR(64),
    "medidor_tipo" VARCHAR(16) NOT NULL,
    "medidor_unidade" VARCHAR(8),
    "leitura_inicial" DECIMAL(14,4) NOT NULL,
    "leitura_final" DECIMAL(14,4) NOT NULL,
    "uso" DECIMAL(14,4) NOT NULL,
    "custo_unitario" DECIMAL(14,4),
    "excluido_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApontamentoAtividadeMaquina_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApontamentoAtividadeMaoObra" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "apontamento_atividade_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "parceiro_id" VARCHAR(64) NOT NULL,
    "unidade" VARCHAR(8) NOT NULL,
    "quantidade" DECIMAL(14,4) NOT NULL,
    "custo_unitario" DECIMAL(14,4),
    "excluido_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApontamentoAtividadeMaoObra_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeMaquina_cliente_id_apontamento_atividad_idx" ON "ApontamentoAtividadeMaquina"("cliente_id", "apontamento_atividade_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeMaquina_cliente_id_empresa_id_idx" ON "ApontamentoAtividadeMaquina"("cliente_id", "empresa_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeMaquina_cliente_id_bem_id_leitura_final_idx" ON "ApontamentoAtividadeMaquina"("cliente_id", "bem_id", "leitura_final");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeMaquina_cliente_id_empresa_id_implement_idx" ON "ApontamentoAtividadeMaquina"("cliente_id", "empresa_id", "implemento_bem_id");

-- CreateIndex
CREATE UNIQUE INDEX "ApontamentoAtividadeMaquina_cliente_id_id_key" ON "ApontamentoAtividadeMaquina"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeMaoObra_cliente_id_apontamento_atividad_idx" ON "ApontamentoAtividadeMaoObra"("cliente_id", "apontamento_atividade_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeMaoObra_cliente_id_empresa_id_idx" ON "ApontamentoAtividadeMaoObra"("cliente_id", "empresa_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeMaoObra_cliente_id_parceiro_id_idx" ON "ApontamentoAtividadeMaoObra"("cliente_id", "parceiro_id");

-- CreateIndex
CREATE UNIQUE INDEX "ApontamentoAtividadeMaoObra_cliente_id_id_key" ON "ApontamentoAtividadeMaoObra"("cliente_id", "id");

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_cliente_id_apontamento_ativida_fkey" FOREIGN KEY ("cliente_id", "apontamento_atividade_id") REFERENCES "ApontamentoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_cliente_id_empresa_id_bem_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "bem_id") REFERENCES "BemPatrimonial"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_cliente_id_empresa_id_implemen_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "implemento_bem_id") REFERENCES "BemPatrimonial"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeMaoObra" ADD CONSTRAINT "ApontamentoAtividadeMaoObra_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeMaoObra" ADD CONSTRAINT "ApontamentoAtividadeMaoObra_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeMaoObra" ADD CONSTRAINT "ApontamentoAtividadeMaoObra_cliente_id_apontamento_ativida_fkey" FOREIGN KEY ("cliente_id", "apontamento_atividade_id") REFERENCES "ApontamentoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApontamentoAtividadeMaoObra" ADD CONSTRAINT "ApontamentoAtividadeMaoObra_cliente_id_parceiro_id_fkey" FOREIGN KEY ("cliente_id", "parceiro_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Domínio: o serviço valida antes com mensagem clara; o banco é a última barreira.
ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_leitura_check" CHECK ("leitura_inicial" >= 0 AND "leitura_final" > "leitura_inicial" AND "uso" = "leitura_final" - "leitura_inicial");

ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_custo_check" CHECK ("custo_unitario" IS NULL OR "custo_unitario" >= 0);

ALTER TABLE "ApontamentoAtividadeMaoObra" ADD CONSTRAINT "ApontamentoAtividadeMaoObra_quantidade_check" CHECK ("quantidade" > 0 AND "unidade" IN ('HORA', 'DIARIA'));

ALTER TABLE "ApontamentoAtividadeMaoObra" ADD CONSTRAINT "ApontamentoAtividadeMaoObra_custo_check" CHECK ("custo_unitario" IS NULL OR "custo_unitario" >= 0);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['ApontamentoAtividadeMaquina', 'ApontamentoAtividadeMaoObra'];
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
