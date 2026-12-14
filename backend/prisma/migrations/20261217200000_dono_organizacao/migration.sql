-- MAIKE-DONO-ORGANIZACAO — o dono da organização: a pessoa que responde pela fazenda (quem pode excluir a organização
-- e a quem a titularidade se transfere). Decisão e relatório em docs/engineering/. O número da decisão fica FORA deste
-- arquivo de propósito: renumerar a decisão nunca muda o checksum aplicado.
--
-- EXPAND-ONLY: 1 coluna anulável, sem DEFAULT, na tabela antiga "Cliente" (NULL = dono ainda não definido):
--   "Cliente" — "dono_usuario_id"
-- Nenhum DROP, RENAME, ALTER COLUMN, CHECK, NOT NULL, FK, índice ou DML.
--
-- Sem FK no banco: a allowlist EXPAND só aceita FK de coluna nova para tabela NOVA, e o Usuario é antigo. A integridade
-- (o dono é um Usuario do MESMO cliente, não excluído) é garantida no service, dentro da transação, com o tenant vindo
-- do auth_context.
-- Sem backfill aqui: o banco não registra quem criou a organização, e DML é recusado no caminho EXPAND. Enquanto a
-- coluna for NULL, o dono efetivo é o primeiro administrador ativo (papel_tenant = 'administrador', excluido_em IS NULL,
-- por "createdAt" do usuário e desempate por id); o primeiro uso grava o resultado de forma idempotente.
--
-- Reversão operacional (não executada em produção): docs/engineering/MAIKE-DONO-ORGANIZACAO-ROLLBACK.sql.

-- AlterTable
ALTER TABLE "Cliente" ADD COLUMN     "dono_usuario_id" VARCHAR(64);
