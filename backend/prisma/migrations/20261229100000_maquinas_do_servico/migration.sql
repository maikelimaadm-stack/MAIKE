-- Máquinas do serviço — as máquinas que estão num serviço em andamento, o diário de cada máquina, a conclusão do
-- serviço e o operador no lançamento da atividade.
-- Aplicar só com o GO escrito do proprietário (o runner pede a decisão exata). O número da decisão fica FORA deste
-- arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS). A mudança é ADITIVA: nenhuma linha muda de
-- valor, nenhuma coluna antiga é removida, renomeada ou alterada, nenhuma tabela é apagada, nenhum DROP, nenhum RENAME,
-- nenhum ALTER COLUMN, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa, em tabela antiga, ADD COLUMN em
-- instrução múltipla, FK para tabela antiga e CHECK. Nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): lock_timeout 5s e statement_timeout 120s locais à
--      transação, a trava consultiva do runner de migrations (72707369), o estado esperado (as 4 tabelas antigas existem; as
--      7 colunas novas e as 4 tabelas novas não existem) e as 2 tabelas do apontamento travadas em ACCESS EXCLUSIVE até
--      o COMMIT. As colunas novas nascem nulas, então as FKs e o CHECK novos valem para as linhas de hoje: a guarda não
--      precisa conferir conteúdo;
--   2. as instruções pinadas em tabela antiga, uma por instrução:
--      - "ApontamentoAtividade": 2 colunas NOVAS e anuláveis, operador_id e operador_nome (o operador no lançamento);
--      - "ApontamentoAtividadeMaquina": 5 colunas NOVAS e anuláveis, operador_id, operador_nome, servico_tipo_id,
--        servico_nome e area_feita;
--      - as 3 FKs compostas pelo tenant, RESTRICT: o operador do lançamento e o da máquina para "Fornecedor" (o parceiro)
--        e o serviço da máquina para "TipoAtividade";
--      - o CHECK da área feita da máquina (nula ou ≥ 0);
--   3. o resto, pela allowlist EXPAND:
--      - tabela nova "MaquinaServico": a máquina (bem) num serviço (o 1º lançamento da atividade), com implemento,
--        operador e `ativo`. Índice único PARCIAL: a mesma máquina entra uma vez só ativa no mesmo serviço.
--      - tabela nova "DiarioMaquina": o registro do dia da máquina (dia, deslocamento, troca de implemento, parada,
--        abastecimento, manutenção, insumos), com `operation_id` único por cliente (POST idempotente).
--      - tabela nova "DiarioMaquinaProduto": o produto ou combustível que saiu do estoque num registro do diário (mesmo
--        motor de saída do lançamento; o custo é da atividade).
--      - tabela nova "ServicoConcluido": um por serviço.
--      - cliente_id, índices tenant-first (os 3 em tabela antiga, não únicos), FKs compostas RESTRICT, CHECKs e RLS das
--        tabelas novas.
--
-- Reversão operacional (não executada em produção): DROP TABLE das 4 tabelas novas (filhas antes) e DROP COLUMN das
-- 7 colunas novas (com as FKs, o CHECK e os índices delas).

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
DECLARE
  n bigint;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '120s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."ApontamentoAtividade"') IS NULL OR to_regclass('public."ApontamentoAtividadeMaquina"') IS NULL
     OR to_regclass('public."Fornecedor"') IS NULL OR to_regclass('public."TipoAtividade"') IS NULL THEN
    RAISE EXCEPTION 'maquinas_do_servico: tabela ausente (apontamento, máquina do apontamento, parceiro ou tipo de atividade): schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public'
     AND ((table_name = 'ApontamentoAtividade' AND column_name IN ('operador_id', 'operador_nome'))
       OR (table_name = 'ApontamentoAtividadeMaquina'
           AND column_name IN ('operador_id', 'operador_nome', 'servico_tipo_id', 'servico_nome', 'area_feita')));
  IF n <> 0 THEN
    RAISE EXCEPTION 'maquinas_do_servico: colunas novas já presentes no apontamento ou na máquina do apontamento: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  IF to_regclass('public."MaquinaServico"') IS NOT NULL OR to_regclass('public."DiarioMaquina"') IS NOT NULL
     OR to_regclass('public."DiarioMaquinaProduto"') IS NOT NULL OR to_regclass('public."ServicoConcluido"') IS NOT NULL THEN
    RAISE EXCEPTION 'maquinas_do_servico: tabelas novas já presentes: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: ninguém grava lançamento nem máquina enquanto as colunas, as FKs e o CHECK entram.
  LOCK TABLE public."ApontamentoAtividade", public."ApontamentoAtividadeMaquina" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable: o operador no lançamento (nome gravado junto).
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "operador_id" VARCHAR(64);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "operador_nome" VARCHAR(255);

