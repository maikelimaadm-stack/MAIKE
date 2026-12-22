-- MAIKE-RELATORIOS-E-IMPORTADOR — importador de planilhas (a importação, as linhas dela e a correspondência guardada com
-- nome) e o relatório que a pessoa guarda só para ela.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- Só cria: quatro tabelas novas. Nenhuma tabela, linha ou coluna que existe muda.
--
-- Reversão operacional (não executada em produção): DROP das quatro tabelas novas, das linhas para a importação.

-- CreateTable
CREATE TABLE "Importacao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "destino" VARCHAR(40) NOT NULL,
    "operacao" VARCHAR(80) NOT NULL,
    "arquivo_nome" VARCHAR(255) NOT NULL,
    "arquivo_formato" VARCHAR(8) NOT NULL,
    "arquivo_bytes" INTEGER NOT NULL,
    "arquivo_digest" VARCHAR(64) NOT NULL,
    "abas" JSONB NOT NULL,
    "avisos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'LIDA',
    "aba" INTEGER,
    "cabecalho" INTEGER,
    "correspondencia" JSONB,
    "simulacao" JSONB,
    "simulacao_digest" VARCHAR(64),
    "simulacoes" INTEGER NOT NULL DEFAULT 0,
    "simulada_em" TIMESTAMP(3),
    "criado_por" VARCHAR(64) NOT NULL,
    "confirmado_por" VARCHAR(64),
    "confirmado_em" TIMESTAMP(3),
    "gravando_ate" TIMESTAMP(3),
    "concluida_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Importacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportacaoLinha" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "importacao_id" VARCHAR(64) NOT NULL,
    "aba" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "celulas" JSONB NOT NULL,
    "situacao" VARCHAR(12) NOT NULL DEFAULT 'LIDA',
    "corpo" JSONB,
    "motivos" JSONB NOT NULL DEFAULT '[]',
    "avisos" JSONB NOT NULL DEFAULT '[]',
    "recibo" VARCHAR(64) NOT NULL,
    "registro_id" VARCHAR(64),
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "gravada_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportacaoLinha_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModeloDeImportacao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "destino" VARCHAR(40) NOT NULL,
    "nome" VARCHAR(80) NOT NULL,
    "documento" JSONB NOT NULL,
    "criado_por" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModeloDeImportacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RelatorioSalvo" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "nome" VARCHAR(120) NOT NULL,
    "documento" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RelatorioSalvo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Importacao_cliente_id_empresa_id_createdAt_idx" ON "Importacao"("cliente_id", "empresa_id", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Importacao_cliente_id_id_key" ON "Importacao"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "ImportacaoLinha_cliente_id_importacao_id_situacao_idx" ON "ImportacaoLinha"("cliente_id", "importacao_id", "situacao");

-- CreateIndex
CREATE UNIQUE INDEX "ImportacaoLinha_cliente_id_id_key" ON "ImportacaoLinha"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ImportacaoLinha_cliente_id_recibo_key" ON "ImportacaoLinha"("cliente_id", "recibo");

-- CreateIndex
CREATE UNIQUE INDEX "ImportacaoLinha_cliente_id_importacao_id_aba_numero_key" ON "ImportacaoLinha"("cliente_id", "importacao_id", "aba", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "ModeloDeImportacao_cliente_id_id_key" ON "ModeloDeImportacao"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ModeloDeImportacao_cliente_id_destino_nome_key" ON "ModeloDeImportacao"("cliente_id", "destino", "nome");

-- CreateIndex
CREATE UNIQUE INDEX "RelatorioSalvo_cliente_id_id_key" ON "RelatorioSalvo"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RelatorioSalvo_cliente_id_usuario_id_nome_key" ON "RelatorioSalvo"("cliente_id", "usuario_id", "nome");

-- AddForeignKey
ALTER TABLE "Importacao" ADD CONSTRAINT "Importacao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportacaoLinha" ADD CONSTRAINT "ImportacaoLinha_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportacaoLinha" ADD CONSTRAINT "ImportacaoLinha_importacao_fkey" FOREIGN KEY ("cliente_id", "importacao_id") REFERENCES "Importacao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeloDeImportacao" ADD CONSTRAINT "ModeloDeImportacao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RelatorioSalvo" ADD CONSTRAINT "RelatorioSalvo_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Uma gravação por vez: o que se procura antes de dar a vez.
CREATE INDEX "Importacao_gravando_idx" ON "Importacao"("cliente_id", "empresa_id", "destino") WHERE "gravando_ate" IS NOT NULL;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "Importacao" ADD CONSTRAINT "Importacao_situacao_check" CHECK ("situacao" IN ('LIDA', 'MAPEADA', 'SIMULADA', 'GRAVANDO', 'CONCLUIDA', 'CANCELADA'));
ALTER TABLE "Importacao" ADD CONSTRAINT "Importacao_mapeada_check" CHECK ("situacao" IN ('LIDA', 'CANCELADA') OR ("aba" IS NOT NULL AND "cabecalho" IS NOT NULL AND "correspondencia" IS NOT NULL));
ALTER TABLE "Importacao" ADD CONSTRAINT "Importacao_confirmada_check" CHECK ("situacao" NOT IN ('GRAVANDO', 'CONCLUIDA') OR ("simulacao_digest" IS NOT NULL AND "confirmado_por" IS NOT NULL AND "confirmado_em" IS NOT NULL));
ALTER TABLE "ImportacaoLinha" ADD CONSTRAINT "ImportacaoLinha_situacao_check" CHECK ("situacao" IN ('LIDA', 'PRONTA', 'DUPLICADA', 'ERRO', 'PULADA', 'GRAVADA', 'RECUSADA'));
ALTER TABLE "ImportacaoLinha" ADD CONSTRAINT "ImportacaoLinha_gravada_check" CHECK (("situacao" = 'GRAVADA') = ("registro_id" IS NOT NULL));
ALTER TABLE "ImportacaoLinha" ADD CONSTRAINT "ImportacaoLinha_pronta_check" CHECK ("situacao" <> 'PRONTA' OR "corpo" IS NOT NULL);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['Importacao', 'ImportacaoLinha', 'ModeloDeImportacao', 'RelatorioSalvo'];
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
