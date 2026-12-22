-- MAIKE-AUTOMACOES-COM-CONDICAO — a automação passa a rodar uma regra publicada, com condição; nasce o histórico das
-- rodadas, a proposta que uma pessoa confirma e a central de avisos (lido, arquivado, adiado, preferências).
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- Só acrescenta: quatro tabelas novas e colunas novas com padrão em "Automacao" e "AvisoInterno". Nenhuma linha gravada
-- muda e nenhum dado é apagado. A única troca é o CHECK da ação, que passa a aceitar também 'regra' (fica mais largo).
--
-- Reversão operacional (não executada em produção): DROP das quatro tabelas novas; as colunas novas podem ficar.

-- AlterTable
ALTER TABLE "Automacao" ADD COLUMN     "definicao_id" VARCHAR(64),
ADD COLUMN     "definicao_versao" INTEGER,
ADD COLUMN     "falhas" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "situacoes" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "AvisoInterno" ADD COLUMN     "campos" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "categoria" VARCHAR(20) NOT NULL DEFAULT 'informacao',
ADD COLUMN     "dados" JSONB,
ADD COLUMN     "destinatarios" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "fonte" VARCHAR(80),
ADD COLUMN     "prioridade" VARCHAR(8) NOT NULL DEFAULT 'normal',
ADD COLUMN     "registro_id" VARCHAR(64),
ADD COLUMN     "registro_tipo" VARCHAR(80),
ADD COLUMN     "resolvido_em" TIMESTAMP(3),
ADD COLUMN     "situacoes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "AutomacaoExecucao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "automacao_id" VARCHAR(64) NOT NULL,
    "versao" INTEGER,
    "resultado" VARCHAR(16) NOT NULL,
    "fatos" INTEGER NOT NULL DEFAULT 0,
    "encontradas" INTEGER NOT NULL DEFAULT 0,
    "avisos" INTEGER NOT NULL DEFAULT 0,
    "propostas" INTEGER NOT NULL DEFAULT 0,
    "duracao_ms" INTEGER NOT NULL DEFAULT 0,
    "erro" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomacaoExecucao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropostaAutomacao" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "automacao_id" VARCHAR(64),
    "versao" INTEGER,
    "operacao" VARCHAR(80) NOT NULL,
    "titulo" VARCHAR(160) NOT NULL,
    "url" VARCHAR(255) NOT NULL,
    "corpo" JSONB NOT NULL,
    "fonte" VARCHAR(80) NOT NULL,
    "campos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'PENDENTE',
    "chave" VARCHAR(200) NOT NULL,
    "origem" VARCHAR(64) NOT NULL,
    "vence_em" TIMESTAMP(3) NOT NULL,
    "decidida_por" VARCHAR(64),
    "decidida_em" TIMESTAMP(3),
    "resultado" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropostaAutomacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvisoDaPessoa" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "aviso_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "lido_em" TIMESTAMP(3),
    "arquivado_em" TIMESTAMP(3),
    "adiado_ate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AvisoDaPessoa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreferenciaDeAviso" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "desligadas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "silencio_de" SMALLINT,
    "silencio_ate" SMALLINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PreferenciaDeAviso_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AutomacaoExecucao_cliente_id_automacao_id_createdAt_idx" ON "AutomacaoExecucao"("cliente_id", "automacao_id", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AutomacaoExecucao_cliente_id_id_key" ON "AutomacaoExecucao"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "PropostaAutomacao_cliente_id_empresa_id_situacao_createdAt_idx" ON "PropostaAutomacao"("cliente_id", "empresa_id", "situacao", "createdAt");

-- CreateIndex
CREATE INDEX "PropostaAutomacao_cliente_id_automacao_id_idx" ON "PropostaAutomacao"("cliente_id", "automacao_id");

-- CreateIndex
CREATE UNIQUE INDEX "PropostaAutomacao_cliente_id_id_key" ON "PropostaAutomacao"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PropostaAutomacao_cliente_id_chave_key" ON "PropostaAutomacao"("cliente_id", "chave");