-- AlterTable: o operador, o serviço e a área feita da máquina no lançamento.
ALTER TABLE "ApontamentoAtividadeMaquina" ADD COLUMN "operador_id" VARCHAR(64);
ALTER TABLE "ApontamentoAtividadeMaquina" ADD COLUMN "operador_nome" VARCHAR(255);
ALTER TABLE "ApontamentoAtividadeMaquina" ADD COLUMN "servico_tipo_id" VARCHAR(64);
ALTER TABLE "ApontamentoAtividadeMaquina" ADD COLUMN "servico_nome" VARCHAR(255);
ALTER TABLE "ApontamentoAtividadeMaquina" ADD COLUMN "area_feita" DECIMAL(14,4);

-- AddForeignKey (compostas pelo tenant: com a coluna nula o banco não confere)
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_operador_id_fkey" FOREIGN KEY ("cliente_id", "operador_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_cliente_id_operador_id_fkey" FOREIGN KEY ("cliente_id", "operador_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_cliente_id_servico_tipo_id_fkey" FOREIGN KEY ("cliente_id", "servico_tipo_id") REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes com mensagem clara; o banco é a última barreira.
ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_area_feita_check" CHECK ("area_feita" IS NULL OR "area_feita" >= 0);

-- CreateTable
CREATE TABLE "MaquinaServico" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "servico_id" VARCHAR(64) NOT NULL,
    "area_id" VARCHAR(64),
    "area_nome" VARCHAR(255),
    "tipo_atividade_id" VARCHAR(64) NOT NULL,
    "tipo_atividade_nome" VARCHAR(255) NOT NULL,
    "bem_id" VARCHAR(64) NOT NULL,
    "implemento_bem_id" VARCHAR(64),
    "operador_id" VARCHAR(64) NOT NULL,
    "operador_nome" VARCHAR(255) NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "saiu_em" TIMESTAMP(3),
    "usuario_id" VARCHAR(64) NOT NULL,
    "usuario_nome" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaquinaServico_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiarioMaquina" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "maquina_servico_id" VARCHAR(64) NOT NULL,
    "servico_id" VARCHAR(64) NOT NULL,
    "bem_id" VARCHAR(64) NOT NULL,
    "tipo" VARCHAR(24) NOT NULL,
    "data" DATE NOT NULL,
    "hora_inicio" VARCHAR(5),
    "hora_fim" VARCHAR(5),
    "operador_id" VARCHAR(64) NOT NULL,
    "operador_nome" VARCHAR(255) NOT NULL,
    "implemento_bem_id" VARCHAR(64),
    "motivo_troca_implemento" VARCHAR(500),
    "horimetro_inicial" DECIMAL(14,4),
    "horimetro_final" DECIMAL(14,4),
    "horas_deslocamento" DECIMAL(14,4),
    "area_feita" DECIMAL(14,4),
    "parou" BOOLEAN NOT NULL DEFAULT false,
    "motivo_parada" VARCHAR(500),
    "observacao" VARCHAR(2000),
    "volume_l" DECIMAL(14,4),
    "litros" DECIMAL(14,4),
    "destino_implemento_id" VARCHAR(64),
    "motivo" VARCHAR(500),
    "origem_servico_id" VARCHAR(64),
    "leitura" DECIMAL(14,4),
    "tipo_manutencao" VARCHAR(64),
    "descricao" VARCHAR(2000),
    "horas_parada" DECIMAL(14,4),
    "custo" DECIMAL(14,2),
    "operation_id" VARCHAR(128) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "usuario_nome" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiarioMaquina_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiarioMaquinaProduto" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "diario_maquina_id" VARCHAR(64) NOT NULL,
    "servico_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "produto_id" VARCHAR(64) NOT NULL,
    "local_estoque_id" VARCHAR(64) NOT NULL,
    "unidade" VARCHAR(8) NOT NULL,
    "quantidade" DECIMAL(14,4) NOT NULL,
    "fator" DECIMAL(14,4) NOT NULL,
    "quantidade_estoque" DECIMAL(14,4) NOT NULL,
    "movimentacao_estoque_id" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiarioMaquinaProduto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServicoConcluido" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "servico_id" VARCHAR(64) NOT NULL,
    "area_id" VARCHAR(64),
    "area_nome" VARCHAR(255),
    "tipo_atividade_id" VARCHAR(64) NOT NULL,
    "tipo_atividade_nome" VARCHAR(255) NOT NULL,
    "data" DATE NOT NULL,
    "por_id" VARCHAR(64) NOT NULL,
    "por_nome" VARCHAR(255) NOT NULL,
    "observacao" VARCHAR(2000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServicoConcluido_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaquinaServico_cliente_id_empresa_id_ativo_idx" ON "MaquinaServico"("cliente_id", "empresa_id", "ativo");

-- CreateIndex
CREATE INDEX "MaquinaServico_cliente_id_servico_id_bem_id_idx" ON "MaquinaServico"("cliente_id", "servico_id", "bem_id");

-- CreateIndex
CREATE INDEX "MaquinaServico_cliente_id_empresa_id_bem_id_idx" ON "MaquinaServico"("cliente_id", "empresa_id", "bem_id");

-- CreateIndex
CREATE INDEX "MaquinaServico_cliente_id_empresa_id_implemento_bem_id_idx" ON "MaquinaServico"("cliente_id", "empresa_id", "implemento_bem_id");

-- CreateIndex
CREATE INDEX "MaquinaServico_cliente_id_operador_id_idx" ON "MaquinaServico"("cliente_id", "operador_id");

-- CreateIndex
CREATE UNIQUE INDEX "MaquinaServico_cliente_id_id_key" ON "MaquinaServico"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "DiarioMaquina_cliente_id_empresa_id_data_idx" ON "DiarioMaquina"("cliente_id", "empresa_id", "data");

-- CreateIndex
CREATE INDEX "DiarioMaquina_cliente_id_maquina_servico_id_idx" ON "DiarioMaquina"("cliente_id", "maquina_servico_id");

-- CreateIndex
CREATE INDEX "DiarioMaquina_cliente_id_servico_id_idx" ON "DiarioMaquina"("cliente_id", "servico_id");

-- CreateIndex
CREATE INDEX "DiarioMaquina_cliente_id_bem_id_idx" ON "DiarioMaquina"("cliente_id", "bem_id");

-- CreateIndex
CREATE INDEX "DiarioMaquina_cliente_id_operador_id_idx" ON "DiarioMaquina"("cliente_id", "operador_id");

-- CreateIndex
CREATE INDEX "DiarioMaquina_cliente_id_empresa_id_implemento_bem_id_idx" ON "DiarioMaquina"("cliente_id", "empresa_id", "implemento_bem_id");

-- CreateIndex
CREATE INDEX "DiarioMaquina_cliente_id_empresa_id_destino_implemento_id_idx" ON "DiarioMaquina"("cliente_id", "empresa_id", "destino_implemento_id");

-- CreateIndex
CREATE INDEX "DiarioMaquina_cliente_id_origem_servico_id_idx" ON "DiarioMaquina"("cliente_id", "origem_servico_id");

-- CreateIndex
CREATE UNIQUE INDEX "DiarioMaquina_cliente_id_id_key" ON "DiarioMaquina"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DiarioMaquina_cliente_id_operation_id_key" ON "DiarioMaquina"("cliente_id", "operation_id");

-- CreateIndex
CREATE INDEX "DiarioMaquinaProduto_cliente_id_diario_maquina_id_idx" ON "DiarioMaquinaProduto"("cliente_id", "diario_maquina_id");

-- CreateIndex
CREATE INDEX "DiarioMaquinaProduto_cliente_id_servico_id_idx" ON "DiarioMaquinaProduto"("cliente_id", "servico_id");

-- CreateIndex
CREATE INDEX "DiarioMaquinaProduto_cliente_id_empresa_id_idx" ON "DiarioMaquinaProduto"("cliente_id", "empresa_id");

-- CreateIndex
CREATE INDEX "DiarioMaquinaProduto_cliente_id_produto_id_idx" ON "DiarioMaquinaProduto"("cliente_id", "produto_id");

-- CreateIndex
CREATE INDEX "DiarioMaquinaProduto_cliente_id_local_estoque_id_idx" ON "DiarioMaquinaProduto"("cliente_id", "local_estoque_id");

-- CreateIndex
CREATE UNIQUE INDEX "DiarioMaquinaProduto_cliente_id_id_key" ON "DiarioMaquinaProduto"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DiarioMaquinaProduto_cliente_id_movimentacao_estoque_id_key" ON "DiarioMaquinaProduto"("cliente_id", "movimentacao_estoque_id");

-- CreateIndex
CREATE INDEX "ServicoConcluido_cliente_id_empresa_id_data_idx" ON "ServicoConcluido"("cliente_id", "empresa_id", "data");

-- CreateIndex
CREATE INDEX "ServicoConcluido_cliente_id_area_id_idx" ON "ServicoConcluido"("cliente_id", "area_id");

-- CreateIndex
CREATE UNIQUE INDEX "ServicoConcluido_cliente_id_id_key" ON "ServicoConcluido"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ServicoConcluido_cliente_id_servico_id_key" ON "ServicoConcluido"("cliente_id", "servico_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividade_cliente_id_operador_id_idx" ON "ApontamentoAtividade"("cliente_id", "operador_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeMaquina_cliente_id_operador_id_idx" ON "ApontamentoAtividadeMaquina"("cliente_id", "operador_id");

-- CreateIndex
CREATE INDEX "ApontamentoAtividadeMaquina_cliente_id_servico_tipo_id_idx" ON "ApontamentoAtividadeMaquina"("cliente_id", "servico_tipo_id");

-- AddForeignKey
ALTER TABLE "MaquinaServico" ADD CONSTRAINT "MaquinaServico_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaquinaServico" ADD CONSTRAINT "MaquinaServico_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaquinaServico" ADD CONSTRAINT "MaquinaServico_cliente_id_servico_id_fkey" FOREIGN KEY ("cliente_id", "servico_id") REFERENCES "ApontamentoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaquinaServico" ADD CONSTRAINT "MaquinaServico_cliente_id_empresa_id_bem_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "bem_id") REFERENCES "BemPatrimonial"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaquinaServico" ADD CONSTRAINT "MaquinaServico_cliente_id_empresa_id_implemento_bem_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "implemento_bem_id") REFERENCES "BemPatrimonial"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaquinaServico" ADD CONSTRAINT "MaquinaServico_cliente_id_operador_id_fkey" FOREIGN KEY ("cliente_id", "operador_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquina" ADD CONSTRAINT "DiarioMaquina_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquina" ADD CONSTRAINT "DiarioMaquina_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquina" ADD CONSTRAINT "DiarioMaquina_cliente_id_maquina_servico_id_fkey" FOREIGN KEY ("cliente_id", "maquina_servico_id") REFERENCES "MaquinaServico"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquina" ADD CONSTRAINT "DiarioMaquina_cliente_id_operador_id_fkey" FOREIGN KEY ("cliente_id", "operador_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquina" ADD CONSTRAINT "DiarioMaquina_cliente_id_empresa_id_implemento_bem_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "implemento_bem_id") REFERENCES "BemPatrimonial"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquina" ADD CONSTRAINT "DiarioMaquina_cliente_id_empresa_id_destino_implemento_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "destino_implemento_id") REFERENCES "BemPatrimonial"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquinaProduto" ADD CONSTRAINT "DiarioMaquinaProduto_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquinaProduto" ADD CONSTRAINT "DiarioMaquinaProduto_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquinaProduto" ADD CONSTRAINT "DiarioMaquinaProduto_cliente_id_diario_maquina_id_fkey" FOREIGN KEY ("cliente_id", "diario_maquina_id") REFERENCES "DiarioMaquina"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquinaProduto" ADD CONSTRAINT "DiarioMaquinaProduto_cliente_id_produto_id_fkey" FOREIGN KEY ("cliente_id", "produto_id") REFERENCES "Produto"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquinaProduto" ADD CONSTRAINT "DiarioMaquinaProduto_cliente_id_local_estoque_id_fkey" FOREIGN KEY ("cliente_id", "local_estoque_id") REFERENCES "LocalEstoque"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiarioMaquinaProduto" ADD CONSTRAINT "DiarioMaquinaProduto_cliente_id_movimentacao_estoque_id_fkey" FOREIGN KEY ("cliente_id", "movimentacao_estoque_id") REFERENCES "MovimentacaoEstoque"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServicoConcluido" ADD CONSTRAINT "ServicoConcluido_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServicoConcluido" ADD CONSTRAINT "ServicoConcluido_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServicoConcluido" ADD CONSTRAINT "ServicoConcluido_cliente_id_servico_id_fkey" FOREIGN KEY ("cliente_id", "servico_id") REFERENCES "ApontamentoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Uma máquina entra uma vez só ATIVA no mesmo serviço (o serviço devolve a que já existe antes de chegar aqui).
CREATE UNIQUE INDEX "MaquinaServico_servico_bem_ativo_key" ON "MaquinaServico"("cliente_id", "servico_id", "bem_id") WHERE "ativo" = true;

