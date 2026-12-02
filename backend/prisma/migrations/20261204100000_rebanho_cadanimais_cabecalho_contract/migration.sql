-- MAIKE-REBANHO-PASTO-CATEGORIA, etapa 3C — sai o caminho da fazenda sem ledger e as colunas de saldo do cabeçalho da
-- entrada; e, junto, as colunas de lote da tarefa (a etapa 5 deixou a tarefa só no grupo do pasto). Plano, decisão, relatório e runbook em docs/engineering/ (REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md e
-- REBANHO-ETAPA3C-*.md). O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o
-- checksum aplicado.
--
-- MODO CONTRACT (exceção fechada à D-PROD-72 item 3 e à D-PROD-107 R7, como as anteriores). O classificador do premerge
-- só a aceita pela entrada fechada de MIGRATIONS_CONTRACT_APROVADAS: guarda DO com hash pinado como PRIMEIRA instrução,
-- depois exatamente as 19 instruções abaixo, nesta ordem e com texto pinado. Sem DROP TABLE e sem resto: nada é criado
-- além da ativação das fazendas vazias.
--
-- O que muda, na ordem:
--  0. toda fazenda VAZIA (sem entrada de animais nem grupo) que ainda não tem a ativação do ledger ganha a ativação
--     (modelo 'pasto_categoria', modo 'entradas', corte = hoje): é o que a criação da empresa já faz. Em produção não
--     há nenhuma (a FAZENDA KAIMAN I já está no ledger); a fazenda COM entrada ou grupo e sem a ativação aborta tudo;
--  1. "CADANIMAIS" perde a FK da área atual e os 3 índices que dependem das colunas que saem (área atual, situação e
--     nome);
--  2. "CADANIMAIS" perde as 10 colunas do cabeçalho que o código não lê mais: o saldo da fazenda sem ledger
--     ("quantidade_cabecas", "categoria", "categoria_manejo_id", "categoria_manejo_nome", "sexo", "peso_medio_kg",
--     "area_atual_id", "area_atual_nome", "status") e o nome digitado ("nome"; o rótulo da entrada é calculado:
--     tipo · fornecedor ou cidade/UF · data). O que entrou continua nas linhas (CADANIMAISLINHA); o saldo, nos grupos
--     (PosicaoRebanho, PartidaRebanho). Os nomes já gravados nos documentos de outros módulos ("lote", "lote_nome")
--     ficam como histórico;
--  3. "LancamentoTarefa" perde a FK e o índice da entrada citada e as colunas "lote_id" e "lote_nome": desde a etapa 5
--     a tarefa cita só o grupo do pasto ("posicao_id") e o código não grava nem lê essas colunas (o nome do grupo vem
--     do próprio grupo).
--
-- A guarda (falha fechada; qualquer recusa desfaz TUDO, nada é aplicado):
--  - lock_timeout 5s e statement_timeout 300s locais à transação; pg_advisory_xact_lock(72707369), a mesma trava do
--    prisma migrate;
--  - as tabelas existem, as 10 colunas que saem existem e a FK e os 3 índices que saem existem com os nomes pinados;
--    as 2 colunas da tarefa, a FK e o índice delas existem com os nomes pinados;
--  - recusa se alguma função ou procedure de schema não-sistema cita "CADANIMAIS" pelo nome físico (quebraria depois);
--  - LOCK de "Empresa" em SHARE (nenhuma fazenda nova durante a conferência) e de "RebanhoLedgerAtivacao",
--    "CADANIMAIS", "CADANIMAISLINHA", "PosicaoRebanho" e "LancamentoTarefa" em ACCESS EXCLUSIVE antes de contar;
--  - recusa se: alguma fazenda (Empresa) sem a ativação do ledger tem entrada de animais ou grupo (o saldo dela estaria
--    no cabeçalho que sai); alguma ativação não está no modelo 'pasto_categoria'; alguma entrada tem cabeças no
--    cabeçalho e nenhuma linha (o que entrou se perderia); alguma tarefa ainda cita uma entrada ("lote_id" não nulo).
-- Visão, regra ou FK de fora que dependa do que sai faz o DROP falhar (sem CASCADE) e desfaz tudo.
--
-- Ordem da release: o runtime novo não lê nem grava as colunas que saem; o runtime antigo grava "nome" e
-- "quantidade_cabecas" (NOT NULL) na criação da entrada — esta migration entra logo antes do merge da PR, pelo runbook
-- (REBANHO-ETAPA3C-RUNBOOK-RELEASE.md), e a janela entre os dois fica no runbook.
--
-- Reversão: não há reversão automática. Os valores das 10 colunas (e das 2 da tarefa) só voltam do backup anotado no runbook (o que
-- entrou continua nas linhas; o saldo, nos grupos; o nome antigo, na auditoria).

