-- MAK IA P4 — vigência dos POPs, notas e manuais da base de conhecimento: situação (rascunho, publicado, revogado),
-- validade, quem aprovou e qual documento este substitui. A busca e a leitura do chat passam a mostrar só o documento
-- publicado e dentro da validade; o revogado some delas.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only: 7 colunas novas, todas anuláveis e sem DEFAULT, em "DocumentoConhecimento". Situação nula vale como
-- "publicado" e validade nula como "sem limite": as linhas que já existem se comportam exatamente como hoje. A lista de
-- situações e a ordem da validade são conferidas no serviço.
-- Nenhum DROP, RENAME, ALTER COLUMN, CHECK ou DML; nenhuma linha existente muda.
--
-- Reversão operacional (não executada em produção):
--   ALTER TABLE "DocumentoConhecimento" DROP COLUMN "situacao", DROP COLUMN "vigente_de", DROP COLUMN "vigente_ate",
--     DROP COLUMN "aprovado_por", DROP COLUMN "aprovado_em", DROP COLUMN "revogado_em", DROP COLUMN "substitui_id";

-- AlterTable
ALTER TABLE "DocumentoConhecimento" ADD COLUMN     "situacao" VARCHAR(16);

ALTER TABLE "DocumentoConhecimento" ADD COLUMN     "vigente_de" TIMESTAMP(3);

ALTER TABLE "DocumentoConhecimento" ADD COLUMN     "vigente_ate" TIMESTAMP(3);

ALTER TABLE "DocumentoConhecimento" ADD COLUMN     "aprovado_por" VARCHAR(64);

ALTER TABLE "DocumentoConhecimento" ADD COLUMN     "aprovado_em" TIMESTAMP(3);

ALTER TABLE "DocumentoConhecimento" ADD COLUMN     "revogado_em" TIMESTAMP(3);

ALTER TABLE "DocumentoConhecimento" ADD COLUMN     "substitui_id" VARCHAR(64);
