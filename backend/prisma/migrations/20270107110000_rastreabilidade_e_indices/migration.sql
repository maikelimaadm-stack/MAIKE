-- MAIKE-RASTREABILIDADE-E-INDICES — a trilha de auditoria só cresce e passa a dizer de onde veio cada ação; o plano de
-- manutenção guarda a base original; e 5 índices para as leituras que varrem a tabela inteira.
-- O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- Nada é apagado nem reescrito: nenhum DML, nenhum DROP, nenhum NOT NULL, nenhum DEFAULT, nenhuma constraint.
-- O arquivo inteiro roda numa transação. Ordem: permissões (não travam tabela), índices (SHARE: leitura segue, gravação
-- espera) e, no fim, as colunas (ACCESS EXCLUSIVE, só catálogo), com a AuditLog por último: é a mais usada.
--
-- Reversão operacional (não executada em produção): runbook.

-- 1. Trilha só de acréscimo: o papel do servidor grava e lê, mas não apaga nem troca linha. Na AuditLog, só os dois
--    retratos em JSON continuam alteráveis, porque a exclusão de conta tira deles o nome da pessoa.
--    Sem o papel (banco local, CI), ou se ele for o dono da tabela, nada muda.
DO $$
DECLARE
  tbl text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'maike_vercel') THEN
    RETURN;
  END IF;
  FOREACH tbl IN ARRAY ARRAY['AuditLog', 'registro_global', 'EventoSegurancaAdminMaike', 'AuditoriaCatalogoGlobal']
  LOOP
    IF (SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = format('public.%I', tbl)::regclass) = 'maike_vercel' THEN
      CONTINUE;
    END IF;
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM maike_vercel', tbl);
    IF tbl = 'AuditLog' THEN
      EXECUTE format('GRANT UPDATE (dados_anteriores, dados_novos) ON TABLE public.%I TO maike_vercel', tbl);
    END IF;
  END LOOP;
END $$;

-- 2. Estornos: as telas do estoque procuram, na fazenda, os movimentos que estornam outro. Parcial: só os que têm pai.
CREATE INDEX "MovimentacaoEstoque_estornos_idx" ON "MovimentacaoEstoque"("cliente_id", "empresa_id", "movimento_pai_id") WHERE "movimento_pai_id" IS NOT NULL;

-- 3. Lançamentos de um cocho: o cocho fica dentro de `dados`.
CREATE INDEX "SuplementacaoEvento_ponto_idx" ON "SuplementacaoEvento"("cliente_id", (dados->>'ponto_suplementacao_id'));

-- 4. Linhas (rateio por lote) de um lançamento do cocho: o lançamento fica dentro de `dados`.
CREATE INDEX "SuplementacaoLote_evento_idx" ON "SuplementacaoLote"("cliente_id", (dados->>'suplementacao_evento_id'));

-- 5. Movimentações do mapa na ordem em que são lidas (as mais recentes do cliente).
CREATE INDEX "MovimentacaoMapa_cliente_id_createdAt_id_idx" ON "MovimentacaoMapa"("cliente_id", "createdAt", "id");

-- 6. Total da lista do financeiro: conta os documentos nem excluídos nem retificados sem ler a tabela.
CREATE INDEX "OperacaoFinanceira_operacionais_idx" ON "OperacaoFinanceira"("cliente_id", "empresa_id", "createdAt", "id") WHERE "excluido_em" IS NULL AND "retificado_em" IS NULL;

-- 7. Plano de manutenção: a leitura e a data que a pessoa informou, para voltar a elas quando a única manutenção que
--    cumpriu o plano é excluída. Plano antigo fica nulo e segue como hoje.
ALTER TABLE "PlanoManutencaoBem" ADD COLUMN "base_leitura" DECIMAL(14,4);
ALTER TABLE "PlanoManutencaoBem" ADD COLUMN "base_data" DATE;

-- 8. Auditoria: a fazenda, a origem (marcada só pelo servidor), a operação e o aparelho. Linha antiga fica nula.
ALTER TABLE "AuditLog" ADD COLUMN "empresa_id" VARCHAR(64);
ALTER TABLE "AuditLog" ADD COLUMN "origem" VARCHAR(16);
ALTER TABLE "AuditLog" ADD COLUMN "operacao_id" VARCHAR(128);
ALTER TABLE "AuditLog" ADD COLUMN "aparelho_id" VARCHAR(64);
