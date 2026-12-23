-- MAK STUDIO, documentos — o campo de um módulo passa a guardar também PDF e planilha (XLSX e CSV), além da imagem.
-- Aplicar só com o GO escrito do proprietário (o runner pede a decisão exata). O número da decisão fica FORA deste arquivo
-- de propósito: renumerar a decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS), mas só ALARGA: nenhuma linha muda de valor, nenhuma
-- coluna ou tabela sai ou muda de nome, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa, em tabela antiga, coluna
-- alargada e CHECK trocado. Tudo na mesma transação, nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): prazos locais, a trava do runner de migrations (72707369), o
--      estado esperado e a tabela travada até o COMMIT;
--   2. "mime" vai de 32 para 100 letras (o tipo da planilha tem 65); alargar VARCHAR não reescreve a tabela;
--   3. o CHECK do arquivo sai e volta com o mesmo nome, aceitando também PDF, XLSX e CSV de até 2,5 MB. A imagem continua com os
--      mesmos tipos e os mesmos 700 KB: toda linha gravada atende ao novo.
-- O isolamento não muda: a tabela já tem RLS, REVOKE e o cliente em toda chave.
--
-- Reversão operacional (não executada em produção): numa migration nova, voltar o CHECK antigo, depois de conferir que não há
-- documento guardado. O tamanho de "mime" pode ficar.

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '120s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."RegistroStudioArquivo"') IS NULL THEN
    RAISE EXCEPTION 'studio_documentos: tabela ausente: schema fora do esperado; nada foi alterado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'RegistroStudioArquivo' AND column_name = 'mime' AND character_maximum_length = 32) THEN
    RAISE EXCEPTION 'studio_documentos: o tipo do arquivo não está no formato anterior: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public."RegistroStudioArquivo"') AND conname = 'RegistroStudioArquivo_foto_check' AND contype = 'c'
                   AND pg_get_constraintdef(oid) LIKE '%image/webp%' AND pg_get_constraintdef(oid) LIKE '%716800%' AND pg_get_constraintdef(oid) NOT LIKE '%application/pdf%') THEN
    RAISE EXCEPTION 'studio_documentos: o CHECK do arquivo não está no formato anterior; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: nenhum arquivo entra enquanto o CHECK está fora.
  LOCK TABLE public."RegistroStudioArquivo" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable
ALTER TABLE "RegistroStudioArquivo" ALTER COLUMN "mime" SET DATA TYPE VARCHAR(100);

-- Domínio: o serviço confere os bytes antes; o banco é a última barreira.
ALTER TABLE "RegistroStudioArquivo" DROP CONSTRAINT "RegistroStudioArquivo_foto_check";
ALTER TABLE "RegistroStudioArquivo" ADD CONSTRAINT "RegistroStudioArquivo_foto_check" CHECK (("mime" IN ('image/jpeg', 'image/png', 'image/webp') AND "tamanho" BETWEEN 1 AND 716800) OR ("mime" IN ('application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv') AND "tamanho" BETWEEN 1 AND 2621440));