-- CreateIndex
CREATE INDEX "AvisoDaPessoa_cliente_id_aviso_id_idx" ON "AvisoDaPessoa"("cliente_id", "aviso_id");

-- CreateIndex
CREATE UNIQUE INDEX "AvisoDaPessoa_cliente_id_id_key" ON "AvisoDaPessoa"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AvisoDaPessoa_cliente_id_usuario_id_aviso_id_key" ON "AvisoDaPessoa"("cliente_id", "usuario_id", "aviso_id");

-- CreateIndex
CREATE UNIQUE INDEX "PreferenciaDeAviso_cliente_id_id_key" ON "PreferenciaDeAviso"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PreferenciaDeAviso_cliente_id_usuario_id_key" ON "PreferenciaDeAviso"("cliente_id", "usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "Automacao_cliente_id_definicao_id_empresa_id_key" ON "Automacao"("cliente_id", "definicao_id", "empresa_id");

-- AddForeignKey
ALTER TABLE "AutomacaoExecucao" ADD CONSTRAINT "AutomacaoExecucao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomacaoExecucao" ADD CONSTRAINT "AutomacaoExecucao_automacao_fkey" FOREIGN KEY ("cliente_id", "automacao_id") REFERENCES "Automacao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropostaAutomacao" ADD CONSTRAINT "PropostaAutomacao_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropostaAutomacao" ADD CONSTRAINT "PropostaAutomacao_automacao_fkey" FOREIGN KEY ("cliente_id", "automacao_id") REFERENCES "Automacao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisoDaPessoa" ADD CONSTRAINT "AvisoDaPessoa_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisoDaPessoa" ADD CONSTRAINT "AvisoDaPessoa_aviso_fkey" FOREIGN KEY ("cliente_id", "aviso_id") REFERENCES "AvisoInterno"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreferenciaDeAviso" ADD CONSTRAINT "PreferenciaDeAviso_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Índices parciais: uma proposta em aberto por situação; o que o agendador procura a cada passada.
CREATE UNIQUE INDEX "PropostaAutomacao_em_aberto_key" ON "PropostaAutomacao"("cliente_id", "automacao_id", "origem") WHERE "situacao" IN ('PENDENTE', 'CONFIRMANDO');
CREATE INDEX "PropostaAutomacao_a_vencer_idx" ON "PropostaAutomacao"("vence_em") WHERE "situacao" = 'PENDENTE';
CREATE INDEX "AvisoInterno_em_aberto_idx" ON "AvisoInterno"("cliente_id", "automacao_id") WHERE "resolvido_em" IS NULL;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "Automacao" DROP CONSTRAINT "Automacao_acao_check";
ALTER TABLE "Automacao" ADD CONSTRAINT "Automacao_acao_check" CHECK ("acao" IN ('aviso_eventos', 'aviso_reposicao', 'regra'));
ALTER TABLE "Automacao" ADD CONSTRAINT "Automacao_regra_check" CHECK (("acao" = 'regra') = ("definicao_id" IS NOT NULL AND "definicao_versao" IS NOT NULL));
ALTER TABLE "AvisoInterno" ADD CONSTRAINT "AvisoInterno_prioridade_check" CHECK ("prioridade" IN ('normal', 'alta', 'critica'));
ALTER TABLE "PropostaAutomacao" ADD CONSTRAINT "PropostaAutomacao_situacao_check" CHECK ("situacao" IN ('PENDENTE', 'CONFIRMANDO', 'CONFIRMADA', 'RECUSADA', 'VENCIDA', 'ENCERRADA'));
ALTER TABLE "PreferenciaDeAviso" ADD CONSTRAINT "PreferenciaDeAviso_silencio_check" CHECK (("silencio_de" IS NULL AND "silencio_ate" IS NULL) OR ("silencio_de" BETWEEN 0 AND 23 AND "silencio_ate" BETWEEN 0 AND 23 AND "silencio_de" <> "silencio_ate"));

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['AutomacaoExecucao', 'PropostaAutomacao', 'AvisoDaPessoa', 'PreferenciaDeAviso'];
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
