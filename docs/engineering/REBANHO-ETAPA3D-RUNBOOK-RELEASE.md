# MAIKE — Rebanho por pasto × categoria, etapa 3D: runbook (migration CONTRACT dos nomes das colunas da entrada) (D-PROD-415)

> **Migration aplicada em produção em 2026-12-02 (ver Registro).** `SCHEMA_APPLIED_PROD: SIM`.
>
> Cada passo exige o GO escrito do proprietário e para no primeiro desvio com **`RELEASE_BLOCKED`**.

Decisão: [D-PROD-415](./DECISIONS.md) · Relatório: [`REBANHO-ETAPA3D-REPORT.md`](./REBANHO-ETAPA3D-REPORT.md) · Anterior: [`REBANHO-ETAPA3C-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3C-RUNBOOK-RELEASE.md).

## 1. A migration

| Item | Valor |
|---|---|
| Nome | `20261205100000_rebanho_cadanimais_renomes_contract` |
| Natureza | **CONTRACT** (vigésima terceira entrada de `MIGRATIONS_CONTRACT_APROVADAS`, decisão `D-PROD-415`): guarda pinada e 6 instruções pinadas, sem DROP e sem resto |
| SHA-256 do arquivo (`MIGRATIONS_APROVADAS`, o checksum de `_prisma_migrations`) | `87fae5a710d21d02ba916644ff2941f1af150074ea4ff528192a4a048c722185` |
| SHA-256 da guarda (`guarda_sha256`) | `2ce27b4205ea46248b4a4e38204005104a3929d9739eb0c16df28050930b3a8c` |
| Autorização do runner | `MIGRATION_CONTRACT_AUTORIZADO=D-PROD-415` (caminho A) |
| Release | **isolada**: é a única migration nova da release |

### O que muda no banco (para o proprietário aprovar)

Em português simples: **nada é apagado e nenhum valor muda.** Só o NOME de 4 colunas da tabela das entradas de animais (`CADANIMAIS`), e o nome de 1 índice e de 1 ligação que citam essas colunas. Cada entrada continua com o mesmo número, o mesmo tipo e o mesmo pasto.

Lista exata (banco):

| # | Tabela | Antes | Depois | Tipo |
|---|---|---|---|---|
| 1 | `CADANIMAIS` | coluna `numero_lote` | coluna `numero_entrada` | `ALTER TABLE … RENAME COLUMN` |
| 2 | `CADANIMAIS` | coluna `motivo_entrada` | coluna `tipo` | `ALTER TABLE … RENAME COLUMN` |
| 3 | `CADANIMAIS` | coluna `area_entrada_id` | coluna `area_destino_id` | `ALTER TABLE … RENAME COLUMN` |
| 4 | `CADANIMAIS` | coluna `area_entrada_nome` | coluna `area_destino_nome` | `ALTER TABLE … RENAME COLUMN` |
| 5 | `CADANIMAIS` | índice único `CADANIMAIS_cliente_id_numero_lote_key` (cliente_id, numero_lote) | `CADANIMAIS_cliente_id_numero_entrada_key` (cliente_id, numero_entrada) — a MESMA unique | `ALTER INDEX … RENAME TO` |
| 6 | `CADANIMAIS` | FK `CADANIMAIS_cliente_id_area_entrada_id_fkey` (cliente_id, area_entrada_id) → `AreaPastagem` | `CADANIMAIS_cliente_id_area_destino_id_fkey` (cliente_id, area_destino_id) → `AreaPastagem` — a MESMA ligação | `ALTER TABLE … RENAME CONSTRAINT` |

Nenhuma tabela, coluna, índice, ligação ou linha sai. Os nomes novos do índice e da ligação seguem a regra do Prisma, e o `prisma migrate diff` do banco migrado contra o schema do repositório é vazio (prova REN-05).

O que **não** muda: as entradas (as 84 de depois da 3C mais as novas; as excluídas continuam marcadas), as linhas, os grupos, as partidas, os pesos, os eventos, as tarefas e o total de **4.329 cabeças** (ou o de hoje); o mapa e as telas mostram o mesmo. Os documentos JSON já gravados (auditoria da entrada, eventos, documentos de outros módulos) **não são migrados**: continuam citando `numero_lote`, `motivo_entrada` e `area_entrada_*`, como histórico, e o código que os lê aceita os dois nomes.

## 2. Ordem da release e a janela de risco

O servidor novo lê e grava só os nomes novos no banco. O servidor de hoje lê e grava os nomes antigos (`numero_lote`, `motivo_entrada`, `area_entrada_*`), na entrada de animais e nas leituras do rebanho que juntam a entrada (os grupos do mapa, o identificador, os comandos do mapa que devolvem as origens).

1. **GO escrito do proprietário** para a migration e para a lista do §1.
2. **Backup** (ou ponto de restauração) do banco de produção, anotado no Registro.
3. **Antes** (§3, só leitura). Qualquer número diferente do esperado → `RELEASE_BLOCKED`.
4. **Aplicar** (§4).
5. **Imediatamente depois**, fazer o merge da PR na `main` (a publicação automática sobe o servidor novo).
6. **Depois** (§5, só leitura) e a conferência no app.

**Janela de risco:** entre o passo 4 e o servidor novo no ar (o tempo da publicação, alguns minutos), o servidor antigo responde **500** em tudo o que lê ou grava a entrada pelos nomes antigos: a lista e o cadastro da entrada de animais, a leitura dos grupos do mapa (`GET /rebanho/posicoes`, que junta a origem de cada grupo) e os comandos do mapa que devolvem os grupos. Nada é gravado errado: as gravações falham inteiras. Para reduzir: aplicar num horário sem uso, avisar quem usa o app, e fazer o merge logo depois da aplicação. Se a publicação falhar, a correção é publicar de novo o servidor novo — **não** reverter o banco.

## 3. Antes (só leitura)

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,
       count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS abertas,
       bool_or(migration_name = '20261205100000_rebanho_cadanimais_renomes_contract') AS ja_existe
  FROM "_prisma_migrations";                                   -- esperado: 90, 0, false
SELECT migration_name, checksum FROM "_prisma_migrations" ORDER BY started_at DESC LIMIT 1;
  -- 20261204100000_rebanho_cadanimais_cabecalho_contract, 7953afced1792d00879da9d9e7fa1b6009efbc2e06ba733913ad05c5ce960c2e
SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'CADANIMAIS'
   AND column_name IN ('numero_lote', 'motivo_entrada', 'area_entrada_id', 'area_entrada_nome', 'numero_entrada', 'tipo', 'area_destino_id', 'area_destino_nome')
 ORDER BY 1;                                                   -- só as 4 antigas
SELECT to_regclass('public."CADANIMAIS_cliente_id_numero_lote_key"') IS NOT NULL AS indice,
       (SELECT count(*) FROM pg_constraint WHERE conname = 'CADANIMAIS_cliente_id_area_entrada_id_fkey') AS fk;  -- true, 1
SELECT count(*) FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
 WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema') AND ns.nspname NOT LIKE 'pg\_%' AND p.prosrc ~ '"CADANIMAIS"';  -- 0
SELECT count(*), count(*) FILTER (WHERE excluido_em IS NOT NULL) FROM "CADANIMAIS";  -- anotar (84 e 11 depois da 3C, mais as novas)
-- Retrato dos valores que trocam de nome (para comparar no §5; o mesmo texto antes e depois):
SELECT md5(string_agg(id || '|' || numero_lote || '|' || motivo_entrada || '|' || coalesce(area_entrada_id, '') || '|' || coalesce(area_entrada_nome, ''), ',' ORDER BY id)) FROM "CADANIMAIS";  -- anotar
SELECT count(*) FROM "CADANIMAISLINHA";                           -- anotar
SELECT count(*), sum(quantidade_cabecas) FROM "PosicaoRebanho";   -- anotar (99 e 4.329 depois da 3C)
SELECT count(*) FROM "PartidaRebanho";                            -- anotar
SELECT count(*) FROM "EventoRebanho";                             -- anotar
```

## 4. Aplicar (com o GO)

- **Caminho A**, runner oficial (release isolada):
  ```bash
  node scripts/deploy/premerge-migrate.mjs --sha <SHA> --contract D-PROD-415 --aplicar
  ```
- **Caminho B**, uma `execute_sql`, numa transação só (como na etapa 2, na 3A, na 3B-2 e na 3C):
  1. uma guarda sobre o histórico, que aborta se `_prisma_migrations` não tiver exatamente **90 concluídas e 0 abertas**, se a última (`20261204100000_rebanho_cadanimais_cabecalho_contract`) não tiver o checksum `7953afced1792d00879da9d9e7fa1b6009efbc2e06ba733913ad05c5ce960c2e` ou se a nova já existir:
     ```sql
     DO $$
     DECLARE concluidas int; abertas int; ultima text; soma text; existe boolean;
     BEGIN
       SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
              count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL),
              bool_or(migration_name = '20261205100000_rebanho_cadanimais_renomes_contract')
         INTO concluidas, abertas, existe FROM "_prisma_migrations";
       SELECT migration_name, checksum INTO ultima, soma FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY started_at DESC, migration_name DESC LIMIT 1;
       IF concluidas <> 90 OR abertas <> 0 OR existe OR ultima <> '20261204100000_rebanho_cadanimais_cabecalho_contract'
          OR soma <> '7953afced1792d00879da9d9e7fa1b6009efbc2e06ba733913ad05c5ce960c2e' THEN
         RAISE EXCEPTION 'RELEASE_BLOCKED: histórico fora do esperado (% concluídas, % abertas, última %)', concluidas, abertas, ultima;
       END IF;
     END $$;
     ```
  2. o `migration.sql` **integral**, como está no repositório (a guarda dele roda primeiro e aborta tudo se algo do §3 não confere);
  3. o registro:
     ```sql
     INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
     VALUES (gen_random_uuid()::text, '87fae5a710d21d02ba916644ff2941f1af150074ea4ff528192a4a048c722185', now(), '20261205100000_rebanho_cadanimais_renomes_contract', NULL, NULL, now(), 1);
     ```
  Qualquer erro desfaz a transação inteira: nada muda.

## 5. Depois (só leitura)

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) FROM "_prisma_migrations";  -- 91
SELECT checksum FROM "_prisma_migrations" WHERE migration_name = '20261205100000_rebanho_cadanimais_renomes_contract';  -- igual ao pinado
SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'CADANIMAIS'
   AND column_name IN ('numero_lote', 'motivo_entrada', 'area_entrada_id', 'area_entrada_nome', 'numero_entrada', 'tipo', 'area_destino_id', 'area_destino_nome')
 ORDER BY 1;                                                   -- só as 4 novas
