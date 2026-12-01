-- MAIKE-REBANHO-PASTO-CATEGORIA, etapa 3B-2 — CADANIMAIS e limpeza do banco. Plano, desenho, decisão, relatório e
-- runbook em docs/engineering/ (REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md, REBANHO-ETAPA3A-DESENHO.md e
-- REBANHO-ETAPA3B2-*.md). O número da decisão fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o
-- checksum aplicado.
--
-- MODO CONTRACT (exceção fechada à D-PROD-72 item 3 e à D-PROD-107 R7, como as anteriores). O classificador do premerge
-- só a aceita pela entrada fechada de MIGRATIONS_CONTRACT_APROVADAS: guarda DO com hash pinado como PRIMEIRA instrução,
-- depois exatamente os 3 DROP TABLE do rastreio da migração da etapa 3A (filhas antes da mãe) e exatamente as 37
-- instruções abaixo, nesta ordem e com texto pinado. Sem resto: nada é criado além do UNIQUE pinado.
--
-- O que muda, na ordem:
--  1. o rastreio da migração da etapa 3A sai (a volta saiu do código na etapa 3B-1): "RebanhoMigracaoItem",
--     "RebanhoPosicaoMigrada" e "RebanhoMigracaoModelo";
--  2. cada entrada com cabeças e sem linha ganha UMA linha (ordem 0, a mesma da tela) feita das colunas dela — as
--     mesmas que o servidor e o app já liam (`linhasDaEntrada`): categoria, sexo e categoria de manejo da entrada (ou
--     as atuais, sem a da entrada; sem categoria nenhuma, vazia), cabeças da entrada, peso de entrada (ou o médio;
--     zero = desconhecido), raça, idade e sistema. Entra também a entrada excluída (o histórico fica completo) e a
--     origem NASCIMENTO. Entrada com 0 cabeças continua sem linha (como o servidor já a lia). Id determinístico:
--     'linha_' || id da entrada;
--  3. as posições antigas (chave que não começa por ["pc", — anteriores ao modelo pasto × categoria) saem, já vazias:
--     antes, os pesos e as partidas (todos inativos, conferido pela guarda) que ainda as citam;
--  4. "PosicaoRebanho" perde "lote_entrada_id" (com a FK e o índice), "linhagem" e "numero_lote";
--  5. "Lote" passa a "CADANIMAIS" (mesmo OID, mesmas linhas, RLS, políticas e grants), com a pkey, as 4 FKs e os 9
--     índices renomeados para os nomes que o Prisma espera com @@map("CADANIMAIS"); as FKs que apontam para a tabela
--     (CADANIMAISLINHA e LancamentoTarefa) seguem o OID e não mudam de nome;
--  6. "CADANIMAIS" perde as 7 colunas da entrada que as linhas guardam: "quantidade_entrada", "categoria_entrada",
--     "categoria_manejo_entrada_id", "categoria_manejo_entrada_nome", "peso_entrada_kg", "idade_media_meses" e
--     "raca_predominante";
--  7. UNIQUE ("cliente_id", "empresa_id", "id") em "CADANIMAIS", alvo da FK composta da origem;
--  8. "PartidaRebanho"."origem_id" NOT NULL, com a FK composta pelo tenant e pela empresa para "CADANIMAIS", RESTRICT;
--  9. "RebanhoLedgerAtivacao"."modelo" NOT NULL DEFAULT 'pasto_categoria' e CHECK ("modelo" = 'pasto_categoria').
--
-- A guarda (falha fechada; qualquer recusa desfaz TUDO, nada é aplicado):
--  - lock_timeout 5s e statement_timeout 300s locais à transação; pg_advisory_xact_lock(72707369), a mesma trava do
--    prisma migrate;
--  - as tabelas existem, "CADANIMAIS" não existe (nem como tipo), as colunas que saem existem, "origem_id" ainda é
--    anulável, "modelo" ainda é anulável e nenhum nome novo está ocupado;
--  - LOCK de "RebanhoLedgerAtivacao", "Lote", "CADANIMAISLINHA", "PosicaoRebanho", "PartidaRebanho", "PesoRebanho",
--    "LancamentoTarefa" e do rastreio em ACCESS EXCLUSIVE antes de contar;
--  - recusa se: alguma ativação não está no modelo 'pasto_categoria'; alguma partida não tem origem; alguma origem não
--    é uma entrada da mesma empresa; alguma posição antiga tem cabeças, partida ativa, saldo de partidas ativas
--    diferente de zero, peso ativo ou tarefa; alguma posição do modelo novo tem "lote_entrada_id", "numero_lote" ou
--    "linhagem" preenchidos (seria perdido); alguma entrada que vai ganhar a linha não tem a fazenda cadastrada;
--    alguma entrada com linhas tem a soma das cabeças diferente de "quantidade_entrada";
--  - recusa se alguma função ou procedure de schema não-sistema cita a tabela pelo nome físico antigo ("Lote") ou as
--    tabelas do rastreio (quebraria depois).
-- Visão, regra ou FK de fora que dependa do que sai faz o DROP falhar (sem CASCADE) e desfaz tudo.
--
-- Ordem da release: o runtime novo lê "CADANIMAIS" e o runtime antigo lê "Lote" — esta migration entra logo antes do
-- merge da PR, pelo runbook (REBANHO-ETAPA3B2-RUNBOOK-RELEASE.md), e a janela entre os dois fica no runbook.
--
-- Reversão: não há reversão automática. As posições antigas, os pesos inativos delas, o rastreio da migração e os
-- valores das 7 colunas só voltam do backup anotado no runbook (as cabeças, o peso, a categoria, a raça e a idade de
-- cada entrada continuam nas linhas).

-- 1. Guarda (PRIMEIRA instrução; hash pinado em MIGRATIONS_CONTRACT_APROVADAS).
DO $$
DECLARE
  colunas_entrada constant text[] := ARRAY['quantidade_entrada', 'categoria_entrada', 'categoria_manejo_entrada_id', 'categoria_manejo_entrada_nome', 'peso_entrada_kg', 'idade_media_meses', 'raca_predominante'];
  colunas_posicao constant text[] := ARRAY['lote_entrada_id', 'linhagem', 'numero_lote'];
  nomes_novos constant text[] := ARRAY['CADANIMAIS_pkey', 'CADANIMAIS_cliente_id_id_key', 'CADANIMAIS_cliente_id_numero_lote_key', 'CADANIMAIS_cliente_id_empresa_id_idx', 'CADANIMAIS_cliente_id_setor_id_idx', 'CADANIMAIS_cliente_id_area_atual_id_idx', 'CADANIMAIS_cliente_id_status_idx', 'CADANIMAIS_cliente_id_nome_idx', 'CADANIMAIS_cliente_id_updatedAt_id_idx', 'CADANIMAIS_cliente_nascimento_evento_idx', 'CADANIMAIS_cliente_id_empresa_id_id_key'];
  n bigint;
  ocupados text;
  rotinas text;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '300s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."Lote"') IS NULL OR to_regclass('public."CADANIMAISLINHA"') IS NULL
     OR to_regclass('public."PosicaoRebanho"') IS NULL OR to_regclass('public."PartidaRebanho"') IS NULL
     OR to_regclass('public."PesoRebanho"') IS NULL OR to_regclass('public."RebanhoLedgerAtivacao"') IS NULL
     OR to_regclass('public."LancamentoTarefa"') IS NULL OR to_regclass('public."RebanhoMigracaoModelo"') IS NULL
     OR to_regclass('public."RebanhoPosicaoMigrada"') IS NULL OR to_regclass('public."RebanhoMigracaoItem"') IS NULL THEN
    RAISE EXCEPTION 'cadanimais_contract: tabela esperada ausente: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  IF to_regclass('public."CADANIMAIS"') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_type y WHERE y.typnamespace = 'public'::regnamespace AND y.typname = 'CADANIMAIS') THEN
    RAISE EXCEPTION 'cadanimais_contract: o nome public.CADANIMAIS já está ocupado: o RENAME falharia; nada foi alterado';
  END IF;
  SELECT string_agg(x, ', ' ORDER BY x) INTO ocupados FROM unnest(nomes_novos) AS x WHERE to_regclass(format('public.%I', x)) IS NOT NULL;
  IF ocupados IS NOT NULL THEN
    RAISE EXCEPTION 'cadanimais_contract: nome novo já ocupado (%): o RENAME falharia; nada foi alterado', ocupados;
  END IF;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = to_regclass('public."Lote"') AND a.attname = ANY (colunas_entrada) AND a.attnum > 0 AND NOT a.attisdropped;
  IF n <> 7 THEN
    RAISE EXCEPTION 'cadanimais_contract: Lote tem % das 7 colunas da entrada: migration já aplicada ou schema fora do esperado; nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM pg_attribute a
   WHERE a.attrelid = to_regclass('public."PosicaoRebanho"') AND a.attname = ANY (colunas_posicao) AND a.attnum > 0 AND NOT a.attisdropped;
  IF n <> 3 THEN
    RAISE EXCEPTION 'cadanimais_contract: PosicaoRebanho tem % das 3 colunas antigas: migration já aplicada ou schema fora do esperado; nada foi alterado', n;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public."PartidaRebanho"') AND a.attname = 'origem_id' AND NOT a.attisdropped AND NOT a.attnotnull)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public."RebanhoLedgerAtivacao"') AND a.attname = 'modelo' AND NOT a.attisdropped AND NOT a.attnotnull) THEN
    RAISE EXCEPTION 'cadanimais_contract: PartidaRebanho.origem_id ou RebanhoLedgerAtivacao.modelo já é NOT NULL (ou não existe): migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO rotinas
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema') AND ns.nspname NOT LIKE 'pg\_%'
     AND p.prosrc ~ '"Lote"|RebanhoMigracaoModelo|RebanhoPosicaoMigrada|RebanhoMigracaoItem';
  IF rotinas IS NOT NULL THEN
    RAISE EXCEPTION 'cadanimais_contract: função ou procedure cita a tabela pelo nome físico antigo ou o rastreio que sai (%): quebraria depois; nada foi alterado', rotinas;
  END IF;

  LOCK TABLE public."RebanhoLedgerAtivacao", public."Lote", public."CADANIMAISLINHA", public."PosicaoRebanho", public."PartidaRebanho", public."PesoRebanho", public."LancamentoTarefa", public."RebanhoMigracaoItem", public."RebanhoPosicaoMigrada", public."RebanhoMigracaoModelo" IN ACCESS EXCLUSIVE MODE;

  SELECT count(*) INTO n FROM public."RebanhoLedgerAtivacao" a WHERE a.modelo IS DISTINCT FROM 'pasto_categoria';
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_contract: % fazenda(s) com o ledger fora do modelo pasto_categoria: ative o modelo antes; nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM public."PartidaRebanho" x WHERE x.origem_id IS NULL;
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_contract: % partida(s) sem origem: o NOT NULL falharia; nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM public."PartidaRebanho" x
   WHERE NOT EXISTS (SELECT 1 FROM public."Lote" l WHERE l.cliente_id = x.cliente_id AND l.empresa_id = x.empresa_id AND l.id = x.origem_id);
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_contract: % partida(s) com origem que não é entrada da mesma fazenda: a FK falharia; nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM public."PosicaoRebanho" p
   WHERE left(p.chave_identidade, 6) <> '["pc",'
     AND (p.quantidade_cabecas <> 0
          OR EXISTS (SELECT 1 FROM public."PartidaRebanho" x WHERE x.cliente_id = p.cliente_id AND x.posicao_id = p.id AND x.ativa)
          OR EXISTS (SELECT 1 FROM public."PesoRebanho" w WHERE w.cliente_id = p.cliente_id AND w.posicao_id = p.id AND w.ativa)
          OR EXISTS (SELECT 1 FROM public."LancamentoTarefa" t WHERE t.cliente_id = p.cliente_id AND t.posicao_id = p.id));
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_contract: % posição(ões) antiga(s) com cabeças, partida ou peso ativos ou tarefa: nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM public."PosicaoRebanho" p
   WHERE left(p.chave_identidade, 6) = '["pc",'
     AND (p.lote_entrada_id IS NOT NULL OR p.numero_lote IS NOT NULL OR p.linhagem::text <> '[]');
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_contract: % posição(ões) do modelo novo com lote_entrada_id, numero_lote ou linhagem preenchidos (seriam perdidos): nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM public."Lote" l
   WHERE NOT EXISTS (SELECT 1 FROM public."CADANIMAISLINHA" x WHERE x.cliente_id = l.cliente_id AND x.entrada_id = l.id)
     AND l.quantidade_entrada > 0
     AND NOT EXISTS (SELECT 1 FROM public."Empresa" e WHERE e.cliente_id = l.cliente_id AND e.id = l.empresa_id);
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_contract: % entrada(s) sem linha cuja fazenda não existe (a FK da linha falharia): nada foi alterado', n;
  END IF;
  SELECT count(*) INTO n FROM public."Lote" l
   WHERE EXISTS (SELECT 1 FROM public."CADANIMAISLINHA" x WHERE x.cliente_id = l.cliente_id AND x.entrada_id = l.id)
     AND l.quantidade_entrada IS DISTINCT FROM (SELECT sum(x.cabecas) FROM public."CADANIMAISLINHA" x WHERE x.cliente_id = l.cliente_id AND x.entrada_id = l.id);
  IF n > 0 THEN
    RAISE EXCEPTION 'cadanimais_contract: % entrada(s) com linhas cuja soma de cabeças difere de quantidade_entrada (seria perdido): nada foi alterado', n;
  END IF;
