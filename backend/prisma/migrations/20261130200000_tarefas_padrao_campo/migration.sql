-- MAIKE-TAREFAS-PADRAO-CAMPO (fatia 2) — as tarefas no padrão de campo: estados com pausa, tempo trabalhado vindo dos
-- eventos, prazo com hora, vários responsáveis, comentários e anexos (áudio) e o autor de cada evento do histórico.
-- Decisão, contrato e relatório em docs/engineering/. O número da decisão fica FORA deste arquivo de propósito:
-- renumerar a decisão nunca muda o checksum.
--
-- EXPAND-ONLY: nenhuma tabela antiga perde ou muda coluna; nenhuma linha muda de valor.
--   "LancamentoTarefa"          — "hora_prevista" (VARCHAR(5), "HH:MM"), "trabalhado_segundos" (INTEGER) e
--                                 "em_andamento_desde" (TIMESTAMP(3)), todas ANULÁVEIS, sem DEFAULT
--                                 (nulo = sem hora, 0 segundos, fora de andamento);
--   "HistoricoLancamentoTarefa" — "autor_id" (VARCHAR(64)) e "autor_nome" (VARCHAR(255)), ANULÁVEIS, sem DEFAULT
--                                 (nulo = evento antigo, sem autor gravado).
-- Tabelas novas, todas com tenant primeiro (cliente_id), FK composta para a tarefa (apagar a tarefa apaga as linhas
-- dela) e com RLS como as demais tabelas novas:
--   "TarefaResponsavel" — os responsáveis da tarefa (um por usuário);
--   "ComentarioTarefa"  — os comentários (texto e/ou anexos);
--   "AnexoTarefa"       — o áudio da tarefa e os anexos de comentário ('foto' | 'audio').
-- Os responsáveis antigos (responsavel_id/responsavel) NÃO são copiados aqui: a cópia é o script de dados
-- scripts/ops/tarefas-responsaveis-dados.mjs (simulação por padrão). As colunas antigas só saem numa CONTRACT separada.
-- Nenhum DROP, RENAME, ALTER COLUMN, NOT NULL em coluna existente ou DML.
--
-- Reversão operacional (não executada em produção): DROP das três tabelas novas e das cinco colunas.

-- AlterTable
ALTER TABLE "HistoricoLancamentoTarefa" ADD COLUMN     "autor_id" VARCHAR(64);

-- AlterTable
ALTER TABLE "HistoricoLancamentoTarefa" ADD COLUMN     "autor_nome" VARCHAR(255);

-- AlterTable
ALTER TABLE "LancamentoTarefa" ADD COLUMN     "hora_prevista" VARCHAR(5);

-- AlterTable
ALTER TABLE "LancamentoTarefa" ADD COLUMN     "trabalhado_segundos" INTEGER;

