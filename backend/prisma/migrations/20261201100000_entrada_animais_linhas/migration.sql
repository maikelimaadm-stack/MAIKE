-- MAIKE-REBANHO-PASTO-CATEGORIA, etapa 2 — ENTRADA DE ANIMAIS com várias categorias e a COMPRA melhorada. Plano,
-- decisão e relatório em docs/engineering/ (REBANHO-PASTO-CATEGORIA-ORIGEM-*.md). O número da decisão fica FORA deste
-- arquivo de propósito: renumerar a decisão nunca muda o checksum aplicado.
--
-- EXPAND-ONLY (classificador `premergeMigrateLib.classificarMigrations`):
--  - tabela NOVA "CADANIMAISLINHA": as linhas da entrada, uma por categoria (cabeças, peso de chegada e de origem,
--    raça, idade, sistema). A entrada (o cabeçalho) continua sendo a linha de "Lote" — que vira "CADANIMAIS" na
--    etapa 3, junto com a limpeza das colunas antigas (CONTRACT próprio);
--  - 8 colunas ANULÁVEIS, sem DEFAULT, em "Lote" (a compra): pesos totais na origem e na chegada, forma e valor do
--    preço, comissão, outras despesas, divisor da arroba e a conta a pagar gerada.
-- Nenhuma coluna existente é tocada e nenhum dado é migrado: entrada antiga sem linha é lida pelo serviço como UMA
-- linha feita das próprias colunas (mesmos números de antes).
--
-- Escopo garantido pelo banco: toda FK é composta pelo tenant; a linha aponta para a entrada por (cliente_id,
-- entrada_id) com ON DELETE CASCADE (a entrada sem histórico é apagada de vez junto com as linhas) e para a empresa
-- por (cliente_id, empresa_id), Restrict.
--
-- Reversão operacional (não executada em produção): DROP TABLE "CADANIMAISLINHA" e DROP COLUMN das 8 colunas novas
-- (nenhuma tabela antiga depende delas).

-- CreateTable
CREATE TABLE "CADANIMAISLINHA" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "entrada_id" VARCHAR(64) NOT NULL,
    "ordem" INTEGER NOT NULL,
    "categoria" VARCHAR(128) NOT NULL,
    "sexo" VARCHAR(32),
    "categoria_manejo_id" VARCHAR(64),
    "categoria_manejo_nome" VARCHAR(255),
    "cabecas" INTEGER NOT NULL,
    "peso_medio_kg" DECIMAL(14,4),
    "peso_origem_medio_kg" DECIMAL(14,4),
    "raca" VARCHAR(128),
    "idade_media_meses" INTEGER,
    "sistema_produtivo" VARCHAR(128),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CADANIMAISLINHA_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CADANIMAISLINHA_cliente_id_empresa_id_entrada_id_idx" ON "CADANIMAISLINHA"("cliente_id", "empresa_id", "entrada_id");

-- CreateIndex
CREATE UNIQUE INDEX "CADANIMAISLINHA_cliente_id_id_key" ON "CADANIMAISLINHA"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CADANIMAISLINHA_cliente_id_entrada_id_ordem_key" ON "CADANIMAISLINHA"("cliente_id", "entrada_id", "ordem");

-- AddForeignKey
ALTER TABLE "CADANIMAISLINHA" ADD CONSTRAINT "CADANIMAISLINHA_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CADANIMAISLINHA" ADD CONSTRAINT "CADANIMAISLINHA_cliente_id_empresa_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "Empresa"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CADANIMAISLINHA" ADD CONSTRAINT "CADANIMAISLINHA_cliente_id_entrada_id_fkey" FOREIGN KEY ("cliente_id", "entrada_id") REFERENCES "Lote"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Forma: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "CADANIMAISLINHA" ADD CONSTRAINT "CADANIMAISLINHA_cabecas_check" CHECK ("cabecas" > 0);

ALTER TABLE "CADANIMAISLINHA" ADD CONSTRAINT "CADANIMAISLINHA_pesos_check" CHECK (("peso_medio_kg" IS NULL OR "peso_medio_kg" > 0) AND ("peso_origem_medio_kg" IS NULL OR "peso_origem_medio_kg" > 0));

ALTER TABLE "CADANIMAISLINHA" ADD CONSTRAINT "CADANIMAISLINHA_ordem_check" CHECK ("ordem" >= 0);

-- AlterTable: a compra da entrada (anuláveis, sem DEFAULT; o serviço confere forma e faixa)
ALTER TABLE "Lote" ADD COLUMN "peso_origem_total_kg" DECIMAL(14,4);

ALTER TABLE "Lote" ADD COLUMN "peso_chegada_total_kg" DECIMAL(14,4);

ALTER TABLE "Lote" ADD COLUMN "preco_forma" VARCHAR(16);

ALTER TABLE "Lote" ADD COLUMN "preco_valor" DECIMAL(14,4);

ALTER TABLE "Lote" ADD COLUMN "valor_comissao" DECIMAL(14,4);

ALTER TABLE "Lote" ADD COLUMN "valor_outras_despesas" DECIMAL(14,4);

ALTER TABLE "Lote" ADD COLUMN "divisor_arroba" DECIMAL(6,2);

ALTER TABLE "Lote" ADD COLUMN "operacao_financeira_id" VARCHAR(64);

-- Supabase Data API: mesmo padrão das migrations anteriores — REVOKE de
-- anon/authenticated, RLS ligado sem FORCE e política só para o papel do backend.
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['CADANIMAISLINHA'];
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
