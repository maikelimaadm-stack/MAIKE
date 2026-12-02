# MAIKE — Rebanho por pasto × categoria, etapa 3C: runbook (migration CONTRACT do cabeçalho da entrada e do lote da tarefa) (D-PROD-413)

> **Migration aplicada em produção em 2026-12-02 (ver Registro).** `SCHEMA_APPLIED_PROD: SIM`.
>
> Cada passo exige o GO escrito do proprietário e para no primeiro desvio com **`RELEASE_BLOCKED`**.

Decisão: [D-PROD-413](./DECISIONS.md) · Relatório: [`REBANHO-ETAPA3C-REPORT.md`](./REBANHO-ETAPA3C-REPORT.md) · Anterior: [`REBANHO-ETAPA3B2-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3B2-RUNBOOK-RELEASE.md).

## 1. A migration

| Item | Valor |
|---|---|
| Nome | `20261204100000_rebanho_cadanimais_cabecalho_contract` |
| Natureza | **CONTRACT** (vigésima segunda entrada de `MIGRATIONS_CONTRACT_APROVADAS`, decisão `D-PROD-413`): guarda pinada e 19 instruções pinadas, sem DROP TABLE e sem resto |
| SHA-256 do arquivo (`MIGRATIONS_APROVADAS`, o checksum de `_prisma_migrations`) | `7953afced1792d00879da9d9e7fa1b6009efbc2e06ba733913ad05c5ce960c2e` |
| SHA-256 da guarda (`guarda_sha256`) | `60dc50d91af154d66a8186b4c92667159c8ab29e9188220a782733d6dd729a90` |
| Autorização do runner | `MIGRATION_CONTRACT_AUTORIZADO=D-PROD-413` (caminho A) |
| Release | **isolada**: é a única migration nova da release |

### O que sai do banco (para o proprietário aprovar)

Em português simples, o que a migration apaga e não volta sem o backup. Os itens 1 a 6 ficam na tabela das entradas de animais (`CADANIMAIS`); o item 7, na tabela das tarefas (`LancamentoTarefa`):

1. **As cabeças "atuais" de cada entrada** (`quantidade_cabecas`). Hoje esse número não é usado: as cabeças de verdade estão nos grupos do mapa (pasto × categoria), que não mudam. O que **entrou** em cada entrada continua nas linhas dela.
2. **A categoria, a categoria de manejo (código e nome), o sexo e o peso médio "atuais" de cada entrada** (`categoria`, `categoria_manejo_id`, `categoria_manejo_nome`, `sexo`, `peso_medio_kg`). A categoria, o sexo e o peso de quem entrou continuam nas linhas; os de hoje estão nos grupos.
3. **O pasto "atual" de cada entrada** (`area_atual_id`, `area_atual_nome`) e a ligação dele com o cadastro de áreas. O pasto onde os animais entraram continua (`area_entrada_*`); onde eles estão hoje, os grupos dizem.
4. **A situação da entrada** (`status`: Ativo, Inativo…). A entrada não tem mais situação: excluída é excluída (continua marcada), e os animais estão nos grupos.
5. **O nome digitado da entrada** (`nome`). O nome que aparece na tela já é o rótulo automático ("Compra · Faz. Boa Vista · 10/08/2026"). Os nomes antigos continuam guardados na auditoria e nos documentos que os copiaram (tarefas, movimentações, suplementação).
6. **Três índices** (por pasto atual, por situação e por nome) e a ligação do pasto atual com as áreas. Só serviam às colunas acima.
7. **A entrada citada pela tarefa** (`LancamentoTarefa.lote_id` e `lote_nome`), com a ligação dela com as entradas e o índice dela. Desde a etapa 5 a tarefa fica só no grupo do pasto (`posicao_id`) e o sistema não grava nem lê essas duas colunas; o nome que a tarefa mostra é o do grupo. A migration se recusa a rodar se alguma tarefa ainda tiver `lote_id` (em produção, 0 de 9).

Lista exata (banco):

| Tabela | Coluna | Índice | Ligação (FK) |
|---|---|---|---|
| `CADANIMAIS` | `nome`, `quantidade_cabecas`, `categoria`, `categoria_manejo_id`, `categoria_manejo_nome`, `sexo`, `peso_medio_kg`, `area_atual_id`, `area_atual_nome`, `status` | `CADANIMAIS_cliente_id_area_atual_id_idx`, `CADANIMAIS_cliente_id_status_idx`, `CADANIMAIS_cliente_id_nome_idx` | `CADANIMAIS_cliente_id_area_atual_id_fkey` |
| `LancamentoTarefa` | `lote_id`, `lote_nome` | `LancamentoTarefa_cliente_id_lote_id_idx` | `LancamentoTarefa_cliente_id_lote_id_fkey` |

Nenhuma tabela sai.

E **entra**, só se existir (em produção não existe): a **ativação do rebanho** para a fazenda vazia que ainda não a tem, como a criação de uma fazenda nova já faz.

O que **não** muda: as 9 tarefas (continuam no grupo do pasto), as 84 entradas (as 11 excluídas continuam marcadas), as linhas, os eventos, as partidas, os pesos, os 99 grupos e o total de **4.329 cabeças**; o mapa e as telas mostram o mesmo.

## 2. Ordem da release e a janela de risco

O servidor novo não lê nem grava as colunas que saem. O servidor de hoje lê e grava as da entrada (`nome` e `quantidade_cabecas` são obrigatórias na criação) e, pelo cliente do banco, ainda pede as duas colunas da tarefa em toda leitura dela:

1. **GO escrito do proprietário** para a migration e para esta lista "O que sai do banco".
2. **Backup** (ou ponto de restauração) do banco de produção, anotado no Registro.
3. **Antes** (§3, só leitura). Qualquer número diferente do esperado → `RELEASE_BLOCKED`.
4. **Aplicar** (§4).
5. **Imediatamente depois**, fazer o merge da PR na `main` (a publicação automática sobe o servidor novo).
6. **Depois** (§5, só leitura) e a conferência no app.

**Janela de risco:** entre o passo 4 e o servidor novo no ar (o tempo da publicação, alguns minutos), o servidor antigo responde **500** na leitura e na gravação da entrada de animais, das tarefas e na lista de áreas com a ocupação do pasto (ele pede as colunas que saíram). Os grupos do mapa e os manejos que não releem a entrada seguem. Nada é gravado errado: as gravações falham inteiras. Para reduzir: aplicar num horário sem uso, avisar quem usa o app, e fazer o merge logo depois da aplicação. Se a publicação falhar, a correção é publicar de novo o servidor novo — **não** reverter o banco.

## 3. Antes (só leitura)

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,
       count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS abertas,
       bool_or(migration_name = '20261204100000_rebanho_cadanimais_cabecalho_contract') AS ja_existe
  FROM "_prisma_migrations";                                   -- esperado: 89, 0, false
SELECT migration_name, checksum FROM "_prisma_migrations" ORDER BY started_at DESC LIMIT 1;
  -- 20261203100000_rebanho_cadanimais_contract, 8d7b442ed35e8bcd8a66ed249aff0aa5079c8380c3492bb087495f0faecbd485
SELECT count(*) FROM "Empresa" e WHERE NOT EXISTS
  (SELECT 1 FROM "RebanhoLedgerAtivacao" a WHERE a.cliente_id = e.cliente_id AND a.empresa_id = e.id);  -- 0
SELECT modelo, count(*) FROM "RebanhoLedgerAtivacao" GROUP BY 1;  -- só pasto_categoria (1)
SELECT count(*) FROM "CADANIMAIS";                                -- 84
SELECT count(*) FROM "CADANIMAIS" WHERE excluido_em IS NOT NULL;  -- 11
SELECT count(*) FROM "CADANIMAIS" l WHERE l.quantidade_cabecas > 0
   AND NOT EXISTS (SELECT 1 FROM "CADANIMAISLINHA" x WHERE x.cliente_id = l.cliente_id AND x.entrada_id = l.id);  -- 0
SELECT count(*) FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
 WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema') AND ns.nspname NOT LIKE 'pg\_%' AND p.prosrc ~ '"CADANIMAIS"';  -- 0
SELECT count(*) FROM "CADANIMAISLINHA";                           -- anotar (84 depois da 3B-2, mais as entradas novas)
SELECT count(*), count(*) FILTER (WHERE lote_id IS NOT NULL), count(*) FILTER (WHERE lote_nome IS NOT NULL),
       count(*) FILTER (WHERE posicao_id IS NOT NULL) FROM "LancamentoTarefa";  -- 9, 0, anotar, anotar
SELECT count(*), sum(quantidade_cabecas) FROM "PosicaoRebanho";   -- 99 e 4.329
SELECT count(*) FROM "PartidaRebanho";                            -- anotar
SELECT count(*) FROM "PesoRebanho" WHERE ativa;                   -- anotar
SELECT count(*) FROM "EventoRebanho";                             -- anotar
-- Retrato do que sai (para o Registro; o backup do passo 2 é o que permite voltar):
SELECT count(*) FILTER (WHERE status <> 'Ativo') AS inativas, sum(quantidade_cabecas) AS cabecas_no_cabecalho FROM "CADANIMAIS";  -- anotar
SELECT id, lote_nome FROM "LancamentoTarefa" WHERE lote_nome IS NOT NULL;  -- anotar (nome antigo que sai com a coluna)
```

## 4. Aplicar (com o GO)

- **Caminho A**, runner oficial (release isolada):
  ```bash
  node scripts/deploy/premerge-migrate.mjs --sha <SHA> --contract D-PROD-413 --aplicar
  ```
- **Caminho B**, uma `execute_sql`, numa transação só (como na etapa 2, na 3A e na 3B-2):
  1. uma guarda sobre o histórico, que aborta se `_prisma_migrations` não tiver exatamente **89 concluídas e 0 abertas**, se a última (`20261203100000_rebanho_cadanimais_contract`) não tiver o checksum `8d7b442ed35e8bcd8a66ed249aff0aa5079c8380c3492bb087495f0faecbd485` ou se a nova já existir:
     ```sql
     DO $$
     DECLARE concluidas int; abertas int; ultima text; soma text; existe boolean;
     BEGIN
       SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
              count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL),
              bool_or(migration_name = '20261204100000_rebanho_cadanimais_cabecalho_contract')
         INTO concluidas, abertas, existe FROM "_prisma_migrations";
       SELECT migration_name, checksum INTO ultima, soma FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY started_at DESC, migration_name DESC LIMIT 1;
       IF concluidas <> 89 OR abertas <> 0 OR existe OR ultima <> '20261203100000_rebanho_cadanimais_contract'
          OR soma <> '8d7b442ed35e8bcd8a66ed249aff0aa5079c8380c3492bb087495f0faecbd485' THEN
         RAISE EXCEPTION 'RELEASE_BLOCKED: histórico fora do esperado (% concluídas, % abertas, última %)', concluidas, abertas, ultima;
       END IF;
     END $$;
     ```
  2. o `migration.sql` **integral**, como está no repositório (a guarda dele roda primeiro e aborta tudo se algo do §3 não confere);
  3. o registro:
     ```sql
     INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
     VALUES (gen_random_uuid()::text, '7953afced1792d00879da9d9e7fa1b6009efbc2e06ba733913ad05c5ce960c2e', now(), '20261204100000_rebanho_cadanimais_cabecalho_contract', NULL, NULL, now(), 1);
     ```
  Qualquer erro desfaz a transação inteira: nada muda.

## 5. Depois (só leitura)

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) FROM "_prisma_migrations";  -- 90
SELECT checksum FROM "_prisma_migrations" WHERE migration_name = '20261204100000_rebanho_cadanimais_cabecalho_contract';  -- igual ao pinado
SELECT column_name FROM information_schema.columns WHERE table_name = 'CADANIMAIS'
   AND column_name IN ('nome', 'quantidade_cabecas', 'categoria', 'categoria_manejo_id', 'categoria_manejo_nome', 'sexo', 'peso_medio_kg', 'area_atual_id', 'area_atual_nome', 'status');  -- nenhuma linha
