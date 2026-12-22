# MAIKE — Abastecimento único: runbook de release (D-PROD-760)

> **Estado: `SCHEMA_APPLIED_PROD: SIM`** (2026-12-22, por volta das 16:58 UTC). Ensaiada antes em PostgreSQL 16 local.

Molde: [`MAIKE-LIXEIRA-RUNBOOK-RELEASE.md`](./MAIKE-LIXEIRA-RUNBOOK-RELEASE.md) (D-PROD-730).

## 0. O que muda no banco

**Nada é apagado e nenhuma linha é alterada.** Só a tabela `AbastecimentoBem` ganha campos. Migration `20270109100000_abastecimento_unico`, SHA-256
`e8e4cb800a63077a0914beda3574f69463cfcde93d3652c4ea6007b6971bb6e1` (pinado em `MIGRATIONS_APROVADAS` = checksum do Prisma).

| Parte | O quê |
|---|---|
| 9 colunas novas, vazias | a atividade (`maquina_servico_id`, `servico_id`), quem abasteceu, o setor, a área e a versão anterior de um corrigido |
| `tanque_id` | deixa de ser obrigatório: máquina sem tanque cadastrado também abastece |
| `observacao` | de 500 para 2000 caracteres |
| Regras | o `CHECK` do medidor passa a aceitar o medidor quebrado (sem leitura) e nasce o dos vínculos; 6 FKs `RESTRICT` |
| Índices | 6 comuns, com `cliente_id` primeiro (R10) |

**Classificador (`premerge-migrate`):** modo CONTRACT, com a decisão `D-PROD-760`, porque o modo EXPAND recusa em tabela antiga
qualquer coluna alargada, `CHECK` trocado ou FK. Guarda e as 20 instruções com texto pinado.

**Ordem com o merge:** aplicar **antes**. O código novo lê as colunas em toda consulta de abastecimento: sem elas, a tela responde
500, e o preflight do deploy barra a publicação (`COLUNAS_EXIGIDAS`). O código de hoje não usa as colunas e segue funcionando.

## 1. Trava e duração

`AbastecimentoBem` fica travada até o `COMMIT`; `MaquinaServico`, `ApontamentoAtividade`, `Fornecedor`, `Setor` e `AreaPastagem` recebem
`SHARE ROW EXCLUSIVE` pelas FKs (leitura segue, gravação espera). Em 2026-12-22 a tabela tinha 0 linhas em produção: milissegundos.

## 2. Antes — somente leitura

```sql
SELECT (SELECT system_identifier FROM pg_control_system()) AS sid,                                -- 7692130048193495360
       count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,  -- 126 (recontar)
       count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)  AS ruins,       -- 0
       (SELECT count(*) FROM "AbastecimentoBem") AS abastecimentos                                -- anotar
  FROM _prisma_migrations;
```

Contagem diferente do esperado: parar.

## 3. Aplicar

Uma única chamada, numa transação só. Qualquer falha desfaz tudo.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(72707371);
DO $guarda$
DECLARE n_ok int; n_ruim int;
BEGIN
  IF (SELECT system_identifier FROM pg_control_system()) <> 7692130048193495360 THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: alvo divergente';
  END IF;
  IF EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270109100000_abastecimento_unico') THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: migration já registrada';
  END IF;
  SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
         count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    INTO n_ok, n_ruim FROM _prisma_migrations;
  IF n_ok <> 126 OR n_ruim <> 0 THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: histórico com % concluídas e % com falha', n_ok, n_ruim;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270108100000_lixeira'
                   AND checksum = '36be6b906e88f2f3a4df86b417035841ed64465b0ad0d896314b96636b9ee7ec'
                   AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: a anterior não está concluída com o checksum do repositório';
  END IF;
END $guarda$;