END $$;

-- 2. O rastreio da migração da etapa 3A (filhas antes da mãe; sem CASCADE).
DROP TABLE "RebanhoMigracaoItem";
DROP TABLE "RebanhoPosicaoMigrada";
DROP TABLE "RebanhoMigracaoModelo";

-- 3. Uma linha (ordem 0) para cada entrada que ainda não tem nenhuma, das colunas dela.
INSERT INTO "CADANIMAISLINHA" ("id", "cliente_id", "empresa_id", "entrada_id", "ordem", "categoria", "sexo", "categoria_manejo_id", "categoria_manejo_nome", "cabecas", "peso_medio_kg", "peso_origem_medio_kg", "raca", "idade_media_meses", "sistema_produtivo", "createdAt", "updatedAt") SELECT 'linha_' || l."id", l."cliente_id", l."empresa_id", l."id", 0, coalesce(l."categoria_entrada", l."categoria", ''), l."sexo", coalesce(l."categoria_manejo_entrada_id", l."categoria_manejo_id"), coalesce(l."categoria_manejo_entrada_nome", l."categoria_manejo_nome"), l."quantidade_entrada", CASE WHEN coalesce(l."peso_entrada_kg", l."peso_medio_kg") > 0 THEN coalesce(l."peso_entrada_kg", l."peso_medio_kg") END, NULL, l."raca_predominante", l."idade_media_meses", l."sistema_produtivo", l."createdAt", l."createdAt" FROM "Lote" AS l WHERE l."quantidade_entrada" > 0 AND NOT EXISTS (SELECT 1 FROM "CADANIMAISLINHA" AS x WHERE x."cliente_id" = l."cliente_id" AND x."entrada_id" = l."id");

