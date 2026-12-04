-- MAIKE-COCHO (fatia 1, dados) — a leitura de cocho passa a guardar a sobra estimada no campo, a sobra esperada pela
-- conta do período, o desvio entre as duas, o motivo do desvio e o que o cocho precisa. Decisão, contrato e relatório
-- em docs/engineering/. O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o
-- checksum aplicado.
--
-- EXPAND-ONLY: nenhuma tabela antiga perde ou muda coluna; nenhuma linha muda de valor.
--   "LEITURACOCHO" — "sobra_estimada_kg" e "sobra_esperada_kg" (DECIMAL(12,3), o kg do cocho), "desvio_percentual"
--                    (DECIMAL(9,3), pode ser negativo), "motivo_desvio" e "cocho_precisa" (VARCHAR(16), valores
--                    fechados conferidos pelo serviço), todas ANULÁVEIS, sem DEFAULT (nulo = leitura antiga).
-- Nenhum DROP, RENAME, ALTER COLUMN, CHECK, NOT NULL em coluna existente ou DML. Escore, acesso e estrutura continuam
-- NOT NULL: torná-los anuláveis é ALTER COLUMN em tabela antiga (fora do caminho EXPAND) e fica para a troca do
-- formulário da leitura.
--
-- Reversão operacional (não executada em produção): DROP das cinco colunas.

-- AlterTable
ALTER TABLE "LEITURACOCHO" ADD COLUMN     "sobra_estimada_kg" DECIMAL(12,3);

-- AlterTable
ALTER TABLE "LEITURACOCHO" ADD COLUMN     "sobra_esperada_kg" DECIMAL(12,3);

-- AlterTable
ALTER TABLE "LEITURACOCHO" ADD COLUMN     "desvio_percentual" DECIMAL(9,3);

-- AlterTable
ALTER TABLE "LEITURACOCHO" ADD COLUMN     "motivo_desvio" VARCHAR(16);

-- AlterTable
ALTER TABLE "LEITURACOCHO" ADD COLUMN     "cocho_precisa" VARCHAR(16);
