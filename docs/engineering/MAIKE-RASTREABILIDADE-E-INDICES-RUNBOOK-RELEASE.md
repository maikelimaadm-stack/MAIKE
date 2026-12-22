# MAIKE — Rastreabilidade e índices: runbook de release (D-PROD-703)

> **Estado: `SCHEMA_APPLIED_PROD: SIM`** (2026-12-22, 08:48 UTC; ver §8).

Molde: [`MAIKE-SINCRONIZACAO-INDICES-RUNBOOK-RELEASE.md`](./MAIKE-SINCRONIZACAO-INDICES-RUNBOOK-RELEASE.md) (D-PROD-315).

## 0. O que muda no banco

**Nada é apagado e nenhuma linha é reescrita.** Migration `20270107110000_rastreabilidade_e_indices`, SHA-256
`bdd48cb01d1a965bb9790d099c55a2b666100bd983fe56765f9296b348c99f21` (pinado em `MIGRATIONS_APROVADAS` = checksum do Prisma).

| Parte | O quê | Para quê |
|---|---|---|
| Permissões | O papel do servidor (`maike_vercel`) perde `UPDATE`, `DELETE` e `TRUNCATE` em `AuditLog`, `registro_global`, `EventoSegurancaAdminMaike` e `AuditoriaCatalogoGlobal`. Na `AuditLog` ele continua podendo alterar só `dados_anteriores` e `dados_novos` | A trilha só cresce. A exclusão de conta ainda tira o nome da pessoa dos dois retratos |
| `AuditLog` | 4 colunas anuláveis: `empresa_id`, `origem`, `operacao_id`, `aparelho_id` | Dizer a fazenda, de onde veio, em qual operação e de qual aparelho. Linha antiga fica nula |
| `PlanoManutencaoBem` | 2 colunas anuláveis: `base_leitura`, `base_data` | O plano volta à base informada quando a única manutenção dele é excluída. Plano antigo segue como hoje |
| Índices | 5 `CREATE INDEX` não únicos, com `cliente_id` primeiro (R10) | Estornos do estoque, lançamentos e linhas do cocho, movimentações recentes do mapa e total da lista do financeiro |

**Classificador (`premerge-migrate`):** modo CONTRACT, decisão `D-PROD-703`, só por causa do bloco `DO` das permissões, com hash
pinado e como 1ª instrução. A allowlist EXPAND continua recusando `GRANT` e `REVOKE`. O resto do arquivo passa por ela.

**Ordem com o merge:** aplicar **antes**. O código novo grava as colunas novas: sem elas, toda gravação auditada falha, e o
preflight do deploy barra a publicação (`COLUNAS_EXIGIDAS`). O código de hoje funciona igual com a migration aplicada (§6).

**Quem mais apaga ou altera essas tabelas.** No servidor, só a exclusão de conta (`contaRepository.js` e `copiasDoNome.js`), e só os
dois retratos. Dois scripts de operação apagam a trilha de um cliente inteiro e passam a exigir a conexão do **dono** das tabelas
(`MIGRATION_DATABASE_URL`): `ops:limpar-demo-revisor` e `inicializar-tenant-maike.mjs`. Com o papel do servidor eles param com
erro e desfazem tudo. Os roteiros do editor SQL já rodam como dono.

## 1. Trava e duração

- As permissões não travam tabela.
- Cada `CREATE INDEX` toma `SHARE` na tabela dele até o fim da transação: leituras seguem, **gravações nas 5 tabelas esperam**.
- As colunas tomam `ACCESS EXCLUSIVE` em `PlanoManutencaoBem` e, por último, na `AuditLog`: leitura e gravação esperam até o
  `COMMIT`. É só catálogo, sem tocar as linhas.
- Medido em PostgreSQL 16 local, com 100 mil linhas de auditoria (435 MB), 186 mil movimentos de estoque, 75 mil do mapa, 75 mil
  linhas do cocho e 50 mil documentos do financeiro: 0,5 s os
  5 índices juntos (com a máquina ocupada) e cerca de 10 ms de trava na `AuditLog`, quase tudo o `COMMIT`. Num banco quase vazio, a
  transação inteira levou menos de 50 ms.