-- 4. As posições antigas, vazias: primeiro os pesos e as partidas (inativos) que ainda as citam.
DELETE FROM "PesoRebanho" AS w USING "PosicaoRebanho" AS p WHERE p."cliente_id" = w."cliente_id" AND p."id" = w."posicao_id" AND left(p."chave_identidade", 6) <> '["pc",';
DELETE FROM "PartidaRebanho" AS x USING "PosicaoRebanho" AS p WHERE p."cliente_id" = x."cliente_id" AND p."id" = x."posicao_id" AND left(p."chave_identidade", 6) <> '["pc",';
DELETE FROM "PosicaoRebanho" WHERE left("chave_identidade", 6) <> '["pc",';

-- 5. As colunas da posição antiga (a FK e o índice antes; sem CASCADE e sem IF EXISTS).
ALTER TABLE "PosicaoRebanho" DROP CONSTRAINT "PosicaoRebanho_cliente_id_lote_entrada_id_fkey";
DROP INDEX "PosicaoRebanho_cliente_id_lote_entrada_id_idx";
ALTER TABLE "PosicaoRebanho" DROP COLUMN "lote_entrada_id";
ALTER TABLE "PosicaoRebanho" DROP COLUMN "linhagem";
ALTER TABLE "PosicaoRebanho" DROP COLUMN "numero_lote";