-- >>> início de migration.sql, sem edição
-- ABASTECIMENTO-UNICO — um abastecimento só ("AbastecimentoBem"), lançado pelo menu ou pelo mapa: passa a guardar a
-- atividade em que a máquina estava, quem abasteceu, o setor e a área, e o tanque e a leitura do medidor deixam de ser
-- obrigatórios. Decisão, runbook e relatório em docs/engineering/ (MAIKE-ABASTECIMENTO-UNICO-*.md). O número da decisão
-- fica FORA deste arquivo de propósito: renumerar a decisão nunca muda o checksum.
--
-- CONTRACT condicionado (entrada fechada em MIGRATIONS_CONTRACT_APROVADAS). É ADITIVA para os dados: nenhuma linha muda
-- de valor, nenhuma coluna ou tabela sai ou muda de nome, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa, em
-- tabela antiga, DROP NOT NULL, coluna alargada, CHECK trocado e FK. Nesta ordem:
--   1. guarda (falha fechada antes de tocar em qualquer coisa): lock_timeout 5s e statement_timeout 120s locais à
--      transação, a trava consultiva do prisma migrate (72707369), o estado esperado (as tabelas existem, nenhuma coluna
--      nova existe, tanque_id ainda NOT NULL, observacao ainda VARCHAR(500) e o CHECK do medidor ainda exigindo a
--      leitura) e "AbastecimentoBem" travada em ACCESS EXCLUSIVE até o COMMIT;
--   2. as instruções pinadas: 9 colunas novas anuláveis e sem DEFAULT, tanque_id passa a anulável, observacao vai de 500
--      para 2000 caracteres (o limite do diário da máquina), o CHECK do medidor volta aceitando o contador SEM leitura
--      (toda linha gravada atende ao novo, que só alarga), o CHECK dos vínculos e as 6 FKs RESTRICT pelo cliente;
--   3. o resto pela allowlist EXPAND: 6 índices não únicos, pelo cliente.
--
-- Reversão operacional (não executada): numa migration nova, com nenhuma linha usando o que foi aberto.

-- Guarda: falha fechada se o banco não estiver no estado que a fatia conhece.
DO $$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '120s', true);
  PERFORM pg_advisory_xact_lock(72707369);
  IF to_regclass('public."AbastecimentoBem"') IS NULL
     OR to_regclass('public."MaquinaServico"') IS NULL
     OR to_regclass('public."ApontamentoAtividade"') IS NULL
     OR to_regclass('public."Fornecedor"') IS NULL
     OR to_regclass('public."Setor"') IS NULL
     OR to_regclass('public."AreaPastagem"') IS NULL THEN
    RAISE EXCEPTION 'abastecimento_unico: tabela ausente: schema fora do esperado; nada foi alterado';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'AbastecimentoBem'
               AND column_name IN ('maquina_servico_id', 'servico_id', 'responsavel_id', 'responsavel_nome', 'setor_id', 'setor_nome', 'area_id', 'area_nome', 'versao_de_id'))
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public."AbastecimentoBem"') AND attname = 'tanque_id' AND attnotnull AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'AbastecimentoBem' AND column_name = 'observacao' AND character_maximum_length = 500) THEN
    RAISE EXCEPTION 'abastecimento_unico: o abastecimento não está no formato anterior: migration já aplicada ou schema fora do esperado; nada foi alterado';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public."AbastecimentoBem"')
                   AND conname = 'AbastecimentoBem_medidor_check' AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%(medidor_leitura IS NOT NULL)%')
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public."AbastecimentoBem"') AND conname = 'AbastecimentoBem_vinculos_check') THEN
    RAISE EXCEPTION 'abastecimento_unico: os CHECKs do abastecimento não estão no formato anterior; nada foi alterado';
  END IF;
  -- Trava até o COMMIT: ninguém grava abastecimento enquanto as colunas e os CHECKs mudam.
  LOCK TABLE public."AbastecimentoBem" IN ACCESS EXCLUSIVE MODE;
END $$;

-- AlterTable (todas anuláveis, sem DEFAULT: as linhas existentes não mudam)
ALTER TABLE "AbastecimentoBem" ADD COLUMN "maquina_servico_id" VARCHAR(64);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "servico_id" VARCHAR(64);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "responsavel_id" VARCHAR(64);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "responsavel_nome" VARCHAR(255);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "setor_id" VARCHAR(64);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "setor_nome" VARCHAR(255);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "area_id" VARCHAR(64);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "area_nome" VARCHAR(255);
ALTER TABLE "AbastecimentoBem" ADD COLUMN "versao_de_id" VARCHAR(64);

-- AlterTable (a máquina sem tanque cadastrado também abastece; a observação do tamanho da do diário)
ALTER TABLE "AbastecimentoBem" ALTER COLUMN "tanque_id" DROP NOT NULL;
ALTER TABLE "AbastecimentoBem" ALTER COLUMN "observacao" SET DATA TYPE VARCHAR(2000);

