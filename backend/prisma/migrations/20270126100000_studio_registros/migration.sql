-- MAK STUDIO — os registros dos módulos criados sem programar: o registro, o índice dos campos de filtro e ordem, o pedido
-- simulado de cada integração e as fotos.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "RegistroStudio": uma linha por registro; `valores` é o documento conferido; `versao` é a trava de edição
--     ao mesmo tempo; `ambiente` separa teste de real.
--   - tabela nova "RegistroStudioIndice": uma linha por valor de campo de filtro, ordem ou cadastro, refeita com o registro.
--     `texto` compara byte a byte (já vem sem acento e minúsculo). Quatro índices parciais, um por coluna de valor.
--   - tabela nova "RegistroStudioEfeito": o pedido de integração, hoje só simulado; "chave" impede repetir.
--   - tabela nova "RegistroStudioArquivo": a foto do registro, até 700 KB.
--   - uniques e índices tenant-first. FKs: RESTRICT para o Cliente, a empresa e a definição; as três filhas saem com o registro
--     (CASCADE), sempre com o cliente junto, e o índice também com a empresa. CHECKs: ambiente, situação, números positivos, documentos no formato certo e
--     tamanho da foto. RLS como as tabelas novas.
-- Nenhum DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção): DROP TABLE "RegistroStudioArquivo", "RegistroStudioEfeito",
-- "RegistroStudioIndice", "RegistroStudio".

-- CreateTable
CREATE TABLE "RegistroStudio" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "definicao_id" VARCHAR(64) NOT NULL,
    "ambiente" VARCHAR(8) NOT NULL,
    "numero" INTEGER NOT NULL,
    "versao" INTEGER NOT NULL DEFAULT 1,
    "versao_criacao" INTEGER NOT NULL,
    "versao_atual" INTEGER NOT NULL,
    "versao_indice" INTEGER NOT NULL,
    "situacao" VARCHAR(24) NOT NULL DEFAULT 'aberto',
    "valores" JSONB NOT NULL,
    "titulo" VARCHAR(200) NOT NULL,
    "busca" VARCHAR(4000) NOT NULL,
    "revisar" JSONB NOT NULL DEFAULT '[]',
    "motivo" VARCHAR(300),
    "criado_por" VARCHAR(64) NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL,
    "alterado_por" VARCHAR(64) NOT NULL,
    "alterado_em" TIMESTAMP(3) NOT NULL,
    "excluido_em" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistroStudio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistroStudioIndice" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "registro_id" VARCHAR(64) NOT NULL,
    "campo_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "definicao_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "ambiente" VARCHAR(8) NOT NULL,
    "sequencia" INTEGER NOT NULL,
    "numero" DECIMAL(40,10),
    "data" TIMESTAMP(3),
    "texto" VARCHAR(190) COLLATE "C",
    "codigo" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistroStudioIndice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistroStudioEfeito" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "registro_id" VARCHAR(64) NOT NULL,
    "chave" VARCHAR(160) NOT NULL,
    "integracao_id" VARCHAR(64) NOT NULL,
    "tipo" VARCHAR(64) NOT NULL,
    "modo" VARCHAR(16) NOT NULL,
    "estado" VARCHAR(16) NOT NULL,
    "pedido" JSONB NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistroStudioEfeito_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistroStudioArquivo" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "registro_id" VARCHAR(64) NOT NULL,
    "campo_id" VARCHAR(64) NOT NULL,
    "mime" VARCHAR(32) NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "conteudo" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistroStudioArquivo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RegistroStudio_alterado_idx" ON "RegistroStudio"("cliente_id", "definicao_id", "empresa_id", "ambiente", "alterado_em", "id");