-- 6. O nome físico novo da tabela e dos objetos dela (os que o Prisma espera com @@map("CADANIMAIS")).
ALTER TABLE "Lote" RENAME TO "CADANIMAIS";
ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "Lote_pkey" TO "CADANIMAIS_pkey";
ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "Lote_cliente_id_fkey" TO "CADANIMAIS_cliente_id_fkey";
ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "Lote_cliente_id_setor_id_fkey" TO "CADANIMAIS_cliente_id_setor_id_fkey";
ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "Lote_cliente_id_area_entrada_id_fkey" TO "CADANIMAIS_cliente_id_area_entrada_id_fkey";
ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "Lote_cliente_id_area_atual_id_fkey" TO "CADANIMAIS_cliente_id_area_atual_id_fkey";
ALTER INDEX "Lote_cliente_id_id_key" RENAME TO "CADANIMAIS_cliente_id_id_key";
ALTER INDEX "Lote_cliente_id_numero_lote_key" RENAME TO "CADANIMAIS_cliente_id_numero_lote_key";
ALTER INDEX "Lote_cliente_id_empresa_id_idx" RENAME TO "CADANIMAIS_cliente_id_empresa_id_idx";
ALTER INDEX "Lote_cliente_id_setor_id_idx" RENAME TO "CADANIMAIS_cliente_id_setor_id_idx";
ALTER INDEX "Lote_cliente_id_area_atual_id_idx" RENAME TO "CADANIMAIS_cliente_id_area_atual_id_idx";
ALTER INDEX "Lote_cliente_id_status_idx" RENAME TO "CADANIMAIS_cliente_id_status_idx";
ALTER INDEX "Lote_cliente_id_nome_idx" RENAME TO "CADANIMAIS_cliente_id_nome_idx";
ALTER INDEX "Lote_cliente_id_updatedAt_id_idx" RENAME TO "CADANIMAIS_cliente_id_updatedAt_id_idx";
ALTER INDEX "Lote_cliente_nascimento_evento_idx" RENAME TO "CADANIMAIS_cliente_nascimento_evento_idx";