-- AlterTable
ALTER TABLE "LancamentoTarefa" ADD COLUMN     "em_andamento_desde" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "TarefaResponsavel" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "tarefa_id" VARCHAR(64) NOT NULL,
    "usuario_id" VARCHAR(64) NOT NULL,
    "usuario_nome" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TarefaResponsavel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComentarioTarefa" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "tarefa_id" VARCHAR(64) NOT NULL,
    "autor_id" VARCHAR(64) NOT NULL,
    "autor_nome" VARCHAR(255),
    "texto" VARCHAR(2000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComentarioTarefa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnexoTarefa" (
    "id" TEXT NOT NULL,
    "cliente_id" VARCHAR(64) NOT NULL,
    "empresa_id" VARCHAR(64) NOT NULL,
    "tarefa_id" VARCHAR(64) NOT NULL,
    "comentario_id" VARCHAR(64),
    "tipo" VARCHAR(16) NOT NULL,
    "url" TEXT NOT NULL,
    "nome" VARCHAR(255),
    "duracao_segundos" INTEGER,
    "tamanho_bytes" INTEGER,
    "mime" VARCHAR(64),
    "autor_id" VARCHAR(64) NOT NULL,
    "autor_nome" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnexoTarefa_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TarefaResponsavel_cliente_id_usuario_id_idx" ON "TarefaResponsavel"("cliente_id", "usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "TarefaResponsavel_cliente_id_id_key" ON "TarefaResponsavel"("cliente_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TarefaResponsavel_cliente_id_tarefa_id_usuario_id_key" ON "TarefaResponsavel"("cliente_id", "tarefa_id", "usuario_id");

-- CreateIndex
CREATE INDEX "ComentarioTarefa_cliente_id_tarefa_id_idx" ON "ComentarioTarefa"("cliente_id", "tarefa_id");

-- CreateIndex
CREATE INDEX "ComentarioTarefa_cliente_id_updatedAt_idx" ON "ComentarioTarefa"("cliente_id", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ComentarioTarefa_cliente_id_id_key" ON "ComentarioTarefa"("cliente_id", "id");

-- CreateIndex
CREATE INDEX "AnexoTarefa_cliente_id_tarefa_id_idx" ON "AnexoTarefa"("cliente_id", "tarefa_id");

-- CreateIndex
CREATE INDEX "AnexoTarefa_cliente_id_comentario_id_idx" ON "AnexoTarefa"("cliente_id", "comentario_id");

-- CreateIndex
CREATE INDEX "AnexoTarefa_cliente_id_updatedAt_idx" ON "AnexoTarefa"("cliente_id", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AnexoTarefa_cliente_id_id_key" ON "AnexoTarefa"("cliente_id", "id");

-- Checks (tabela nova)
ALTER TABLE "AnexoTarefa" ADD CONSTRAINT "AnexoTarefa_tipo_check" CHECK ("tipo" IN ('foto', 'audio'));

ALTER TABLE "AnexoTarefa" ADD CONSTRAINT "AnexoTarefa_valores_check" CHECK (("duracao_segundos" IS NULL OR "duracao_segundos" >= 0) AND ("tamanho_bytes" IS NULL OR "tamanho_bytes" >= 0));

-- AddForeignKey
ALTER TABLE "TarefaResponsavel" ADD CONSTRAINT "TarefaResponsavel_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TarefaResponsavel" ADD CONSTRAINT "TarefaResponsavel_cliente_id_tarefa_id_fkey" FOREIGN KEY ("cliente_id", "tarefa_id") REFERENCES "LancamentoTarefa"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComentarioTarefa" ADD CONSTRAINT "ComentarioTarefa_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComentarioTarefa" ADD CONSTRAINT "ComentarioTarefa_cliente_id_tarefa_id_fkey" FOREIGN KEY ("cliente_id", "tarefa_id") REFERENCES "LancamentoTarefa"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnexoTarefa" ADD CONSTRAINT "AnexoTarefa_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnexoTarefa" ADD CONSTRAINT "AnexoTarefa_cliente_id_tarefa_id_fkey" FOREIGN KEY ("cliente_id", "tarefa_id") REFERENCES "LancamentoTarefa"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnexoTarefa" ADD CONSTRAINT "AnexoTarefa_cliente_id_comentario_id_fkey" FOREIGN KEY ("cliente_id", "comentario_id") REFERENCES "ComentarioTarefa"("cliente_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS das tabelas novas (mesmo formato das EXPANDs anteriores: sem acesso para anon/authenticated; o backend, maike_vercel).
DO $$
DECLARE
  tbl text;
  pol_name constant text := 'maike_backend_all';
  tabelas constant text[] := ARRAY['TarefaResponsavel', 'ComentarioTarefa', 'AnexoTarefa'];
BEGIN
  FOREACH tbl IN ARRAY tabelas
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', tbl);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', tbl);
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'maike_vercel') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol_name, tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO maike_vercel USING (true) WITH CHECK (true)', pol_name, tbl);
    END IF;
  END LOOP;
END $$;