SELECT to_regclass('public."CADANIMAIS_cliente_id_area_atual_id_idx"'), to_regclass('public."CADANIMAIS_cliente_id_status_idx"'), to_regclass('public."CADANIMAIS_cliente_id_nome_idx"');  -- NULL, NULL, NULL
SELECT count(*) FROM pg_constraint WHERE conname = 'CADANIMAIS_cliente_id_area_atual_id_fkey';  -- 0
SELECT column_name FROM information_schema.columns WHERE table_name = 'LancamentoTarefa' AND column_name IN ('lote_id', 'lote_nome');  -- nenhuma linha
SELECT to_regclass('public."LancamentoTarefa_cliente_id_lote_id_idx"'), (SELECT count(*) FROM pg_constraint WHERE conname = 'LancamentoTarefa_cliente_id_lote_id_fkey');  -- NULL, 0
SELECT count(*), count(*) FILTER (WHERE posicao_id IS NOT NULL) FROM "LancamentoTarefa";  -- iguais aos de antes
SELECT count(*) FROM "Empresa" e WHERE NOT EXISTS
  (SELECT 1 FROM "RebanhoLedgerAtivacao" a WHERE a.cliente_id = e.cliente_id AND a.empresa_id = e.id);  -- 0
SELECT count(*) FROM "RebanhoLedgerAtivacao";                     -- igual ao de antes (1)
SELECT count(*) FROM "CADANIMAIS";                                -- 84
SELECT count(*) FROM "CADANIMAIS" WHERE excluido_em IS NOT NULL;  -- 11
SELECT count(*) FROM "CADANIMAISLINHA";                           -- igual ao de antes
SELECT count(*), sum(quantidade_cabecas) FROM "PosicaoRebanho";   -- 99 e 4.329
SELECT count(*) FROM "PartidaRebanho";                            -- igual ao de antes
SELECT count(*) FROM "PesoRebanho" WHERE ativa;                   -- igual ao de antes
SELECT count(*) FROM "EventoRebanho";                             -- igual ao de antes
SELECT relrowsecurity FROM pg_class WHERE relname = 'CADANIMAIS'; -- true
SELECT count(*) FROM information_schema.role_table_grants WHERE table_name = 'CADANIMAIS' AND grantee IN ('anon', 'authenticated');  -- 0
```

Depois do servidor novo no ar: `GET /rebanho/verificacao` da FAZENDA KAIMAN I íntegro; a "Entrada de animais" lista as mesmas entradas (com o rótulo, sem a coluna "Status"); o mapa mostra os mesmos grupos e **4.329** cabeças no total; uma entrada nova de teste entra no grupo certo do pasto (e sai pela exclusão).

## 6. Reversão

Não há reversão automática. Os valores das 10 colunas da entrada e das 2 da tarefa só voltam do **backup do passo 2**. O que entrou continua nas linhas; o saldo, nos grupos; o nome antigo, na auditoria (`AuditLog` da entidade `Lote`). Voltar as colunas exigiria uma migration nova (nunca editar esta) e o servidor antigo.

## Registro

| Passo | Quando | Quem | Resultado |
|---|---|---|---|
| GO da migration e da lista "O que sai do banco" | 2026-12-02 | proprietário | "Go pode continuar" escrito no chat, sobre a lista do §1; e "Aprovo" / "aprovo e autorizo você mexer no banco" na confirmação do banco |
| Backup | 2026-12-02 | — | sem cópia manual: valem o backup diário automático do banco e a planilha Excel "Rebanho FAZENDA KAIMAN I 2026-12-01" entregue ao proprietário; as 9 tarefas tinham `lote_id` e `lote_nome` vazios (nada a anotar) |
| Antes (§3) | 2026-12-02 09:2x UTC | agente | 89 concluídas, 0 abertas, última `20261203100000_rebanho_cadanimais_contract` com checksum `8d7b442e…d485`; 1 fazenda, 1 ativação; 84 entradas e 84 linhas (5.362 cabeças nas linhas e no cabeçalho); 99 grupos com **4.329 cabeças** (4.329 nas partidas ativas); 170 partidas, 95 pesos ativos, 121 eventos; 9 tarefas, 0 com lote; 0 rotinas citando `"CADANIMAIS"` |
| Primeira tentativa | 2026-12-02 | agente | cancelada antes de rodar: a confirmação do banco ficou sem resposta; conferido depois que nada mudou (89 concluídas, colunas presentes) |
| Aplicação (§4) | 2026-12-02 ~09:27 UTC | agente | caminho B, uma transação só (guarda do histórico + `migration.sql` integral + registro em `_prisma_migrations`); sem erro |
| Merge da PR | 2026-12-02 09:28 UTC | agente, com o GO do proprietário | PR #503, squash `c29f4d0e`; publicação `dpl_DjM65Ubpb8aWEkYEZpV23PGSXTMT` pronta |
| Depois (§5) | 2026-12-02 09:28 UTC | agente | 90 concluídas, checksum `7953afce…0c2e` igual ao pinado; 0 das 10 colunas do cabeçalho e 0 das 2 da tarefa; 84 entradas e 84 linhas (5.362); 99 grupos com **4.329 cabeças** (4.329 nas partidas ativas); 170 partidas, 95 pesos ativos, 121 eventos; 9 tarefas; 1 ativação |
| Servidor novo no ar | 2026-12-02 09:30 UTC | agente | sem erro de servidor; só os avisos de inicialização de sempre |
