-- Manutenção do bem — a manutenção (preventiva ou corretiva) fica no BEM, com as peças e os produtos que saem do
-- estoque, a oficina, a mão de obra e a máquina parada; o plano de preventiva (por medidor e/ou por dias); e a correção
-- sem estorno do diário da máquina (o próprio registro é corrigido ou excluído de forma lógica).
-- Aplicar só com o GO escrito do proprietário. O número da decisão fica FORA deste arquivo de propósito: renumerar a
-- decisão nunca muda o checksum.
--
-- EXPAND-only (nenhuma linha muda de valor, nada é removido ou renomeado, nenhum DROP, RENAME, ALTER COLUMN ou DML):
--   - tabela nova "PlanoManutencaoBem": o plano de preventiva do bem (ex.: troca de óleo a cada 250 h ou 180 dias), com
--     a base da próxima (última leitura e última data). Exclusão = `ativo` false.
--   - tabela nova "ManutencaoBem": a manutenção do bem, ABERTA (a máquina está em manutenção) ou CONCLUIDA, com a leitura
--     do medidor na unidade do cadastro do bem (tipo e unidade copiados junto), a oficina (parceiro), os valores, o
--     vínculo opcional com a máquina do serviço e o plano que ela cumpre; `operation_id` único por cliente (POST
--     idempotente); exclusão lógica (`excluido_em`, quem excluiu).
--   - tabela nova "ManutencaoBemItem": a peça ou o produto que saiu do estoque na manutenção (o custo é da máquina), com
--     o estorno interno da correção (`movimentacao_estorno_id`) e a exclusão lógica da linha.
--   - "DiarioMaquina": 3 colunas novas, anuláveis, sem DEFAULT (excluido_em, excluido_por_id, excluido_por_nome).
--   - "DiarioMaquinaProduto": 2 colunas novas, anuláveis, sem DEFAULT (movimentacao_estorno_id, excluido_em) e 1
--     índice não único tenant-first.
--   - uniques e índices tenant-first, FKs compostas RESTRICT para tabelas antigas, CHECKs e RLS nas tabelas novas.
--
-- Reversão operacional (não executada em produção): DROP TABLE das 3 tabelas novas (os itens, depois a manutenção,
-- depois o plano), DROP INDEX do índice novo e DROP COLUMN das 5 colunas novas.

-- AlterTable: a exclusão lógica do registro do diário (quem excluiu fica junto e na auditoria).
ALTER TABLE "DiarioMaquina" ADD COLUMN "excluido_em" TIMESTAMP(3);
ALTER TABLE "DiarioMaquina" ADD COLUMN "excluido_por_id" VARCHAR(64);
ALTER TABLE "DiarioMaquina" ADD COLUMN "excluido_por_nome" VARCHAR(255);

-- AlterTable: o estorno interno da linha corrigida e a exclusão lógica da linha.
ALTER TABLE "DiarioMaquinaProduto" ADD COLUMN "movimentacao_estorno_id" VARCHAR(64);
ALTER TABLE "DiarioMaquinaProduto" ADD COLUMN "excluido_em" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PlanoManutencaoBem" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "bem_id" VARCHAR(64) NOT NULL,
    "nome" VARCHAR(120) NOT NULL,
    "medidor_tipo" VARCHAR(16),
    "medidor_unidade" VARCHAR(8),
    "intervalo_medidor" DECIMAL(14,4),
    "intervalo_dias" INTEGER,
    "ultima_leitura" DECIMAL(14,4),
    "ultima_data" DATE,
    "observacao" VARCHAR(2000),
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "usuario_id" VARCHAR(64) NOT NULL,
    "usuario_nome" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanoManutencaoBem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManutencaoBem" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "bem_id" VARCHAR(64) NOT NULL,
    "tipo" VARCHAR(16) NOT NULL,
    "descricao" VARCHAR(2000) NOT NULL,
    "data" DATE NOT NULL,
    "situacao" VARCHAR(16) NOT NULL,
    "data_conclusao" DATE,
    "leitura" DECIMAL(14,4),
    "medidor_tipo" VARCHAR(16),
    "medidor_unidade" VARCHAR(8),
    "oficina_id" VARCHAR(64),
    "valor_mao_de_obra" DECIMAL(14,2),
    "valor_terceiro" DECIMAL(14,2),
    "horas_parada" DECIMAL(14,4),
    "maquina_servico_id" VARCHAR(64),
    "servico_id" VARCHAR(64),
    "plano_id" VARCHAR(64),
    "observacao" VARCHAR(2000),
    "operation_id" VARCHAR(128) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "usuario_nome" VARCHAR(255) NOT NULL,
    "excluido_em" TIMESTAMP(3),
    "excluido_por_id" VARCHAR(64),
    "excluido_por_nome" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ManutencaoBem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManutencaoBemItem" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "manutencao_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "produto_id" VARCHAR(64) NOT NULL,
    "local_estoque_id" VARCHAR(64) NOT NULL,
    "unidade" VARCHAR(8) NOT NULL,
    "quantidade" DECIMAL(14,4) NOT NULL,
    "fator" DECIMAL(14,4) NOT NULL,
    "quantidade_estoque" DECIMAL(14,4) NOT NULL,
    "movimentacao_estoque_id" VARCHAR(64) NOT NULL,
    "movimentacao_estorno_id" VARCHAR(64),
    "excluido_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ManutencaoBemItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DiarioMaquinaProduto_cliente_id_movimentacao_estorno_id_idx" ON "DiarioMaquinaProduto"("cliente_id", "movimentacao_estorno_id");

