-- MAK Studio — campos a mais nos cadastros que já existem (Produtos, Máquinas, Parceiros, Setores e Depósitos): o valor
-- de cada campo criado fica na própria linha do cadastro, em "extras", pela chave do campo. NULL = nada preenchido.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- EXPAND-only: uma coluna nova, sem valor padrão, em cinco tabelas. Nenhum DROP, RENAME, ALTER COLUMN, índice ou DML;
-- nenhuma linha existente muda (coluna anulável sem DEFAULT só altera o catálogo: a tabela não é reescrita).
--
-- Reversão operacional (não executada em produção; apaga o que tiver sido preenchido nos campos criados):
-- ALTER TABLE ... DROP COLUMN "extras" nas cinco tabelas.

-- AlterTable
ALTER TABLE "BemPatrimonial" ADD COLUMN     "extras" JSONB;

-- AlterTable
ALTER TABLE "Fornecedor" ADD COLUMN     "extras" JSONB;

-- AlterTable
ALTER TABLE "LocalEstoque" ADD COLUMN     "extras" JSONB;

-- AlterTable
ALTER TABLE "Produto" ADD COLUMN     "extras" JSONB;

-- AlterTable
ALTER TABLE "Setor" ADD COLUMN     "extras" JSONB;