-- 1. Guarda (PRIMEIRA instrução; hash pinado em MIGRATIONS_CONTRACT_APROVADAS).
DO $$
DECLARE
  colunas constant text[] := ARRAY['nome', 'quantidade_cabecas', 'categoria', 'categoria_manejo_id', 'categoria_manejo_nome', 'sexo', 'peso_medio_kg', 'area_atual_id', 'area_atual_nome', 'status'];
  indices constant text[] := ARRAY['CADANIMAIS_cliente_id_area_atual_id_idx', 'CADANIMAIS_cliente_id_status_idx', 'CADANIMAIS_cliente_id_nome_idx'];
  n bigint;
  rotinas text;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '300s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."CADANIMAIS"') IS NULL OR to_regclass('public."CADANIMAISLINHA"') IS NULL
     OR to_regclass('public."Empresa"') IS NULL OR to_regclass('public."RebanhoLedgerAtivacao"') IS NULL
     OR to_regclass('public."PosicaoRebanho"') IS NULL OR to_regclass('public."LancamentoTarefa"') IS NULL THEN
    RAISE EXCEPTION 'cadanimais_cabecalho: tabela esperada ausente: schema fora do esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = to_regclass('public."CADANIMAIS"') AND a.attname = ANY (colunas) AND a.attnum > 0 AND NOT a.attisdropped;
  IF n <> 10 THEN
    RAISE EXCEPTION 'cadanimais_cabecalho: CADANIMAIS tem % das 10 colunas que saem: migration já aplicada ou schema fora do esperado; nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM unnest(indices) AS x WHERE to_regclass(format('public.%I', x)) IS NOT NULL;
  IF n <> 3 OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = to_regclass('public."CADANIMAIS"') AND c.conname = 'CADANIMAIS_cliente_id_area_atual_id_fkey') THEN
    RAISE EXCEPTION 'cadanimais_cabecalho: a FK da área atual ou algum dos 3 índices que saem não existe com o nome esperado; nada foi alterado';
  END IF;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = to_regclass('public."LancamentoTarefa"') AND a.attname IN ('lote_id', 'lote_nome') AND a.attnum > 0 AND NOT a.attisdropped;
  IF n <> 2 OR to_regclass('public."LancamentoTarefa_cliente_id_lote_id_idx"') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = to_regclass('public."LancamentoTarefa"') AND c.conname = 'LancamentoTarefa_cliente_id_lote_id_fkey') THEN
    RAISE EXCEPTION 'cadanimais_cabecalho: as colunas de lote da tarefa, a FK ou o índice delas não existem com o nome esperado; nada foi alterado';
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO rotinas
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema') AND ns.nspname NOT LIKE 'pg\_%'
     AND p.prosrc ~ '"CADANIMAIS"';
  IF rotinas IS NOT NULL THEN
    RAISE EXCEPTION 'cadanimais_cabecalho: função ou procedure cita a tabela das entradas (%): quebraria depois; nada foi alterado', rotinas;
  END IF;

  LOCK TABLE public."Empresa" IN SHARE MODE;
  LOCK TABLE public."RebanhoLedgerAtivacao", public."CADANIMAIS", public."CADANIMAISLINHA", public."PosicaoRebanho", public."LancamentoTarefa" IN ACCESS EXCLUSIVE MODE;

  SELECT count(*) INTO n FROM public."Empresa" e
   WHERE NOT EXISTS (SELECT 1 FROM public."RebanhoLedgerAtivacao" a WHERE a.cliente_id = e.cliente_id AND a.empresa_id = e.id)
     AND (EXISTS (SELECT 1 FROM public."CADANIMAIS" l WHERE l.cliente_id = e.cliente_id AND l.empresa_id = e.id)
          OR EXISTS (SELECT 1 FROM public."PosicaoRebanho" p WHERE p.cliente_id = e.cliente_id AND p.empresa_id = e.id));
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_cabecalho: % fazenda(s) com entrada ou grupo e sem a ativação do ledger: toda fazenda com rebanho tem de estar no ledger antes; nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM public."RebanhoLedgerAtivacao" a WHERE a.modelo IS DISTINCT FROM 'pasto_categoria';
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_cabecalho: % fazenda(s) com o ledger fora do modelo pasto_categoria; nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM public."CADANIMAIS" l
   WHERE l.quantidade_cabecas > 0
     AND NOT EXISTS (SELECT 1 FROM public."CADANIMAISLINHA" x WHERE x.cliente_id = l.cliente_id AND x.entrada_id = l.id);
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_cabecalho: % entrada(s) com cabeças no cabeçalho e sem nenhuma linha (o que entrou se perderia); nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM public."LancamentoTarefa" t WHERE t.lote_id IS NOT NULL;
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_cabecalho: % tarefa(s) ainda citam uma entrada de animais (lote_id): a tarefa tem de citar o grupo do pasto; nada foi alterado', n;
  END IF;
