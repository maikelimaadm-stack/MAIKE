-- ATIVIDADES-G1 — lançamento AVULSO (sem planejamento) em "ApontamentoAtividade".
-- PENDENTE DO GO DO MAIKE: este arquivo está no repositório e NÃO foi aplicado em nenhum banco. Não mergear antes do GO:
-- a barreira de deploy (DEPLOY-MIGRATION-01) aplica migrations pendentes sozinha.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - "processo_area_etapa_id" deixa de ser obrigatória: o lançamento do planejamento continua com a etapa; o avulso não tem.
--   - 4 colunas NOVAS e anuláveis: area_id/area_nome (o pasto) e tipo_atividade_id/tipo_atividade_nome (o tipo). Só o
--     avulso as preenche; as linhas antigas ficam nulas.
--   - CHECK: todo apontamento tem ETAPA ou (PASTO + TIPO). Nunca os dois vazios.
--   - "quantidade" deixa de ser obrigatória: a área (ou h/m/un) do lançamento é opcional; nula = não informada (conta
--     como 0 no que foi feito). As linhas antigas continuam com a delas.
--   - FKs compostas (cliente_id, …) para AreaPastagem e TipoAtividade, RESTRICT, e índices tenant-first.
-- Nenhuma coluna antiga é removida nem renomeada. Nenhum DML.
--
-- Reversão operacional (não executada): apagar as linhas avulsas antes (processo_area_etapa_id IS NULL), depois
-- DROP das 4 colunas, do CHECK e das FKs, e SET NOT NULL na processo_area_etapa_id; na "quantidade", preencher as nulas
-- (ex.: 0) antes do SET NOT NULL.

-- AlterTable
ALTER TABLE "ApontamentoAtividade" ALTER COLUMN "processo_area_etapa_id" DROP NOT NULL;
ALTER TABLE "ApontamentoAtividade" ALTER COLUMN "quantidade" DROP NOT NULL;
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "area_id" VARCHAR(64);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "area_nome" VARCHAR(255);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "tipo_atividade_id" VARCHAR(64);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "tipo_atividade_nome" VARCHAR(255);

-- CreateIndex
CREATE INDEX "ApontamentoAtividade_cliente_id_area_id_idx" ON "ApontamentoAtividade"("cliente_id", "area_id");
CREATE INDEX "ApontamentoAtividade_cliente_id_tipo_atividade_id_idx" ON "ApontamentoAtividade"("cliente_id", "tipo_atividade_id");

-- AddForeignKey (compostas: com a coluna nula o PostgreSQL não confere; o avulso sempre preenche os dois pares)
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_area_id_fkey" FOREIGN KEY ("cliente_id", "area_id") REFERENCES "AreaPastagem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_tipo_atividade_id_fkey" FOREIGN KEY ("cliente_id", "tipo_atividade_id") REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CHECK: etapa OU (pasto + tipo), com os nomes gravados junto.
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_etapa_ou_avulso_check" CHECK (
  "processo_area_etapa_id" IS NOT NULL
  OR ("area_id" IS NOT NULL AND "area_nome" IS NOT NULL AND "tipo_atividade_id" IS NOT NULL AND "tipo_atividade_nome" IS NOT NULL)
);
