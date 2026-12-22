-- MAK IA — os documentos que a pessoa manda para a conversa (foto, PDF, planilha) e a conversa por um canal de fora
-- (WhatsApp): quem é cada número, o código que liga o número à pessoa, a fila do que chegou, o que saiu e o que espera o
-- Confirmar. O arquivo em si fica no depósito PRIVADO, nunca nestas tabelas.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only: seis tabelas novas, vazias. Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--   - o mesmo arquivo não entra duas vezes: unique [cliente_id, empresa_id, usuario_id, sha256].
--   - uma identidade do canal só vale para UMA pessoa por vez, no sistema inteiro: índices únicos parciais, sem o cliente
--     na frente de propósito (o mesmo número em dois clientes é o que eles impedem).
--   - o mesmo aviso não entra duas vezes: unique [cliente_id, canal, conta, id_externo].
--   - FK RESTRICT para o Cliente e, na fila e nos envios, para o vínculo do mesmo cliente. CHECKs dos domínios. RLS como
--     as tabelas novas.
--
-- Reversão operacional (não executada em produção): DROP TABLE "PropostaCanal", "EnvioCanal", "MensagemCanal",
-- "CodigoCanal", "VinculoCanal", "DocumentoAssistente" (e esvaziar o depósito).

-- CreateTable
CREATE TABLE "DocumentoAssistente" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "canal" VARCHAR(16) NOT NULL DEFAULT 'chat',
    "nome" VARCHAR(200) NOT NULL,
    "formato" VARCHAR(16) NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "caminho" VARCHAR(300) NOT NULL,
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'recebido',
    "leitura" JSONB,
    "lido_em" TIMESTAMP(3),
    "usos" JSONB NOT NULL DEFAULT '[]',
    "expira_em" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentoAssistente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentoAssistente_cliente_id_expira_em_idx" ON "DocumentoAssistente"("cliente_id", "expira_em");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoAssistente_cliente_id_id_key" ON "DocumentoAssistente"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoAssistente_cliente_id_empresa_id_usuario_id_sha256_key" ON "DocumentoAssistente"("cliente_id", "empresa_id", "usuario_id", "sha256");

-- AddForeignKey
ALTER TABLE "DocumentoAssistente" ADD CONSTRAINT "DocumentoAssistente_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "DocumentoAssistente" ADD CONSTRAINT "DocumentoAssistente_situacao_check" CHECK ("situacao" IN ('recebido', 'lendo', 'lido', 'nao_lido'));

ALTER TABLE "DocumentoAssistente" ADD CONSTRAINT "DocumentoAssistente_tamanho_check" CHECK ("tamanho" > 0);

