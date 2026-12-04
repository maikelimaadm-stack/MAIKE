-- ATIVIDADES-A — Tipo de atividade (recomeço do zero depois da D-PROD-383, que apagou o TipoAtividade antigo).
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - tabela nova "TipoAtividade" (o serviço feito na área), irmã do TipoTarefa debaixo do GrupoAtividade, com
--     cliente_id, FK composta para o grupo, índices tenant-first, CHECKs de domínio e RLS como as tabelas novas;
--   - 2 colunas ANULÁVEIS, sem DEFAULT, na tabela antiga "TipoTarefa" ("Gera atividade", opcional) e a FK composta
--     (cliente_id, tipo_atividade_id) para a tabela nova, ON DELETE RESTRICT. Nenhuma linha muda de valor.
-- Nenhum DROP, RENAME, ALTER COLUMN, CHECK em tabela antiga ou DML.
--
-- Reversão operacional (não executada em produção): DROP da FK e das 2 colunas do TipoTarefa e DROP TABLE do TipoAtividade.

-- CreateTable
CREATE TABLE "TipoAtividade" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "nome" VARCHAR(255) NOT NULL,
    "grupo_atividade_id" VARCHAR(64) NOT NULL,
    "grupo_atividade_nome" VARCHAR(255) NOT NULL,
    "vale_para" VARCHAR(16) NOT NULL DEFAULT 'PASTAGEM',
    "medido_em" VARCHAR(16) NOT NULL DEFAULT 'HA',
    "pede_produto" BOOLEAN NOT NULL DEFAULT false,
    "pede_maquina" BOOLEAN NOT NULL DEFAULT false,
    "pede_mao_de_obra" BOOLEAN NOT NULL DEFAULT false,
    "tem_carencia" BOOLEAN NOT NULL DEFAULT false,
    "dias_carencia" INTEGER,
    "descricao" VARCHAR(2000),
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TipoAtividade_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TipoAtividade_cliente_id_grupo_atividade_id_idx" ON "TipoAtividade"("cliente_id", "grupo_atividade_id");

-- CreateIndex
CREATE INDEX "TipoAtividade_cliente_id_ativo_idx" ON "TipoAtividade"("cliente_id", "ativo");

-- CreateIndex
CREATE UNIQUE INDEX "TipoAtividade_cliente_id_id_key" ON "TipoAtividade"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TipoAtividade_cliente_id_grupo_atividade_id_nome_key" ON "TipoAtividade"("cliente_id", "grupo_atividade_id", "nome");

-- AddForeignKey
ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_cliente_id_grupo_atividade_id_fkey" FOREIGN KEY ("cliente_id", "grupo_atividade_id") REFERENCES "GrupoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domínios: o serviço valida antes com mensagem clara; o banco é a última barreira.
ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_vale_para_check" CHECK ("vale_para" IN ('PASTAGEM', 'LAVOURA', 'AMBOS'));

ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_medido_em_check" CHECK ("medido_em" IN ('HA', 'HORA', 'METRO', 'UNIDADE'));

-- Carência: com "sim", os dias são obrigatórios e de 1 a 365; com "não", ficam vazios.
ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_carencia_check" CHECK (("tem_carencia" AND "dias_carencia" BETWEEN 1 AND 365) OR (NOT "tem_carencia" AND "dias_carencia" IS NULL));

-- AlterTable ("Gera atividade" no Tipo de tarefa: opcional, vazio = a tarefa só conclui)
ALTER TABLE "TipoTarefa" ADD COLUMN "tipo_atividade_id" VARCHAR(64);

-- AlterTable
ALTER TABLE "TipoTarefa" ADD COLUMN "tipo_atividade_nome" VARCHAR(255);

-- CreateIndex
CREATE INDEX "TipoTarefa_cliente_id_tipo_atividade_id_idx" ON "TipoTarefa"("cliente_id", "tipo_atividade_id");

-- AddForeignKey
ALTER TABLE "TipoTarefa" ADD CONSTRAINT "TipoTarefa_cliente_id_tipo_atividade_id_fkey" FOREIGN KEY ("cliente_id", "tipo_atividade_id") REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['TipoAtividade'];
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
