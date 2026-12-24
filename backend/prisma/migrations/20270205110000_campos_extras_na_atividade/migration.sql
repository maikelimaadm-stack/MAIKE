-- MAK Studio — campos a mais nas atividades lançadas: o valor de cada campo criado fica na própria linha de cada atividade lançada, em "extras",
-- pela chave do campo. NULL = nada preenchido.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only: uma coluna nova, sem valor padrão, em uma tabela. Nenhum DROP, RENAME, ALTER COLUMN, índice ou DML; nenhuma
-- linha existente muda (coluna anulável sem DEFAULT só altera o catálogo: a tabela não é reescrita).
--
-- Reversão operacional (não executada em produção; apaga o que tiver sido preenchido nos campos criados):
-- ALTER TABLE "ApontamentoAtividade" DROP COLUMN "extras".

-- AlterTable
ALTER TABLE "ApontamentoAtividade" ADD COLUMN     "extras" JSONB;