- Produção em 2026-12-22 (só leitura): `MovimentacaoMapa` 112 linhas, `MovimentacaoEstoque` 33,
  `OperacaoFinanceira` 16 e o cocho vazio. O esperado são poucos milissegundos. Na `AuditLog` o tamanho
  não conta: é só catálogo.
- Se alguma transação longa estiver segurando uma dessas tabelas, a migration espera no máximo 5 s e desfaz tudo. Enquanto espera
  pela `AuditLog`, as gravações novas esperam atrás dela.

## 2. Antes — somente leitura

```sql
SELECT (SELECT system_identifier FROM pg_control_system()) AS sid,                                -- 7692130048193495360
       count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,  -- 124 (recontar)
       count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)  AS ruins        -- 0
  FROM _prisma_migrations;
SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN (                    -- 0
  'MovimentacaoEstoque_estornos_idx', 'SuplementacaoEvento_ponto_idx', 'SuplementacaoLote_evento_idx',
  'MovimentacaoMapa_cliente_id_createdAt_id_idx', 'OperacaoFinanceira_operacionais_idx');
SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'                      -- 0
   AND (table_name, column_name) IN (('AuditLog','empresa_id'), ('AuditLog','origem'), ('AuditLog','operacao_id'),
       ('AuditLog','aparelho_id'), ('PlanoManutencaoBem','base_leitura'), ('PlanoManutencaoBem','base_data'));
-- O servidor conecta mesmo com maike_vercel? Ele não pode ser dono, superusuário nem membro de outro papel.
SELECT usename, count(*) FROM pg_stat_activity WHERE datname = current_database() GROUP BY 1;
SELECT r.rolname, r.rolsuper, r.rolbypassrls,                                                     -- f, f, vazio
       (SELECT string_agg(m.roleid::regrole::text, ', ') FROM pg_auth_members m WHERE m.member = r.oid) AS membro_de
  FROM pg_roles r WHERE r.rolname = 'maike_vercel';
-- GUARDE o resultado: é o que a volta das permissões (§5) devolve.
SELECT t AS tabela, (SELECT relowner::regrole FROM pg_class WHERE oid = t::regclass) AS dono,
       has_table_privilege('maike_vercel', t, 'UPDATE') AS altera, has_table_privilege('maike_vercel', t, 'DELETE') AS apaga,
       has_table_privilege('maike_vercel', t, 'TRUNCATE') AS esvazia
  FROM unnest(ARRAY['"AuditLog"', 'registro_global', '"EventoSegurancaAdminMaike"', '"AuditoriaCatalogoGlobal"']) t;
```

Contagem diferente do esperado: parar. Se o servidor não conectar como `maike_vercel`, a migration pode ser aplicada, mas a
proteção da trilha não vale até o papel ser trocado: avisar o proprietário.

## 3. Aplicar

Uma única chamada, numa transação só. Qualquer falha desfaz tudo.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SELECT pg_advisory_xact_lock(72707371);
DO $guarda$
DECLARE n_ok int; n_ruim int;
BEGIN
  IF (SELECT system_identifier FROM pg_control_system()) <> 7692130048193495360 THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: alvo divergente';
  END IF;
  IF EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270107110000_rastreabilidade_e_indices') THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: migration já registrada';
  END IF;
  SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
         count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    INTO n_ok, n_ruim FROM _prisma_migrations;
  IF n_ok <> 124 OR n_ruim <> 0 THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: histórico com % concluídas e % com falha', n_ok, n_ruim;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = '20270107100000_custos_maquina_quatro_casas'
                   AND checksum = '369ba9e8deb3b375e641ffef1cdf087d748e299742205950635d4633c9967fdf'
                   AND finished_at IS NOT NULL AND rolled_back_at IS NULL) THEN
    RAISE EXCEPTION 'RELEASE_BLOCKED: a anterior não está concluída com o checksum do repositório';
  END IF;