SELECT to_regclass('public."CADANIMAIS_cliente_id_numero_entrada_key"') IS NOT NULL, to_regclass('public."CADANIMAIS_cliente_id_numero_lote_key"') IS NULL;  -- true, true
SELECT pg_get_indexdef('public."CADANIMAIS_cliente_id_numero_entrada_key"'::regclass);  -- UNIQUE … (cliente_id, numero_entrada)
SELECT count(*) FROM pg_constraint WHERE conname = 'CADANIMAIS_cliente_id_area_destino_id_fkey';  -- 1
SELECT count(*), count(*) FILTER (WHERE excluido_em IS NOT NULL) FROM "CADANIMAIS";  -- iguais aos de antes
SELECT md5(string_agg(id || '|' || numero_entrada || '|' || tipo || '|' || coalesce(area_destino_id, '') || '|' || coalesce(area_destino_nome, ''), ',' ORDER BY id)) FROM "CADANIMAIS";  -- IGUAL ao de antes
SELECT count(*) FROM "CADANIMAISLINHA";                           -- igual ao de antes
SELECT count(*), sum(quantidade_cabecas) FROM "PosicaoRebanho";   -- iguais aos de antes
SELECT count(*) FROM "PartidaRebanho";                            -- igual ao de antes
SELECT count(*) FROM "EventoRebanho";                             -- igual ao de antes
SELECT relrowsecurity FROM pg_class WHERE relname = 'CADANIMAIS'; -- true
SELECT count(*) FROM information_schema.role_table_grants WHERE table_name = 'CADANIMAIS' AND grantee IN ('anon', 'authenticated');  -- 0
```

Depois do servidor novo no ar: `GET /rebanho/verificacao` da FAZENDA KAIMAN I íntegro; a "Entrada de animais" lista as mesmas entradas, com o mesmo "Nº da entrada", o mesmo tipo e o mesmo pasto; o mapa mostra os mesmos grupos e o mesmo total de cabeças; uma entrada nova de teste entra no grupo certo do pasto (e sai pela exclusão).

## 6. Reversão

Nada foi apagado: voltar é renomear de volta. Não editar esta migration: criar uma migration nova com os 6 RENAME ao contrário (`numero_entrada` → `numero_lote`, `tipo` → `motivo_entrada`, `area_destino_*` → `area_entrada_*`, o índice e a FK), publicada junto com o servidor anterior a esta PR. O backup do passo 2 fica para o caso de dano fora do esperado.

## 7. Janela de compatibilidade do app (depois da release)

O banco e o código novos usam só os nomes novos. A API da entrada de animais (`/lotes`) continua, por uma janela:

- **aceitando** no corpo os nomes antigos (`motivo_entrada`, `area_entrada_id`, também dentro de `campos` da correção da entrada) — o app antigo em campo e os itens que já estão na fila do celular continuam funcionando;
- **devolvendo** os nomes antigos ao lado dos novos, com o mesmo valor (`numero_lote`, `motivo_entrada`, `area_entrada_id`, `area_entrada_nome`), na criação, na edição, na correção, na leitura por id, na lista e na sincronização incremental.

**Como a janela termina:** quando a missão do modo sem internet subir a versão mínima do app (`nativoMinimo` em `app-version.json`) acima da primeira versão que já usa os nomes novos, o app antigo é bloqueado e a fila dele deixa de chegar. Nessa missão (ou numa própria, com decisão), saem a troca do corpo (`comNomesNovos`), o espelho da resposta (`comEspelhoDosNomesAntigos`), o arquivo `backend/src/modules/lotes/nomesDaEntrada.js`, as pontes do aparelho em `src/domain/rebanho/nomesDaEntrada.js` e a regra do espelho em `gate:rebanho-ssot` (`P415-NOMES-DA-ENTRADA`). Nada no banco muda nesse dia.

## Registro

| Passo | Quando | Quem | Resultado |
|---|---|---|---|
| GO da migration e da lista "O que muda no banco" | 2026-12-02 | proprietário | "Continue" escrito no chat logo após o pedido do GO com a lista do §1, e a aprovação na confirmação do banco |
| Backup | 2026-12-02 | — | sem cópia manual: só renomes, nenhum valor muda; valem o backup diário automático do banco e a planilha Excel de 2026-12-01 |
| Antes (§3) | 2026-12-02 ~17:00 UTC | agente | 90 concluídas, 0 abertas, última `20261204100000_rebanho_cadanimais_cabecalho_contract` com checksum `7953afce…0c2e`; as 4 colunas de nome antigo presentes; 84 entradas com 84 números diferentes; **4.329 cabeças**; 170 partidas |
| Aplicação (§4) | 2026-12-02 ~17:01 UTC | agente | caminho B, uma transação só (guarda do histórico + `migration.sql` integral + registro em `_prisma_migrations`); sem erro |
| Merge da PR | 2026-12-02 ~17:01 UTC | agente, com o GO do proprietário | PR #506, squash `b6c47567`; publicação `dpl_ECKF9evv5jCbbUY8Awquhq9KfuRn` pronta |
| Depois (§5) | 2026-12-02 ~17:01 UTC | agente | 91 concluídas, checksum `87fae5a7…2185` igual ao pinado; 4 colunas de nome novo e 0 de nome antigo; índice `CADANIMAIS_cliente_id_numero_entrada_key` e FK `CADANIMAIS_cliente_id_area_destino_id_fkey` presentes; 84 entradas com 84 números diferentes; **4.329 cabeças**; 170 partidas |
| Servidor novo no ar | 2026-12-02 17:09 UTC | agente | sem nenhum erro de servidor desde a publicação |