-- CreateIndex
CREATE UNIQUE INDEX "PlanoManutencaoBem_cliente_id_id_key" ON "PlanoManutencaoBem"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "PlanoManutencaoBem_cliente_id_empresa_id_bem_id_ativo_idx" ON "PlanoManutencaoBem"("cliente_id", "empresa_id", "bem_id", "ativo");

-- CreateIndex
CREATE UNIQUE INDEX "ManutencaoBem_cliente_id_id_key" ON "ManutencaoBem"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ManutencaoBem_cliente_id_operation_id_key" ON "ManutencaoBem"("cliente_id", "operation_id");

-- CreateIndex
CREATE INDEX "ManutencaoBem_cliente_id_empresa_id_data_idx" ON "ManutencaoBem"("cliente_id", "empresa_id", "data");

-- CreateIndex
CREATE INDEX "ManutencaoBem_cliente_id_empresa_id_bem_id_situacao_idx" ON "ManutencaoBem"("cliente_id", "empresa_id", "bem_id", "situacao");

-- CreateIndex
CREATE INDEX "ManutencaoBem_cliente_id_oficina_id_idx" ON "ManutencaoBem"("cliente_id", "oficina_id");

-- CreateIndex
CREATE INDEX "ManutencaoBem_cliente_id_maquina_servico_id_idx" ON "ManutencaoBem"("cliente_id", "maquina_servico_id");

-- CreateIndex
CREATE INDEX "ManutencaoBem_cliente_id_servico_id_idx" ON "ManutencaoBem"("cliente_id", "servico_id");

-- CreateIndex
CREATE INDEX "ManutencaoBem_cliente_id_plano_id_idx" ON "ManutencaoBem"("cliente_id", "plano_id");

-- CreateIndex
CREATE UNIQUE INDEX "ManutencaoBemItem_cliente_id_id_key" ON "ManutencaoBemItem"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ManutencaoBemItem_cliente_id_movimentacao_estoque_id_key" ON "ManutencaoBemItem"("cliente_id", "movimentacao_estoque_id");

-- CreateIndex
CREATE UNIQUE INDEX "ManutencaoBemItem_cliente_id_movimentacao_estorno_id_key" ON "ManutencaoBemItem"("cliente_id", "movimentacao_estorno_id");

-- CreateIndex
CREATE INDEX "ManutencaoBemItem_cliente_id_manutencao_id_idx" ON "ManutencaoBemItem"("cliente_id", "manutencao_id");

-- CreateIndex
CREATE INDEX "ManutencaoBemItem_cliente_id_empresa_id_idx" ON "ManutencaoBemItem"("cliente_id", "empresa_id");

-- CreateIndex
CREATE INDEX "ManutencaoBemItem_cliente_id_produto_id_idx" ON "ManutencaoBemItem"("cliente_id", "produto_id");

