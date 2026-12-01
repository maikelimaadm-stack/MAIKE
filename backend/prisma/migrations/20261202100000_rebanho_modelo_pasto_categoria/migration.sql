-- MAIKE-REBANHO-PASTO-CATEGORIA, etapa 3A — o MODELO NOVO do rebanho (posição = pasto × categoria, a origem guardada em
-- cada partida), a migração por fazenda e a volta. Plano, desenho, decisão e relatório em docs/engineering/
-- (REBANHO-PASTO-CATEGORIA-ORIGEM-*.md e REBANHO-ETAPA3A-*.md). O número da decisão fica FORA deste arquivo de
-- propósito: renumerar a decisão nunca muda o checksum aplicado.
--
-- EXPAND-ONLY (classificador `premergeMigrateLib.classificarMigrations`), sem apagar nem renomear nada:
--  - 7 colunas ANULÁVEIS, sem DEFAULT, em tabelas antigas: a origem da partida ("PartidaRebanho".origem_id), o
--    modelo da fazenda e quem o ativou ("RebanhoLedgerAtivacao": NULL = o modelo de hoje, por origem), o início do
--    identificador do grupo ("PosicaoRebanho".identificador_desde, DATE) e o evento que criou uma origem de
--    nascimento ("Lote".nascimento_evento_id);
--  - 3 índices NÃO únicos nessas tabelas (saldo por posição × origem × dia, partidas de uma origem, origem de um
--    nascimento);
--  - 3 tabelas NOVAS: "RebanhoMigracaoModelo" (o cabeçalho de cada ativação), "RebanhoPosicaoMigrada" (uma linha por
--    posição antiga: o caminho de volta e a tradução dos ids antigos) e "RebanhoMigracaoItem" (o que a volta desfaz).
-- Sem FK, UNIQUE, CHECK ou DEFAULT em tabela antiga: a FK da origem da partida e o NOT NULL vêm na etapa 3B (CONTRACT
-- próprio), depois da ativação conferida. Nenhum dado é migrado aqui: a migração de cada fazenda é um comando do
-- servidor, com simulação, conferência e volta.
--
-- Escopo garantido pelo banco: toda FK das tabelas novas é composta pelo tenant (e pela empresa, quando o alvo tem
-- essa chave), Restrict; todo UNIQUE e todo índice começam por cliente_id.
--
-- Reversão operacional (não executada em produção): DROP TABLE "RebanhoMigracaoItem", "RebanhoPosicaoMigrada" e
-- "RebanhoMigracaoModelo" (nessa ordem), DROP INDEX dos 3 índices e DROP COLUMN das 7 colunas novas (nenhuma tabela
-- antiga depende delas).

-- AlterTable: a origem de cada partida (anulável, sem DEFAULT; NULL nas fazendas do modelo por origem)
ALTER TABLE "PartidaRebanho" ADD COLUMN "origem_id" VARCHAR(64);

-- CreateIndex
CREATE INDEX "PartidaRebanho_posicao_origem_dia_idx" ON "PartidaRebanho"("cliente_id", "posicao_id", "origem_id", "data_operacional");

-- CreateIndex
CREATE INDEX "PartidaRebanho_cliente_origem_idx" ON "PartidaRebanho"("cliente_id", "origem_id");

-- AlterTable: o modelo da fazenda (NULL = por origem, o de hoje) e quem/quando ativou o modelo novo
ALTER TABLE "RebanhoLedgerAtivacao" ADD COLUMN "modelo" VARCHAR(24);

ALTER TABLE "RebanhoLedgerAtivacao" ADD COLUMN "modelo_ativado_em" TIMESTAMP(3);

ALTER TABLE "RebanhoLedgerAtivacao" ADD COLUMN "modelo_ativado_por_usuario_id" VARCHAR(64);

-- AlterTable: desde quando o grupo tem o identificador (aviso de 30 dias)
ALTER TABLE "PosicaoRebanho" ADD COLUMN "identificador_desde" DATE;

-- AlterTable: a origem NASCIMENTO aponta para o evento que a criou
ALTER TABLE "Lote" ADD COLUMN "nascimento_evento_id" VARCHAR(64);

-- CreateIndex
CREATE INDEX "Lote_cliente_nascimento_evento_idx" ON "Lote"("cliente_id", "nascimento_evento_id");

-- CreateTable
CREATE TABLE "RebanhoMigracaoModelo" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "operation_id" VARCHAR(160) NOT NULL,
    "assinatura" VARCHAR(64) NOT NULL,
    "ativada_em" TIMESTAMP(3) NOT NULL,
    "ativada_por_usuario_id" VARCHAR(64),
    "desfeita_em" TIMESTAMP(3),
    "desfeita_por_usuario_id" VARCHAR(64),
    "volta_operation_id" VARCHAR(160),
    "relatorio" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RebanhoMigracaoModelo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RebanhoPosicaoMigrada" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "migracao_id" VARCHAR(64) NOT NULL,
    "posicao_antiga_id" VARCHAR(64) NOT NULL,
    "posicao_nova_id" VARCHAR(64) NOT NULL,
    "origem_antiga" VARCHAR(512) NOT NULL,
    "origem_id" VARCHAR(64),
    "migrado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RebanhoPosicaoMigrada_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RebanhoMigracaoItem" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "migracao_id" VARCHAR(64) NOT NULL,
    "tipo" VARCHAR(32) NOT NULL,
    "registro_id" VARCHAR(64) NOT NULL,
    "registro_original_id" VARCHAR(64),
    "posicao_antiga_id" VARCHAR(64),
    "delta_original" INTEGER,
    "ativa_original" BOOLEAN,
    "origem_id" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RebanhoMigracaoItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RebanhoMigracaoModelo_cliente_id_empresa_id_ativada_em_idx" ON "RebanhoMigracaoModelo"("cliente_id", "empresa_id", "ativada_em");

