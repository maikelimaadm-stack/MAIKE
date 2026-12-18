-- MAK IA P4 — vigência dos POPs, notas e manuais da base de conhecimento: situação (rascunho, publicado, revogado),
-- validade, quem aprovou e qual documento este substitui. A busca e a leitura do chat passam a mostrar só o documento
-- publicado e dentro da validade; o revogado some delas.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only:
--   - colunas novas em "DocumentoConhecimento"; as linhas que já existem ficam "publicado", sem validade e sem
--     aprovador, ou seja, se comportam exatamente como hoje.
--   - CHECKs: situação conhecida; validade com fim depois do começo; documento não substitui a si mesmo.
-- Nenhum DROP, RENAME, ALTER COLUMN de coluna existente ou DML; nenhuma linha existente muda de valor visível.
--
-- Reversão operacional (não executada em produção):
--   ALTER TABLE "DocumentoConhecimento" DROP CONSTRAINT "DocumentoConhecimento_situacao_check",
--     DROP CONSTRAINT "DocumentoConhecimento_vigencia_check", DROP CONSTRAINT "DocumentoConhecimento_substitui_check",
--     DROP COLUMN "situacao", DROP COLUMN "vigente_de", DROP COLUMN "vigente_ate", DROP COLUMN "aprovado_por",
--     DROP COLUMN "aprovado_em", DROP COLUMN "revogado_em", DROP COLUMN "substitui_id";

-- AlterTable
ALTER TABLE "DocumentoConhecimento"
    ADD COLUMN "situacao" VARCHAR(16) NOT NULL DEFAULT 'publicado',
    ADD COLUMN "vigente_de" TIMESTAMP(3),
    ADD COLUMN "vigente_ate" TIMESTAMP(3),
    ADD COLUMN "aprovado_por" VARCHAR(64),
    ADD COLUMN "aprovado_em" TIMESTAMP(3),
    ADD COLUMN "revogado_em" TIMESTAMP(3),
    ADD COLUMN "substitui_id" VARCHAR(64);

ALTER TABLE "DocumentoConhecimento"
    ADD CONSTRAINT "DocumentoConhecimento_situacao_check" CHECK ("situacao" IN ('rascunho', 'publicado', 'revogado')),
    ADD CONSTRAINT "DocumentoConhecimento_vigencia_check" CHECK ("vigente_de" IS NULL OR "vigente_ate" IS NULL OR "vigente_ate" > "vigente_de"),
    ADD CONSTRAINT "DocumentoConhecimento_substitui_check" CHECK ("substitui_id" IS NULL OR "substitui_id" <> "id");
