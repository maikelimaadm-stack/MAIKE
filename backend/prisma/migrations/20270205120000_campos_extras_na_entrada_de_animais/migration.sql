-- MAK Studio — campos a mais nas entradas de animais (a tela dos lotes): o valor de cada campo criado fica na própria linha de cada entrada de animais, em "extras",
-- pela chave do campo. NULL = nada preenchido.
-- A coluna antiga "campos_personalizados" não é tocada: segue como está.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only: uma coluna nova, sem valor padrão, em uma tabela. Nenhum DROP, RENAME, ALTER COLUMN, índice ou DML; nenhuma
-- linha existente muda (coluna anulável sem DEFAULT só altera o catálogo: a tabela não é reescrita).
--
-- Reversão operacional (não executada em produção; apaga o que tiver sido preenchido nos campos criados):
-- ALTER TABLE "CADANIMAIS" DROP COLUMN "extras".

-- AlterTable
ALTER TABLE "CADANIMAIS" ADD COLUMN     "extras" JSONB;