-- CreateIndex
CREATE UNIQUE INDEX "RebanhoMigracaoModelo_cliente_id_id_key" ON "RebanhoMigracaoModelo"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RebanhoMigracaoModelo_cliente_id_empresa_id_id_key" ON "RebanhoMigracaoModelo"("cliente_id", "empresa_id", "id");

-- CreateIndex
CREATE INDEX "RebanhoPosicaoMigrada_nova_origem_idx" ON "RebanhoPosicaoMigrada"("cliente_id", "posicao_nova_id", "origem_antiga");

-- CreateIndex
CREATE INDEX "RebanhoPosicaoMigrada_cliente_id_posicao_antiga_id_idx" ON "RebanhoPosicaoMigrada"("cliente_id", "posicao_antiga_id");

-- CreateIndex
CREATE UNIQUE INDEX "RebanhoPosicaoMigrada_cliente_id_id_key" ON "RebanhoPosicaoMigrada"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RebanhoPosicaoMigrada_migracao_antiga_key" ON "RebanhoPosicaoMigrada"("cliente_id", "migracao_id", "posicao_antiga_id");

-- CreateIndex
CREATE INDEX "RebanhoMigracaoItem_cliente_id_migracao_id_tipo_idx" ON "RebanhoMigracaoItem"("cliente_id", "migracao_id", "tipo");

-- CreateIndex
CREATE UNIQUE INDEX "RebanhoMigracaoItem_cliente_id_id_key" ON "RebanhoMigracaoItem"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RebanhoMigracaoItem_migracao_tipo_registro_key" ON "RebanhoMigracaoItem"("cliente_id", "migracao_id", "tipo", "registro_id");

-- AddForeignKey
ALTER TABLE "RebanhoMigracaoModelo" ADD CONSTRAINT "RebanhoMigracaoModelo_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RebanhoMigracaoModelo" ADD CONSTRAINT "RebanhoMigracaoModelo_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RebanhoPosicaoMigrada" ADD CONSTRAINT "RebanhoPosicaoMigrada_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RebanhoPosicaoMigrada" ADD CONSTRAINT "RebanhoPosicaoMigrada_migracao_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "migracao_id") REFERENCES "RebanhoMigracaoModelo"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RebanhoPosicaoMigrada" ADD CONSTRAINT "RebanhoPosicaoMigrada_posicao_antiga_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "posicao_antiga_id") REFERENCES "PosicaoRebanho"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RebanhoPosicaoMigrada" ADD CONSTRAINT "RebanhoPosicaoMigrada_posicao_nova_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "posicao_nova_id") REFERENCES "PosicaoRebanho"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RebanhoPosicaoMigrada" ADD CONSTRAINT "RebanhoPosicaoMigrada_origem_fkey" FOREIGN KEY ("cliente_id", "origem_id") REFERENCES "Lote"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RebanhoMigracaoItem" ADD CONSTRAINT "RebanhoMigracaoItem_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RebanhoMigracaoItem" ADD CONSTRAINT "RebanhoMigracaoItem_migracao_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "migracao_id") REFERENCES "RebanhoMigracaoModelo"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Forma: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "RebanhoMigracaoModelo" ADD CONSTRAINT "RebanhoMigracaoModelo_desfeita_check" CHECK (("desfeita_em" IS NULL) = ("desfeita_por_usuario_id" IS NULL));

ALTER TABLE "RebanhoMigracaoItem" ADD CONSTRAINT "RebanhoMigracaoItem_tipo_check" CHECK ("tipo" IN ('partida_reapontada', 'partida_dividida', 'peso_desativado', 'peso_criado', 'tarefa_reapontada', 'origem_nascimento_criada', 'partida_posterior_movida'));

ALTER TABLE "RebanhoMigracaoItem" ADD CONSTRAINT "RebanhoMigracaoItem_dividida_check" CHECK ("tipo" <> 'partida_dividida' OR "registro_original_id" IS NOT NULL);

-- A partida feita no modelo novo e levada pela volta a uma posição antiga guarda o grupo de onde saiu, a posição antiga
-- e a origem (a nova simulação pareia o fato do modelo novo por ela, sem depender dos ids de grupo do JSON).
ALTER TABLE "RebanhoMigracaoItem" ADD CONSTRAINT "RebanhoMigracaoItem_posterior_check" CHECK ("tipo" <> 'partida_posterior_movida' OR ("registro_original_id" IS NOT NULL AND "posicao_antiga_id" IS NOT NULL AND "origem_id" IS NOT NULL));

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['RebanhoMigracaoModelo', 'RebanhoPosicaoMigrada', 'RebanhoMigracaoItem'];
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