-- CHECK do medidor: o contador pode ficar sem leitura (medidor quebrado); com leitura, a mesma regra de antes.
ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_medidor_check";
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_medidor_check" CHECK (("medidor_tipo" = 'SEM_MEDIDOR' AND "medidor_unidade" IS NULL AND "medidor_leitura" IS NULL AND "medidor_origem" IS NULL) OR ("medidor_tipo" IN ('HORIMETRO', 'ODOMETRO', 'CICLOS') AND "medidor_unidade" IS NOT NULL AND (("medidor_leitura" IS NULL AND "medidor_origem" IS NULL) OR ("medidor_leitura" IS NOT NULL AND "medidor_leitura" >= 0 AND "medidor_origem" IS NOT NULL AND "medidor_origem" = 'ABASTECIMENTO')) AND (("medidor_tipo" = 'HORIMETRO' AND "medidor_unidade" = 'h') OR ("medidor_tipo" = 'ODOMETRO' AND "medidor_unidade" = 'km') OR ("medidor_tipo" = 'CICLOS' AND "medidor_unidade" = 'ciclos'))));

-- CHECK dos vínculos: cada id com o seu par, a área sempre com o setor, e a versão anterior sempre cancelada.
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_vinculos_check" CHECK (("servico_id" IS NULL) = ("maquina_servico_id" IS NULL) AND ("responsavel_id" IS NULL) = ("responsavel_nome" IS NULL) AND ("setor_id" IS NULL) = ("setor_nome" IS NULL) AND ("area_id" IS NULL) = ("area_nome" IS NULL) AND ("area_id" IS NULL OR "setor_id" IS NOT NULL) AND ("versao_de_id" IS NULL OR ("status" = 'CANCELADO' AND "versao_de_id" <> "id")));