-- CreateTable
CREATE TABLE "VinculoCanal" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64),
    "canal" VARCHAR(16) NOT NULL,
    "conta" VARCHAR(128) NOT NULL,
    "usuario_canal" VARCHAR(200),
    "telefone" VARCHAR(32),
    "epoca_cliente" INTEGER NOT NULL,
    "epoca_usuario" INTEGER NOT NULL,
    "revogado_em" TIMESTAMP(3),
    "revogado_por" VARCHAR(64),
    "ultimo_uso_em" TIMESTAMP(3),
    "avisos" VARCHAR(16) NOT NULL DEFAULT 'nenhum',
    "avisos_desde" TIMESTAMP(3),
    "avisos_olhado_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VinculoCanal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodigoCanal" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "canal" VARCHAR(16) NOT NULL,
    "resumo" VARCHAR(64) NOT NULL,
    "epoca_cliente" INTEGER NOT NULL,
    "epoca_usuario" INTEGER NOT NULL,
    "expira_em" TIMESTAMP(3) NOT NULL,
    "usado_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CodigoCanal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MensagemCanal" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "vinculo_id" VARCHAR(64) NOT NULL,
    "canal" VARCHAR(16) NOT NULL,
    "conta" VARCHAR(128) NOT NULL,
    "id_externo" VARCHAR(256) NOT NULL,
    "tipo" VARCHAR(16) NOT NULL,
    "conteudo" JSONB,
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'pendente',
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "enviada_em" TIMESTAMP(3) NOT NULL,
    "disponivel_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pega_em" TIMESTAMP(3),
    "erro" VARCHAR(200),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MensagemCanal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EnvioCanal" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64),
    "vinculo_id" VARCHAR(64) NOT NULL,
    "canal" VARCHAR(16) NOT NULL,
    "modo" VARCHAR(16) NOT NULL,
    "responde_a" VARCHAR(64),
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "avisos" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "corpo" JSONB NOT NULL,
    "situacao" VARCHAR(16) NOT NULL DEFAULT 'pendente',
    "id_externo" VARCHAR(256),
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "disponivel_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cobrada" BOOLEAN,
    "categoria" VARCHAR(32),
    "erro" VARCHAR(200),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EnvioCanal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropostaCanal" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "canal" VARCHAR(16) NOT NULL,
    "versao" INTEGER NOT NULL DEFAULT 1,
    "estado" VARCHAR(16) NOT NULL DEFAULT 'aberta',
    "operacao" VARCHAR(80) NOT NULL,
    "corpo" JSONB NOT NULL,
    "linhas" JSONB NOT NULL,
    "expira_em" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropostaCanal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VinculoCanal_cliente_id_usuario_id_idx" ON "VinculoCanal"("cliente_id", "usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "VinculoCanal_cliente_id_id_key" ON "VinculoCanal"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "CodigoCanal_cliente_id_usuario_id_idx" ON "CodigoCanal"("cliente_id", "usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "CodigoCanal_cliente_id_id_key" ON "CodigoCanal"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CodigoCanal_cliente_id_resumo_key" ON "CodigoCanal"("cliente_id", "resumo");

-- CreateIndex
CREATE INDEX "MensagemCanal_cliente_id_vinculo_id_createdAt_idx" ON "MensagemCanal"("cliente_id", "vinculo_id", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MensagemCanal_cliente_id_id_key" ON "MensagemCanal"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MensagemCanal_cliente_id_canal_conta_id_externo_key" ON "MensagemCanal"("cliente_id", "canal", "conta", "id_externo");

-- CreateIndex
CREATE INDEX "EnvioCanal_cliente_id_vinculo_id_createdAt_idx" ON "EnvioCanal"("cliente_id", "vinculo_id", "createdAt");

-- CreateIndex
CREATE INDEX "EnvioCanal_cliente_id_id_externo_idx" ON "EnvioCanal"("cliente_id", "id_externo");

-- CreateIndex
CREATE UNIQUE INDEX "EnvioCanal_cliente_id_id_key" ON "EnvioCanal"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "PropostaCanal_cliente_id_usuario_id_canal_estado_idx" ON "PropostaCanal"("cliente_id", "usuario_id", "canal", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "PropostaCanal_cliente_id_id_key" ON "PropostaCanal"("cliente_id", "id");

-- AddForeignKey
ALTER TABLE "VinculoCanal" ADD CONSTRAINT "VinculoCanal_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodigoCanal" ADD CONSTRAINT "CodigoCanal_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MensagemCanal" ADD CONSTRAINT "MensagemCanal_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MensagemCanal" ADD CONSTRAINT "MensagemCanal_vinculo_fkey" FOREIGN KEY ("cliente_id", "vinculo_id") REFERENCES "VinculoCanal"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnvioCanal" ADD CONSTRAINT "EnvioCanal_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnvioCanal" ADD CONSTRAINT "EnvioCanal_vinculo_fkey" FOREIGN KEY ("cliente_id", "vinculo_id") REFERENCES "VinculoCanal"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropostaCanal" ADD CONSTRAINT "PropostaCanal_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Uma identidade, uma pessoa: só entre os vínculos que valem.
CREATE UNIQUE INDEX "VinculoCanal_usuario_canal_vale_key" ON "VinculoCanal"("canal", "conta", "usuario_canal") WHERE "revogado_em" IS NULL AND "usuario_canal" IS NOT NULL;

CREATE UNIQUE INDEX "VinculoCanal_telefone_vale_key" ON "VinculoCanal"("canal", "conta", "telefone") WHERE "revogado_em" IS NULL AND "telefone" IS NOT NULL;

-- A passada da fila olha todos os clientes, só o que falta.
CREATE INDEX "MensagemCanal_a_tratar_idx" ON "MensagemCanal"("disponivel_em") WHERE "situacao" IN ('pendente', 'tratando');

CREATE INDEX "EnvioCanal_a_enviar_idx" ON "EnvioCanal"("disponivel_em") WHERE "situacao" IN ('pendente', 'enviando');

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "VinculoCanal" ADD CONSTRAINT "VinculoCanal_identidade_check" CHECK ("usuario_canal" IS NOT NULL OR "telefone" IS NOT NULL);

ALTER TABLE "VinculoCanal" ADD CONSTRAINT "VinculoCanal_avisos_check" CHECK ("avisos" IN ('nenhum', 'criticos', 'todos'));

ALTER TABLE "MensagemCanal" ADD CONSTRAINT "MensagemCanal_situacao_check" CHECK ("situacao" IN ('pendente', 'tratando', 'tratada', 'falhou'));

ALTER TABLE "EnvioCanal" ADD CONSTRAINT "EnvioCanal_situacao_check" CHECK ("situacao" IN ('pendente', 'enviando', 'enviada', 'entregue', 'lida', 'falhou', 'incerta'));

ALTER TABLE "EnvioCanal" ADD CONSTRAINT "EnvioCanal_modo_check" CHECK ("modo" IN ('simulado', 'teste', 'producao'));

ALTER TABLE "PropostaCanal" ADD CONSTRAINT "PropostaCanal_estado_check" CHECK ("estado" IN ('aberta', 'corrigindo', 'executando', 'feita', 'incerta', 'cancelada', 'substituida'));

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['DocumentoAssistente', 'VinculoCanal', 'CodigoCanal', 'MensagemCanal', 'EnvioCanal', 'PropostaCanal'];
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
