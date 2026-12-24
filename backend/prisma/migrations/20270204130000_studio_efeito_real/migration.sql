-- MAK STUDIO, efeito de verdade — o pedido de um registro que entrou em outro módulo passa a ficar marcado no próprio Studio: qual
-- lançamento é (código e número) e se ainda vale. Até aqui a tabela só aceitava o pedido simulado.
-- Aplicar só com o GO escrito do proprietário (o runner pede a decisão exata). O número da decisão fica FORA deste arquivo
-- de propósito: renumerar a decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS), mas só ACRESCENTA: nenhuma linha muda de valor, nenhuma
-- coluna ou tabela sai ou muda de nome, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa CHECK trocado em tabela
-- antiga. Tudo na mesma transação, nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): prazos locais, a trava do runner de migrations (72707369), o
--      estado esperado e a tabela travada até o COMMIT;
--   2. duas colunas novas, anuláveis e sem DEFAULT: "destino_id" (o código do lançamento) e "destino_numero" (o número que a
--      pessoa vê, quando o destino numera);
--   3. o CHECK do modo sai e volta com o mesmo nome, aceitando também modo 'real', que exige o código do lançamento e a situação
--      'feito' ou 'desfeito'. O simulado continua como era, e sem código: toda linha gravada atende ao novo.
-- Nenhum destino é ligado aqui: quem liga é a chave do servidor. O que já entrou antes desta migration continua achado como hoje.
-- O isolamento não muda: a tabela já tem RLS, REVOKE, "chave" única por cliente e a FK do registro com o cliente junto.
--
-- Reversão operacional (não executada em produção): numa migration nova, apagar as linhas de modo 'real' (a proposta confirmada
-- continua dizendo o que entrou), voltar o CHECK antigo e DROP COLUMN das duas colunas.

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '120s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."RegistroStudioEfeito"') IS NULL THEN
    RAISE EXCEPTION 'studio_efeito_real: tabela ausente: schema fora do esperado; nada foi alterado';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'RegistroStudioEfeito' AND column_name IN ('destino_id', 'destino_numero')) THEN
    RAISE EXCEPTION 'studio_efeito_real: colunas novas já presentes: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public."RegistroStudioEfeito"') AND conname = 'RegistroStudioEfeito_estado_check' AND contype = 'c'
                   AND pg_get_constraintdef(oid) LIKE '%simulado%' AND pg_get_constraintdef(oid) LIKE '%desfeito%' AND pg_get_constraintdef(oid) NOT LIKE '%real%') THEN
    RAISE EXCEPTION 'studio_efeito_real: o CHECK do efeito não está no formato anterior; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: nenhum efeito entra enquanto o CHECK está fora.
  LOCK TABLE public."RegistroStudioEfeito" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable
ALTER TABLE "RegistroStudioEfeito" ADD COLUMN "destino_id" VARCHAR(64);
ALTER TABLE "RegistroStudioEfeito" ADD COLUMN "destino_numero" VARCHAR(40);

-- Domínio: o serviço valida antes; o banco é a última barreira.
ALTER TABLE "RegistroStudioEfeito" DROP CONSTRAINT "RegistroStudioEfeito_estado_check";
ALTER TABLE "RegistroStudioEfeito" ADD CONSTRAINT "RegistroStudioEfeito_estado_check" CHECK (("modo" = 'simulado' AND "estado" IN ('simulado', 'desfeito') AND "destino_id" IS NULL) OR ("modo" = 'real' AND "estado" IN ('feito', 'desfeito') AND "destino_id" IS NOT NULL));