END $$;

-- 2. A ativação das fazendas vazias que ainda não a têm (id determinístico 'ativacao_' || id da empresa).
INSERT INTO "RebanhoLedgerAtivacao" ("id", "cliente_id", "empresa_id", "data_corte", "modo", "modelo", "modelo_ativado_em", "createdAt", "updatedAt") SELECT 'ativacao_' || e."id", e."cliente_id", e."id", CURRENT_DATE, 'entradas', 'pasto_categoria', now(), now(), now() FROM "Empresa" AS e WHERE NOT EXISTS (SELECT 1 FROM "RebanhoLedgerAtivacao" AS a WHERE a."cliente_id" = e."cliente_id" AND a."empresa_id" = e."id");

-- 3. A FK e os índices que dependem das colunas que saem (sem CASCADE e sem IF EXISTS).
ALTER TABLE "CADANIMAIS" DROP CONSTRAINT "CADANIMAIS_cliente_id_area_atual_id_fkey";
DROP INDEX "CADANIMAIS_cliente_id_area_atual_id_idx";
DROP INDEX "CADANIMAIS_cliente_id_status_idx";
DROP INDEX "CADANIMAIS_cliente_id_nome_idx";

-- 4. As 10 colunas do cabeçalho (sem CASCADE e sem IF EXISTS).
ALTER TABLE "CADANIMAIS" DROP COLUMN "nome";
ALTER TABLE "CADANIMAIS" DROP COLUMN "quantidade_cabecas";
ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria";
ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria_manejo_id";
ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria_manejo_nome";
ALTER TABLE "CADANIMAIS" DROP COLUMN "sexo";
ALTER TABLE "CADANIMAIS" DROP COLUMN "peso_medio_kg";
ALTER TABLE "CADANIMAIS" DROP COLUMN "area_atual_id";
ALTER TABLE "CADANIMAIS" DROP COLUMN "area_atual_nome";
ALTER TABLE "CADANIMAIS" DROP COLUMN "status";

-- 5. As colunas de lote da tarefa, com a FK e o índice delas (sem CASCADE e sem IF EXISTS).
ALTER TABLE "LancamentoTarefa" DROP CONSTRAINT "LancamentoTarefa_cliente_id_lote_id_fkey";
DROP INDEX "LancamentoTarefa_cliente_id_lote_id_idx";
ALTER TABLE "LancamentoTarefa" DROP COLUMN "lote_id";
ALTER TABLE "LancamentoTarefa" DROP COLUMN "lote_nome";