-- CreateIndex
CREATE INDEX "ManutencaoBemItem_cliente_id_local_estoque_id_idx" ON "ManutencaoBemItem"("cliente_id", "local_estoque_id");

-- AddForeignKey
ALTER TABLE "PlanoManutencaoBem" ADD CONSTRAINT "PlanoManutencaoBem_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanoManutencaoBem" ADD CONSTRAINT "PlanoManutencaoBem_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanoManutencaoBem" ADD CONSTRAINT "PlanoManutencaoBem_cliente_id_empresa_id_bem_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "bem_id") REFERENCES "BemPatrimonial"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_cliente_id_empresa_id_bem_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "bem_id") REFERENCES "BemPatrimonial"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_cliente_id_oficina_id_fkey" FOREIGN KEY ("cliente_id", "oficina_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_cliente_id_maquina_servico_id_fkey" FOREIGN KEY ("cliente_id", "maquina_servico_id") REFERENCES "MaquinaServico"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_cliente_id_servico_id_fkey" FOREIGN KEY ("cliente_id", "servico_id") REFERENCES "ApontamentoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_cliente_id_plano_id_fkey" FOREIGN KEY ("cliente_id", "plano_id") REFERENCES "PlanoManutencaoBem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBemItem" ADD CONSTRAINT "ManutencaoBemItem_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBemItem" ADD CONSTRAINT "ManutencaoBemItem_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBemItem" ADD CONSTRAINT "ManutencaoBemItem_cliente_id_manutencao_id_fkey" FOREIGN KEY ("cliente_id", "manutencao_id") REFERENCES "ManutencaoBem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBemItem" ADD CONSTRAINT "ManutencaoBemItem_cliente_id_produto_id_fkey" FOREIGN KEY ("cliente_id", "produto_id") REFERENCES "Produto"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBemItem" ADD CONSTRAINT "ManutencaoBemItem_cliente_id_local_estoque_id_fkey" FOREIGN KEY ("cliente_id", "local_estoque_id") REFERENCES "LocalEstoque"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBemItem" ADD CONSTRAINT "ManutencaoBemItem_cliente_id_movimentacao_estoque_id_fkey" FOREIGN KEY ("cliente_id", "movimentacao_estoque_id") REFERENCES "MovimentacaoEstoque"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManutencaoBemItem" ADD CONSTRAINT "ManutencaoBemItem_cliente_id_movimentacao_estorno_id_fkey" FOREIGN KEY ("cliente_id", "movimentacao_estorno_id") REFERENCES "MovimentacaoEstoque"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio (tabelas novas): o serviço valida antes com mensagem clara; o banco é a última barreira.
ALTER TABLE "PlanoManutencaoBem" ADD CONSTRAINT "PlanoManutencaoBem_intervalo_check" CHECK (("intervalo_medidor" IS NOT NULL OR "intervalo_dias" IS NOT NULL) AND ("intervalo_medidor" IS NULL OR "intervalo_medidor" > 0) AND ("intervalo_dias" IS NULL OR "intervalo_dias" > 0) AND ("ultima_leitura" IS NULL OR "ultima_leitura" >= 0));

ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_tipo_check" CHECK ("tipo" IN ('PREVENTIVA', 'CORRETIVA'));

ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_situacao_check" CHECK (("situacao" = 'ABERTA' AND "data_conclusao" IS NULL) OR ("situacao" = 'CONCLUIDA' AND "data_conclusao" IS NOT NULL AND "data_conclusao" >= "data"));

ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_valores_check" CHECK (("leitura" IS NULL OR "leitura" >= 0) AND ("valor_mao_de_obra" IS NULL OR "valor_mao_de_obra" >= 0) AND ("valor_terceiro" IS NULL OR "valor_terceiro" >= 0) AND ("horas_parada" IS NULL OR "horas_parada" >= 0));

ALTER TABLE "ManutencaoBemItem" ADD CONSTRAINT "ManutencaoBemItem_quantidade_check" CHECK ("quantidade" > 0 AND "fator" > 0 AND "quantidade_estoque" > 0);

-- API de dados do banco: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['PlanoManutencaoBem', 'ManutencaoBem', 'ManutencaoBemItem'];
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