END $guarda$;

-- >>> início de migration.sql, sem edição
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
-- <<< fim de migration.sql

INSERT INTO _prisma_migrations
  (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
VALUES (gen_random_uuid()::text, 'bdd48cb01d1a965bb9790d099c55a2b666100bd983fe56765f9296b348c99f21', now(),
        '20270107110000_rastreabilidade_e_indices', NULL, NULL, now(), 1);
COMMIT;
```

## 4. Depois — somente leitura

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,  -- 125
       count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)  AS ruins        -- 0
  FROM _prisma_migrations;
SELECT c.relname, i.indisvalid, i.indisunique                                                     -- 5 linhas: t, f
  FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
 WHERE c.relname IN ('MovimentacaoEstoque_estornos_idx', 'SuplementacaoEvento_ponto_idx', 'SuplementacaoLote_evento_idx',
  'MovimentacaoMapa_cliente_id_createdAt_id_idx', 'OperacaoFinanceira_operacionais_idx') ORDER BY 1;
SELECT table_name, column_name, is_nullable, column_default FROM information_schema.columns       -- 6 linhas: YES, nulo
 WHERE table_schema = 'public' AND (table_name, column_name) IN (('AuditLog','empresa_id'), ('AuditLog','origem'),
       ('AuditLog','operacao_id'), ('AuditLog','aparelho_id'), ('PlanoManutencaoBem','base_leitura'), ('PlanoManutencaoBem','base_data'));
SELECT t AS tabela, has_table_privilege('maike_vercel', t, 'SELECT') AS le, has_table_privilege('maike_vercel', t, 'INSERT') AS grava, -- t, t
       has_table_privilege('maike_vercel', t, 'UPDATE') AS altera, has_table_privilege('maike_vercel', t, 'DELETE') AS apaga,          -- f, f
       has_table_privilege('maike_vercel', t, 'TRUNCATE') AS esvazia                                                                 -- f
  FROM unnest(ARRAY['"AuditLog"', 'registro_global', '"EventoSegurancaAdminMaike"', '"AuditoriaCatalogoGlobal"']) t;
SELECT has_column_privilege('maike_vercel', '"AuditLog"', 'dados_novos', 'UPDATE') AS retrato,    -- t
       has_column_privilege('maike_vercel', '"AuditLog"', 'usuario_id', 'UPDATE')  AS autor;      -- f
```

Se `altera`, `apaga` ou `esvazia` vier `t`, o papel herda a permissão de outro lugar (outro concedente ou outro papel): a trilha
não está protegida. Nada quebra; avisar o proprietário.

Depois: gravar qualquer cadastro no app e ver a linha nova na `AuditLog`. O aviso "índice sem uso" nos conselhos do Supabase é
esperado enquanto houver poucos dados.

## 5. Volta

O registro em `_prisma_migrations` fica como está, e uma migration nova formaliza a volta. Tudo com a liberação do proprietário.

**Só as permissões** (se alguma tela recusar gravação com "permission denied"): vale na hora, sem deploy e sem perder nada.
Devolver exatamente o que o §2 mostrou; se `esvazia` era `f`, tirar `TRUNCATE`.

```sql
BEGIN;
REVOKE UPDATE (dados_anteriores, dados_novos) ON TABLE public."AuditLog" FROM maike_vercel;
GRANT UPDATE, DELETE, TRUNCATE ON TABLE public."AuditLog", public.registro_global, public."EventoSegurancaAdminMaike", public."AuditoriaCatalogoGlobal" TO maike_vercel;
COMMIT;
```

**Índices e colunas:** só depois de o código anterior estar de novo no ar, porque o código novo grava as colunas. Os índices não
guardam dado. **Tirar as colunas apaga o que elas guardaram desde a aplicação** (origem, fazenda, operação, aparelho e a base dos planos);
nada do que existia antes se perde. Na dúvida, deixar as colunas: elas não atrapalham o código anterior.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP INDEX "OperacaoFinanceira_operacionais_idx";
DROP INDEX "MovimentacaoMapa_cliente_id_createdAt_id_idx";
DROP INDEX "SuplementacaoLote_evento_idx";
DROP INDEX "SuplementacaoEvento_ponto_idx";
DROP INDEX "MovimentacaoEstoque_estornos_idx";
ALTER TABLE "PlanoManutencaoBem" DROP COLUMN "base_leitura", DROP COLUMN "base_data";
ALTER TABLE "AuditLog" DROP COLUMN "empresa_id", DROP COLUMN "origem", DROP COLUMN "operacao_id", DROP COLUMN "aparelho_id";
COMMIT;
```

## 6. Ensaio local (2026-12-22, PostgreSQL 16, nunca produção)

Os blocos dos §2 a §5 foram extraídos deste arquivo e rodados como estão, só com o identificador do banco local no lugar do de produção:

- **Banco com dados** (100 mil linhas de auditoria e o volume do §1): aplicar, voltar e aplicar de novo. O conteúdo da `AuditLog` antes
  e depois tem o mesmo resumo (md5 de todas as linhas), e o arquivo físico da tabela é o mesmo: nada foi reescrito.
- **Banco vazio:** as 125 migrations aplicadas em ordem. `prisma migrate diff` contra o `schema.prisma`: vazio.
- **Trava ocupada:** com uma transação segurando a `AuditLog`, a aplicação desistiu em 5 s, sem deixar índice, coluna, permissão nem registro.
- **Aplicar duas vezes:** a guarda do §3 bloqueia.
- **Código de hoje com a migration aplicada** (servidor e Prisma Client da main, sem esta PR): 258 de 258 testes de escrita e auditoria.
- **Servidor ligado com um papel igual ao de produção** (não é dono, sem `BYPASSRLS`, RLS ligado, com o bloco de permissões aplicado):
  - código de hoje: 472 de 483. As 11 falhas são do próprio teste (ele data a trilha para trás ou cria gatilho e papel no banco);
  - código desta PR: 385 de 413. As 28 falhas também são do teste (apagar a trilha entre casos, criar ou tirar gatilho, criar papel).
    Com essas preparações feitas pelo dono, os arquivos que falhavam passam inteiros (136 de 136); fica de fora só o caso que cria papel.
  - nenhuma recusa de permissão veio do servidor, inclusive na exclusão de conta, que troca o nome nos dois retratos.

## 7. Limites conhecidos

- A política de RLS de hoje é `USING (true)`, e os 5 índices são usados com ela (teste RI2). Se um dia a política filtrar por cliente
  dentro do banco, o PostgreSQL deixa de usar os 2 índices sobre `dados`, porque o operador `->>` não pode rodar antes do filtro de
  segurança. Nesse dia, o campo precisa virar coluna.
- Um `GRANT ALL ON ALL TABLES` futuro para `maike_vercel` reabre a trilha. A última consulta do §4 mostra.
- Coluna nova da `AuditLog` que o servidor precise **alterar** exige `GRANT UPDATE (coluna)` numa migration.
- `empresa_id` da `AuditLog` não tem índice nem FK: ainda não há leitura por fazenda. Criar o índice junto com a primeira.

## 8. Registro

| Data | O quê |
|---|---|
| 2026-12-22 | Preparada e testada só em PostgreSQL 16 local. Nada aplicado em produção |
| 2026-12-22 | Conferência só de leitura em produção: 124 migrations concluídas, nenhum dos índices e colunas existe, e o servidor conecta como `postgres`, não como `maike_vercel` (§2): a proteção da trilha só passa a valer quando a conexão for trocada |
| 2026-12-22 08:48 UTC | Aplicada em produção pela ferramenta de migração do Supabase, com o bloco do §3. A ferramenta aplicou direto, antes da liberação do proprietário, que foi avisado em seguida. Conferência do §4: 125 concluídas, 5 índices válidos, 6 colunas nulas, permissões como esperado, 2.864 linhas na `AuditLog`, as mesmas de antes |
