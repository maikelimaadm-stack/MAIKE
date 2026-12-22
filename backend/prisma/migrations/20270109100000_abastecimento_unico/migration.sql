-- ABASTECIMENTO-UNICO — um abastecimento só ("AbastecimentoBem"), lançado pelo menu ou pelo mapa: passa a guardar a
-- atividade em que a máquina estava, quem abasteceu, o setor e a área, e o tanque e a leitura do medidor deixam de ser
-- obrigatórios. Decisão, runbook e relatório em docs/engineering/ (MAIKE-ABASTECIMENTO-UNICO-*.md). O número da decisão
-- fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS). É ADITIVA para os dados: nenhuma linha muda
-- de valor, nenhuma coluna ou tabela sai ou muda de nome, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa, em
-- tabela antiga, DROP NOT NULL, coluna alargada, CHECK trocado e FK. Nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): lock_timeout 5s e statement_timeout 120s locais à
--      transação, a trava consultiva do prisma migrate (72707369), o estado esperado (as tabelas existem, nenhuma coluna
--      nova existe, tanque_id ainda NOT NULL, observacao ainda VARCHAR(500) e o CHECK do medidor ainda exigindo a
--      leitura) e "AbastecimentoBem" travada em ACCESS EXCLUSIVE até o COMMIT;
--   2. as instruções pinadas: 9 colunas novas anuláveis e sem DEFAULT, tanque_id passa a anulável, observacao vai de 500
--      para 2000 caracteres (o limite do diário da máquina), o CHECK do medidor volta aceitando o contador SEM leitura
--      (toda linha gravada atende ao novo, que só alarga), o CHECK dos vínculos e as 6 FKs RESTRICT pelo cliente;
--   3. o resto pela allowlist EXPAND: 6 índices não únicos, pelo cliente.
--
-- Reversão operacional (não executada): numa migration nova, com nenhuma linha usando o que foi aberto.

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '120s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."AbastecimentoBem"') IS NULL
     OR to_regclass('public."MaquinaServico"') IS NULL
     OR to_regclass('public."ApontamentoAtividade"') IS NULL
     OR to_regclass('public."Fornecedor"') IS NULL
     OR to_regclass('public."Setor"') IS NULL
     OR to_regclass('public."AreaPastagem"') IS NULL THEN
    RAISE EXCEPTION 'abastecimento_unico: tabela ausente: schema fora do esperado; nada foi alterado';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'AbastecimentoBem'
               AND column_name IN ('maquina_servico_id', 'servico_id', 'responsavel_id', 'responsavel_nome', 'setor_id', 'setor_nome', 'area_id', 'area_nome', 'versao_de_id'))
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public."AbastecimentoBem"') AND attname = 'tanque_id' AND attnotnull AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'AbastecimentoBem' AND column_name = 'observacao' AND character_maximum_length = 500) THEN
    RAISE EXCEPTION 'abastecimento_unico: o abastecimento não está no formato anterior: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public."AbastecimentoBem"')
                   AND conname = 'AbastecimentoBem_medidor_check' AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%(medidor_leitura IS NOT NULL)%')
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public."AbastecimentoBem"') AND conname = 'AbastecimentoBem_vinculos_check') THEN
    RAISE EXCEPTION 'abastecimento_unico: os CHECKs do abastecimento não estão no formato anterior; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: ninguém grava abastecimento enquanto as colunas e os CHECKs mudam.
  LOCK TABLE public."AbastecimentoBem" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable (todas anuláveis, sem DEFAULT: as linhas existentes não mudam)
ALTER TABLE "AbastecimentoBem" ADD COLUMN "maquina_servico_id" VARCHAR(64);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "servico_id" VARCHAR(64);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "responsavel_id" VARCHAR(64);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "responsavel_nome" VARCHAR(255);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "setor_id" VARCHAR(64);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "setor_nome" VARCHAR(255);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "area_id" VARCHAR(64);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "area_nome" VARCHAR(255);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "versao_de_id" VARCHAR(64);

-- AlterTable (a máquina sem tanque cadastrado também abastece; a observação do tamanho da do diário)
ALTER TABLE "AbastecimentoBem" ALTER COLUMN "tanque_id" DROP NOT NULL;
ALTER TABLE "AbastecimentoBem" ALTER COLUMN "observacao" SET DATA TYPE VARCHAR(2000);

-- CHECK do medidor: o contador pode ficar sem leitura (medidor quebrado); com leitura, a mesma regra de antes.
ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_medidor_check";
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_medidor_check" CHECK (("medidor_tipo" = 'SEM_MEDIDOR' AND "medidor_unidade" IS NULL AND "medidor_leitura" IS NULL AND "medidor_origem" IS NULL) OR ("medidor_tipo" IN ('HORIMETRO', 'ODOMETRO', 'CICLOS') AND "medidor_unidade" IS NOT NULL AND (("medidor_leitura" IS NULL AND "medidor_origem" IS NULL) OR ("medidor_leitura" IS NOT NULL AND "medidor_leitura" >= 0 AND "medidor_origem" IS NOT NULL AND "medidor_origem" = 'ABASTECIMENTO')) AND (("medidor_tipo" = 'HORIMETRO' AND "medidor_unidade" = 'h') OR ("medidor_tipo" = 'ODOMETRO' AND "medidor_unidade" = 'km') OR ("medidor_tipo" = 'CICLOS' AND "medidor_unidade" = 'ciclos'))));

-- CHECK dos vínculos: cada id com o seu par, a área sempre com o setor, e a versão anterior sempre cancelada.
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_vinculos_check" CHECK (("servico_id" IS NULL) = ("maquina_servico_id" IS NULL) AND ("responsavel_id" IS NULL) = ("responsavel_nome" IS NULL) AND ("setor_id" IS NULL) = ("setor_nome" IS NULL) AND ("area_id" IS NULL) = ("area_nome" IS NULL) AND ("area_id" IS NULL OR "setor_id" IS NOT NULL) AND ("versao_de_id" IS NULL OR ("status" = 'CANCELADO' AND "versao_de_id" <> "id")));

-- AddForeignKey (compostas pelo cliente)
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_maquina_servico_fkey" FOREIGN KEY ("cliente_id", "maquina_servico_id") REFERENCES "MaquinaServico"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_servico_fkey" FOREIGN KEY ("cliente_id", "servico_id") REFERENCES "ApontamentoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_responsavel_fkey" FOREIGN KEY ("cliente_id", "responsavel_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_setor_fkey" FOREIGN KEY ("cliente_id", "setor_id") REFERENCES "Setor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_area_fkey" FOREIGN KEY ("cliente_id", "area_id") REFERENCES "AreaPastagem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_versao_de_fkey" FOREIGN KEY ("cliente_id", "versao_de_id") REFERENCES "AbastecimentoBem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "AbastecimentoBem_maquina_servico_idx" ON "AbastecimentoBem"("cliente_id", "maquina_servico_id");
CREATE INDEX "AbastecimentoBem_servico_idx" ON "AbastecimentoBem"("cliente_id", "servico_id");
CREATE INDEX "AbastecimentoBem_responsavel_idx" ON "AbastecimentoBem"("cliente_id", "responsavel_id");
CREATE INDEX "AbastecimentoBem_setor_idx" ON "AbastecimentoBem"("cliente_id", "setor_id");
CREATE INDEX "AbastecimentoBem_area_idx" ON "AbastecimentoBem"("cliente_id", "area_id");
CREATE INDEX "AbastecimentoBem_versao_de_idx" ON "AbastecimentoBem"("cliente_id", "versao_de_id");
