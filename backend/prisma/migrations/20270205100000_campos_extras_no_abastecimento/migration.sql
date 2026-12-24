-- MAK Studio — campos a mais nos abastecimentos: o valor de cada campo criado fica na própria linha de cada abastecimento, em "extras",
-- pela chave do campo. NULL = nada preenchido.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only: uma coluna nova, sem valor padrão, em uma tabela. Nenhum DROP, RENAME, ALTER COLUMN, índice ou DML; nenhuma
-- linha existente muda (coluna anulável sem DEFAULT só altera o catálogo: a tabela não é reescrita).
--
-- Reversão operacional (não executada em produção; apaga o que tiver sido preenchido nos campos criados):
-- ALTER TABLE "AbastecimentoBem" DROP COLUMN "extras".

-- AlterTable
ALTER TABLE "AbastecimentoBem" ADD COLUMN     "extras" JSONB;