-- 7. As 7 colunas da entrada que as linhas guardam (sem CASCADE e sem IF EXISTS).
ALTER TABLE "CADANIMAIS" DROP COLUMN "quantidade_entrada";
ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria_entrada";
ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria_manejo_entrada_id";
ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria_manejo_entrada_nome";
ALTER TABLE "CADANIMAIS" DROP COLUMN "peso_entrada_kg";
ALTER TABLE "CADANIMAIS" DROP COLUMN "idade_media_meses";
ALTER TABLE "CADANIMAIS" DROP COLUMN "raca_predominante";

-- 8. A origem da partida: o alvo da FK composta, o NOT NULL e a FK (tenant + fazenda), RESTRICT.
CREATE UNIQUE INDEX "CADANIMAIS_cliente_id_empresa_id_id_key" ON "CADANIMAIS"("cliente_id", "empresa_id", "id");
ALTER TABLE "PartidaRebanho" ALTER COLUMN "origem_id" SET NOT NULL;
ALTER TABLE "PartidaRebanho" ADD CONSTRAINT "PartidaRebanho_cliente_id_empresa_id_origem_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "origem_id") REFERENCES "CADANIMAIS"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 9. O modelo da fazenda: um só.
ALTER TABLE "RebanhoLedgerAtivacao" ALTER COLUMN "modelo" SET DEFAULT 'pasto_categoria';
ALTER TABLE "RebanhoLedgerAtivacao" ALTER COLUMN "modelo" SET NOT NULL;
ALTER TABLE "RebanhoLedgerAtivacao" ADD CONSTRAINT "RebanhoLedgerAtivacao_modelo_valido" CHECK ("modelo" = 'pasto_categoria');
