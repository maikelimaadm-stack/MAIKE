-- MAIKE-UA-FORRAGEM — a UA calculada como no app de referência (por peso, por categoria ou por % do peso vivo, à
-- escolha da fazenda) e a forragem em kg de matéria seca: densidade da cultura (kg MS/ha por cm de altura, calibrada
-- pelas amostras de corte da fazenda) e crescimento por mês (kg MS/ha/dia), para a sobra alvo, os dias de pastejo e a
-- saída prevista. Decisão, contrato e relatório em docs/engineering/. O número da decisão fica FORA deste arquivo de
-- propósito: renumerar a decisão nunca muda o checksum aplicado.
--
-- EXPAND-ONLY: nenhuma tabela antiga perde ou muda coluna; nenhuma linha muda de valor. Todas as colunas novas são
-- ANULÁVEIS e sem DEFAULT (nulo = "não configurado": a UA segue por peso, 450 kg, e a forragem usa a sugestão):
--   "Empresa"      — "ua_modelo" (VARCHAR(16)) e "ua_percentual_pv" (DECIMAL(4,2));
--   "CADCATEGORIA" — "ua_cabeca" (DECIMAL(5,3));
--   "CADCULTURAS"  — "kg_ms_por_cm" (DECIMAL(6,1)) e "crescimento_jan" … "crescimento_dez" (DECIMAL(6,1), 12 colunas).
-- Nenhum DROP, RENAME, ALTER COLUMN, CHECK, NOT NULL em coluna existente ou DML. As faixas válidas ficam na API.
--
-- Reversão operacional (não executada em produção): DROP das 16 colunas.

-- AlterTable
ALTER TABLE "Empresa" ADD COLUMN     "ua_modelo" VARCHAR(16);

ALTER TABLE "Empresa" ADD COLUMN     "ua_percentual_pv" DECIMAL(4,2);

-- AlterTable
ALTER TABLE "CADCATEGORIA" ADD COLUMN     "ua_cabeca" DECIMAL(5,3);

-- AlterTable
ALTER TABLE "CADCULTURAS" ADD COLUMN     "kg_ms_por_cm" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_jan" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_fev" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_mar" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_abr" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_mai" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_jun" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_jul" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_ago" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_set" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_out" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_nov" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_dez" DECIMAL(6,1);
