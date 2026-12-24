-- MANUTENÇÃO, responsável — a manutenção de uma máquina passa a poder dizer quem é o responsável por ela: um usuário da mesma conta.
-- Aplicar só com o GO escrito do proprietário (o runner pede a decisão exata). O número da decisão fica FORA deste arquivo
-- de propósito: renumerar a decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS), mas só ACRESCENTA: nenhuma linha muda de valor, nenhuma
-- coluna ou tabela sai ou muda de nome, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa FK para tabela antiga. Tudo
-- na mesma transação, nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): prazos locais, a trava do runner de migrations (72707369), o
--      estado esperado e a tabela travada até o COMMIT;
--   2. a coluna nova "responsavel_usuario_id", anulável e sem DEFAULT (as manutenções de hoje ficam sem responsável);
--   3. a FK para "Usuario" com o cliente junto, RESTRICT: usuário de outra conta não entra, nem por engano do servidor;
--   4. o índice da FK, não único, pelo cliente.
-- O isolamento não muda: a tabela já tem RLS e REVOKE.
--
-- Reversão operacional (não executada em produção): numa migration nova, DROP COLUMN "responsavel_usuario_id" (leva a FK e o índice).

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '120s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."ManutencaoBem"') IS NULL OR to_regclass('public."Usuario"') IS NULL THEN
    RAISE EXCEPTION 'manutencao_responsavel: tabela ausente: schema fora do esperado; nada foi alterado';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ManutencaoBem' AND column_name = 'responsavel_usuario_id') THEN
    RAISE EXCEPTION 'manutencao_responsavel: coluna nova já presente: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: nenhuma manutenção grava enquanto a coluna e a FK entram.
  LOCK TABLE public."ManutencaoBem" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable
ALTER TABLE "ManutencaoBem" ADD COLUMN "responsavel_usuario_id" VARCHAR(64);

-- AddForeignKey
ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_cliente_id_responsavel_usuario_id_fkey" FOREIGN KEY ("cliente_id", "responsavel_usuario_id") REFERENCES "Usuario"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "ManutencaoBem_cliente_id_responsavel_usuario_id_idx" ON "ManutencaoBem"("cliente_id", "responsavel_usuario_id");