-- CreateIndex
CREATE INDEX "RegistroStudio_criado_idx" ON "RegistroStudio"("cliente_id", "definicao_id", "empresa_id", "ambiente", "criado_em", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "RegistroStudio_cliente_id_id_key" ON "RegistroStudio"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RegistroStudio_cliente_id_empresa_id_id_key" ON "RegistroStudio"("cliente_id", "empresa_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RegistroStudio_numero_key" ON "RegistroStudio"("cliente_id", "definicao_id", "empresa_id", "ambiente", "numero");

-- CreateIndex
CREATE INDEX "RegistroStudioIndice_cliente_id_registro_id_idx" ON "RegistroStudioIndice"("cliente_id", "registro_id");

-- CreateIndex
CREATE INDEX "RegistroStudioEfeito_cliente_id_registro_id_idx" ON "RegistroStudioEfeito"("cliente_id", "registro_id");

-- CreateIndex
CREATE UNIQUE INDEX "RegistroStudioEfeito_cliente_id_chave_key" ON "RegistroStudioEfeito"("cliente_id", "chave");

-- CreateIndex
CREATE INDEX "RegistroStudioArquivo_cliente_id_registro_id_idx" ON "RegistroStudioArquivo"("cliente_id", "registro_id");

-- CreateIndex
CREATE UNIQUE INDEX "RegistroStudioArquivo_cliente_id_id_key" ON "RegistroStudioArquivo"("cliente_id", "id");

-- AddForeignKey
ALTER TABLE "RegistroStudio" ADD CONSTRAINT "RegistroStudio_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroStudio" ADD CONSTRAINT "RegistroStudio_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroStudio" ADD CONSTRAINT "RegistroStudio_cliente_id_definicao_id_fkey" FOREIGN KEY ("cliente_id", "definicao_id") REFERENCES "Definicao"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroStudioIndice" ADD CONSTRAINT "RegistroStudioIndice_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroStudioIndice" ADD CONSTRAINT "RegistroStudioIndice_cliente_id_empresa_id_registro_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "registro_id") REFERENCES "RegistroStudio"("cliente_id", "empresa_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroStudioEfeito" ADD CONSTRAINT "RegistroStudioEfeito_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroStudioEfeito" ADD CONSTRAINT "RegistroStudioEfeito_cliente_id_registro_id_fkey" FOREIGN KEY ("cliente_id", "registro_id") REFERENCES "RegistroStudio"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroStudioArquivo" ADD CONSTRAINT "RegistroStudioArquivo_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistroStudioArquivo" ADD CONSTRAINT "RegistroStudioArquivo_cliente_id_registro_id_fkey" FOREIGN KEY ("cliente_id", "registro_id") REFERENCES "RegistroStudio"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Índices parciais: cada linha do índice está em no máximo dois deles (o Prisma não declara índice parcial).
CREATE INDEX "RegistroStudioIndice_numero_idx" ON "RegistroStudioIndice"("cliente_id", "definicao_id", "empresa_id", "ambiente", "campo_id", "numero", "sequencia") WHERE "numero" IS NOT NULL;

CREATE INDEX "RegistroStudioIndice_data_idx" ON "RegistroStudioIndice"("cliente_id", "definicao_id", "empresa_id", "ambiente", "campo_id", "data", "sequencia") WHERE "data" IS NOT NULL;

CREATE INDEX "RegistroStudioIndice_texto_idx" ON "RegistroStudioIndice"("cliente_id", "definicao_id", "empresa_id", "ambiente", "campo_id", "texto", "sequencia") WHERE "texto" IS NOT NULL;

CREATE INDEX "RegistroStudioIndice_codigo_idx" ON "RegistroStudioIndice"("cliente_id", "definicao_id", "empresa_id", "ambiente", "campo_id", "codigo", "sequencia") WHERE "codigo" IS NOT NULL;

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "RegistroStudio" ADD CONSTRAINT "RegistroStudio_dominio_check" CHECK ("ambiente" IN ('teste', 'real') AND "situacao" IN ('aberto', 'aguardando_aprovacao', 'recusado', 'confirmado', 'cancelado') AND "numero" >= 1 AND "versao" >= 1);

ALTER TABLE "RegistroStudio" ADD CONSTRAINT "RegistroStudio_documento_check" CHECK (jsonb_typeof("valores") = 'object' AND jsonb_typeof("revisar") = 'array');

ALTER TABLE "RegistroStudioIndice" ADD CONSTRAINT "RegistroStudioIndice_valor_check" CHECK (num_nonnulls("numero", "data", "texto", "codigo") >= 1);

ALTER TABLE "RegistroStudioEfeito" ADD CONSTRAINT "RegistroStudioEfeito_estado_check" CHECK ("modo" = 'simulado' AND "estado" IN ('simulado', 'desfeito'));

ALTER TABLE "RegistroStudioArquivo" ADD CONSTRAINT "RegistroStudioArquivo_foto_check" CHECK ("mime" IN ('image/jpeg', 'image/png', 'image/webp') AND "tamanho" BETWEEN 1 AND 716800);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['RegistroStudio', 'RegistroStudioIndice', 'RegistroStudioEfeito', 'RegistroStudioArquivo'];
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