-- AddForeignKey (compostas pelo cliente)
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_maquina_servico_fkey" FOREIGN KEY ("cliente_id", "maquina_servico_id") REFERENCES "MaquinaServico"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_servico_fkey" FOREIGN KEY ("cliente_id", "servico_id") REFERENCES "ApontamentoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_responsavel_fkey" FOREIGN KEY ("cliente_id", "responsavel_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_setor_fkey" FOREIGN KEY ("cliente_id", "setor_id") REFERENCES "Setor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_area_fkey" FOREIGN KEY ("cliente_id", "area_id") REFERENCES "AreaPastagem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_versao_de_fkey" FOREIGN KEY ("cliente_id", "versao_de_id") REFERENCES "AbastecimentoBem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "AbastecimentoBem_maquina_servico_idx" ON "AbastecimentoBem"("cliente_id", "maquina_servico_id");
CREATE INDEX "AbastecimentoBem_servico_idx" ON "AbastecimentoBem"("cliente_id", "servico_id");
CREATE INDEX "AbastecimentoBem_responsavel_idx" ON "AbastecimentoBem"("cliente_id", "responsavel_id");
CREATE INDEX "AbastecimentoBem_setor_idx" ON "AbastecimentoBem"("cliente_id", "setor_id");
CREATE INDEX "AbastecimentoBem_area_idx" ON "AbastecimentoBem"("cliente_id", "area_id");
CREATE INDEX "AbastecimentoBem_versao_de_idx" ON "AbastecimentoBem"("cliente_id", "versao_de_id");
-- <<< fim de migration.sql

INSERT INTO _prisma_migrations
  (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
VALUES (gen_random_uuid()::text, 'e8e4cb800a63077a0914beda3574f69463cfcde93d3652c4ea6007b6971bb6e1', now(),
        '20270109100000_abastecimento_unico', NULL, NULL, now(), 1);
COMMIT;
```

## 4. Depois — somente leitura

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,  -- 127
       count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)  AS ruins,       -- 0
       (SELECT count(*) FROM "AbastecimentoBem") AS abastecimentos                                -- o mesmo do §2
  FROM _prisma_migrations;
SELECT count(*) FROM information_schema.columns WHERE table_name = 'AbastecimentoBem'             -- 9
   AND column_name IN ('maquina_servico_id', 'servico_id', 'responsavel_id', 'responsavel_nome', 'setor_id', 'setor_nome', 'area_id', 'area_nome', 'versao_de_id');
SELECT conname, convalidated FROM pg_constraint WHERE conrelid = '"AbastecimentoBem"'::regclass
   AND conname IN ('AbastecimentoBem_medidor_check', 'AbastecimentoBem_vinculos_check', 'AbastecimentoBem_versao_de_fkey'); -- 3 linhas, t
```

Depois do merge: lançar um abastecimento de teste pelo menu, ver no diário da máquina e cancelar.

## 5. Volta

Primeiro o código anterior volta ao ar: ele ignora as colunas novas, que podem ficar. Só há um cuidado: o código anterior não esconde
as versões guardadas de um abastecimento corrigido, que apareceriam como canceladas. Para desfazer também o banco, com a liberação do
proprietário, e só se nenhum abastecimento usar o que foi aberto (a guarda recusa):

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
LOCK TABLE "AbastecimentoBem" IN ACCESS EXCLUSIVE MODE;
DO $volta$
BEGIN
  IF EXISTS (SELECT 1 FROM "AbastecimentoBem" WHERE maquina_servico_id IS NOT NULL OR responsavel_id IS NOT NULL OR setor_id IS NOT NULL
               OR versao_de_id IS NOT NULL OR tanque_id IS NULL OR length(observacao) > 500
               OR (medidor_tipo <> 'SEM_MEDIDOR' AND medidor_leitura IS NULL)) THEN
    RAISE EXCEPTION 'VOLTA RECUSADA: há abastecimento no formato novo; nada foi alterado';
  END IF;
END $volta$;
ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_vinculos_check", DROP CONSTRAINT "AbastecimentoBem_medidor_check";
ALTER TABLE "AbastecimentoBem" DROP COLUMN "maquina_servico_id", DROP COLUMN "servico_id", DROP COLUMN "responsavel_id", DROP COLUMN "responsavel_nome",
  DROP COLUMN "setor_id", DROP COLUMN "setor_nome", DROP COLUMN "area_id", DROP COLUMN "area_nome", DROP COLUMN "versao_de_id";
ALTER TABLE "AbastecimentoBem" ALTER COLUMN "tanque_id" SET NOT NULL, ALTER COLUMN "observacao" SET DATA TYPE VARCHAR(500);
ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_medidor_check" CHECK (("medidor_tipo" = 'SEM_MEDIDOR' AND "medidor_unidade" IS NULL AND "medidor_leitura" IS NULL AND "medidor_origem" IS NULL) OR ("medidor_tipo" IN ('HORIMETRO', 'ODOMETRO', 'CICLOS') AND "medidor_unidade" IS NOT NULL AND "medidor_leitura" IS NOT NULL AND "medidor_origem" IS NOT NULL AND "medidor_origem" = 'ABASTECIMENTO' AND "medidor_leitura" >= 0 AND (("medidor_tipo" = 'HORIMETRO' AND "medidor_unidade" = 'h') OR ("medidor_tipo" = 'ODOMETRO' AND "medidor_unidade" = 'km') OR ("medidor_tipo" = 'CICLOS' AND "medidor_unidade" = 'ciclos'))));
COMMIT;
```

O registro em `_prisma_migrations` fica, e uma migration nova formaliza a volta.

## 6. Ensaio local

2026-12-22, PostgreSQL 16, nunca produção. Banco com as 126 migrations anteriores e 10 abastecimentos gravados pelo código de hoje, de
2 organizações (do estoque, de posto externo, sem medidor e cancelado). Os blocos dos §2 a §5 foram extraídos deste arquivo e rodados
como estão, só com o identificador do banco local no lugar do de produção:

- aplicar: concluída em 0,07 s, 127 no histórico; **todas as linhas de todas as tabelas iguais** (contagem e impressão digital de cada
  tabela, antes e depois), fora o histórico do Prisma; as 9 colunas novas vazias;
- aplicar de novo: recusada pela guarda, sem mudar nada;
- `prisma migrate status` em dia e `prisma migrate diff` contra o `schema.prisma`: sem diferença;
- o código de hoje lista e abre os abastecimentos com o banco novo; o código novo lista, abre, corrige e cancela as linhas antigas;
- volta: as linhas ficam iguais e o banco volta a bater com o `schema.prisma` de hoje; com um abastecimento já no formato novo, recusa.

## 7. Registro

| Data | O quê |
|---|---|
| 2026-12-22 | Preparada e ensaiada só em PostgreSQL 16 local. Nada aplicado em produção |
| 2026-12-22 | Aplicada em produção numa transação só, por volta das 16:58 UTC, antes do merge do servidor. Conferido depois: 127 migrations aplicadas (126 antes), nenhuma com falha, checksum igual ao pinado, 9 colunas, 8 restrições e 6 índices no lugar, 0 abastecimentos antes e depois |