-- Domínio (tabelas novas): o serviço valida antes com mensagem clara; o banco é a última barreira.
ALTER TABLE "MaquinaServico" ADD CONSTRAINT "MaquinaServico_saida_check" CHECK (("ativo" = true AND "saiu_em" IS NULL) OR ("ativo" = false AND "saiu_em" IS NOT NULL));

ALTER TABLE "DiarioMaquina" ADD CONSTRAINT "DiarioMaquina_tipo_check" CHECK ("tipo" IN ('dia', 'deslocamento', 'troca_implemento', 'parada', 'abastecimento', 'manutencao', 'insumos'));

ALTER TABLE "DiarioMaquina" ADD CONSTRAINT "DiarioMaquina_hora_check" CHECK (("hora_inicio" IS NULL OR "hora_inicio" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') AND ("hora_fim" IS NULL OR "hora_fim" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));

ALTER TABLE "DiarioMaquina" ADD CONSTRAINT "DiarioMaquina_horimetro_check" CHECK (("horimetro_inicial" IS NULL OR "horimetro_inicial" >= 0) AND ("horimetro_final" IS NULL OR "horimetro_inicial" IS NULL OR "horimetro_final" >= "horimetro_inicial"));

ALTER TABLE "DiarioMaquina" ADD CONSTRAINT "DiarioMaquina_valores_check" CHECK (("horas_deslocamento" IS NULL OR "horas_deslocamento" >= 0) AND ("area_feita" IS NULL OR "area_feita" >= 0) AND ("volume_l" IS NULL OR "volume_l" >= 0) AND ("litros" IS NULL OR "litros" >= 0) AND ("leitura" IS NULL OR "leitura" >= 0) AND ("horas_parada" IS NULL OR "horas_parada" >= 0) AND ("custo" IS NULL OR "custo" >= 0));

ALTER TABLE "DiarioMaquinaProduto" ADD CONSTRAINT "DiarioMaquinaProduto_quantidade_check" CHECK ("quantidade" > 0 AND "fator" > 0 AND "quantidade_estoque" > 0);

-- API de dados do banco: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['MaquinaServico', 'DiarioMaquina', 'DiarioMaquinaProduto', 'ServicoConcluido'];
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
