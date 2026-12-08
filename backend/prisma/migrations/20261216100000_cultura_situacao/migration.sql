-- MAIKE-SITUACAO-CAPIM — o crescimento do capim pela SITUAÇÃO do pasto, e não mais pelo mês do calendário: a fazenda
-- marca se o capim está verde, mais ou menos ou seco (as estações da fazenda), e cada cultura guarda quanto cresce em
-- cada situação (kg MS/ha/dia), já preenchido pela lista de referência e editável pela fazenda. Decisão, relatório e
-- runbook em docs/engineering/. O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca
-- muda o checksum aplicado.
--
-- EXPAND-ONLY: nenhuma tabela antiga perde ou muda coluna; nenhuma linha muda de valor. As 3 colunas novas são
-- ANULÁVEIS e sem DEFAULT (nulo = "não preenchido": a cultura fica sem estimativa até a fazenda preencher):
--   "CADCULTURAS" — "crescimento_aguas" (verde), "crescimento_transicao" (mais ou menos) e "crescimento_seca" (seco),
--                   DECIMAL(6,1) como as do crescimento por mês.
-- Nenhum DROP, RENAME, ALTER COLUMN, CHECK, NOT NULL em coluna existente ou DML. As faixas válidas ficam na API.
--
-- Reversão operacional (não executada em produção): DROP das 3 colunas.

-- AlterTable
ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_aguas" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_transicao" DECIMAL(6,1);

ALTER TABLE "CADCULTURAS" ADD COLUMN     "crescimento_seca" DECIMAL(6,1);
