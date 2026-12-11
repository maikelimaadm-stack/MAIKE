-- MAIKE-EXCLUIR-CONTA — exclusão de conta dentro do app (exigência das lojas de aplicativos). A pessoa exclui a própria
-- conta, e o administrador da fazenda exclui a organização inteira. Nenhuma linha é apagada: o Usuario é ANONIMIZADO
-- (as FKs de autoria dos lançamentos continuam valendo) e a organização fica inativa e marcada como excluída.
-- Decisão, relatório e runbook em docs/engineering/. O número da decisão fica FORA deste arquivo de propósito:
-- renumerar a decisão nunca muda o checksum aplicado.
--
-- EXPAND-ONLY: 2 colunas anuláveis, sem DEFAULT, uma em cada tabela antiga (NULL = não excluída):
--   "Usuario" — "excluido_em"
--   "Cliente" — "excluido_em"
-- Nenhum DROP, RENAME, ALTER COLUMN, CHECK, NOT NULL, índice ou DML.
--
-- Reversão operacional (não executada em produção): DROP das 2 colunas.

-- AlterTable
ALTER TABLE "Usuario" ADD COLUMN     "excluido_em" TIMESTAMP(3);

ALTER TABLE "Cliente" ADD COLUMN     "excluido_em" TIMESTAMP(3);
