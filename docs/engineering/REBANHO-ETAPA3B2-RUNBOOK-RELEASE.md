# MAIKE — Rebanho por pasto × categoria, etapa 3B-2: runbook (migration CONTRACT `CADANIMAIS`) (D-PROD-411)

> **Migration aplicada em produção em 2026-12-01 (ver Registro).** `SCHEMA_APPLIED_PROD: SIM`.
>
> Cada passo exige o GO escrito do proprietário e para no primeiro desvio com **`RELEASE_BLOCKED`**.

Decisão: [D-PROD-411](./DECISIONS.md) · Relatório: [`REBANHO-ETAPA3B2-REPORT.md`](./REBANHO-ETAPA3B2-REPORT.md) · Anteriores: [`REBANHO-ETAPA3A-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3A-RUNBOOK-RELEASE.md), [`REBANHO-ETAPA3B1-REPORT.md`](./REBANHO-ETAPA3B1-REPORT.md).

## 1. A migration

| Item | Valor |
|---|---|
| Nome | `20261203100000_rebanho_cadanimais_contract` |
| Natureza | **CONTRACT** (vigésima primeira entrada de `MIGRATIONS_CONTRACT_APROVADAS`, decisão `D-PROD-411`): guarda pinada, 3 `DROP TABLE` e 37 instruções pinadas, sem resto |
| SHA-256 do arquivo (`MIGRATIONS_APROVADAS`, o checksum de `_prisma_migrations`) | `8d7b442ed35e8bcd8a66ed249aff0aa5079c8380c3492bb087495f0faecbd485` |
| SHA-256 da guarda (`guarda_sha256`) | `1621bedcbf25e429ceb03715cbb08362067f6f9a2d71533d0c2ca53f4f1272bc` |
| Autorização do runner | `MIGRATION_CONTRACT_AUTORIZADO=D-PROD-411` (caminho A) |
| Release | **isolada**: é a única migration nova da release |

### O que sai do banco (para o proprietário aprovar)

Em português simples, o que a migration apaga ou muda e não volta sem o backup:

1. **O registro da troca de modelo da etapa 3A** — as 3 tabelas que guardavam o caminho de volta para o modelo antigo (`RebanhoMigracaoModelo`, `RebanhoPosicaoMigrada`, `RebanhoMigracaoItem`). A volta já saiu do sistema na 3B-1; sem ela, ninguém usa essas tabelas.
2. **As 112 posições antigas** (os "lotes" do modelo antigo dentro de cada pasto). Estão todas **vazias** desde a ativação da FAZENDA KAIMAN I; os animais estão nos grupos pasto × categoria. Saem junto os **pesos antigos já desativados** dessas posições (111 na ativação) — o peso que vale hoje está nos grupos e não muda.
3. **Três informações das posições** que só o modelo antigo usava: de qual entrada era a posição, a lista de entradas de origem e o número do lote antigo. Hoje a origem de cada animal está em cada lançamento (partida), não na posição.
4. **Sete informações do cabeçalho da entrada**: cabeças de entrada, categoria de entrada, categoria de manejo de entrada (código e nome), peso de entrada, idade média e raça. **Nada se perde**: antes de apagar, cada entrada ganha uma **linha** com esses mesmos valores (a mesma tela "Entrada de animais" já mostra as linhas).
5. **O nome da tabela das entradas** muda de `Lote` para **`CADANIMAIS`** (como `CADCATEGORIA`). Os ids e os dados ficam os mesmos.

O que **não** muda: as 84 entradas, os 120 eventos, as partidas, os grupos e o total de **4.329 cabeças**; o mapa e as telas mostram o mesmo.

## 2. Ordem da release e a janela de risco

O servidor novo lê `CADANIMAIS`; o servidor de hoje lê `Lote`. Não existe um instante em que os dois funcionam:

1. **GO escrito do proprietário** para a migration e para esta lista "O que sai do banco".
2. **Backup** (ou ponto de restauração) do banco de produção, anotado no Registro.
3. **Antes** (§3, só leitura). Qualquer número diferente do esperado → `RELEASE_BLOCKED`.
4. **Aplicar** (§4).
5. **Imediatamente depois**, fazer o merge da PR na `main` (a publicação automática sobe o servidor novo).
6. **Depois** (§5, só leitura) e a conferência no app.

**Janela de risco:** entre o passo 4 e o servidor novo no ar (o tempo da publicação, alguns minutos), o servidor antigo responde **500** em toda leitura e gravação de entrada de animais e do rebanho (ele procura `Lote`). Nada é gravado errado: as gravações falham inteiras. Para reduzir: aplicar num horário sem uso, avisar quem usa o app, e fazer o merge logo depois da aplicação. Se a publicação falhar, a correção é publicar de novo o servidor novo — **não** reverter o banco.

## 3. Antes (só leitura)

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,
       count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS abertas,
       bool_or(migration_name = '20261203100000_rebanho_cadanimais_contract') AS ja_existe
  FROM "_prisma_migrations";                                   -- esperado: 88, 0, false
SELECT checksum FROM "_prisma_migrations"
 WHERE migration_name = '20261202100000_rebanho_modelo_pasto_categoria';  -- 2b5e34d8…65b0
SELECT modelo, count(*) FROM "RebanhoLedgerAtivacao" GROUP BY 1; -- só pasto_categoria (1)
SELECT count(*) FROM "Lote";                                   -- 84
SELECT count(*) FROM "Lote" WHERE excluido_em IS NOT NULL;      -- 11
SELECT count(*) FROM "Lote" WHERE quantidade_entrada <= 0;      -- 0 (entrada sem cabeças não ganha linha)
SELECT count(*) FROM "Lote" WHERE coalesce(categoria_entrada, categoria) IS NULL; -- quantas linhas ficam com a categoria vazia (esperado 0)
SELECT count(*) FROM "CADANIMAISLINHA";                        -- 0
SELECT count(*) FROM "PosicaoRebanho";                         -- 211
SELECT count(*) FROM "PosicaoRebanho" WHERE left(chave_identidade, 6) <> '["pc",';  -- 112 (as antigas)
SELECT count(*) FROM "PosicaoRebanho" WHERE left(chave_identidade, 6) <> '["pc",'
   AND (quantidade_cabecas <> 0 OR EXISTS (SELECT 1 FROM "PartidaRebanho" x WHERE x.posicao_id = "PosicaoRebanho".id AND x.ativa)
        OR EXISTS (SELECT 1 FROM "PesoRebanho" w WHERE w.posicao_id = "PosicaoRebanho".id AND w.ativa)
        OR EXISTS (SELECT 1 FROM "LancamentoTarefa" t WHERE t.posicao_id = "PosicaoRebanho".id));  -- 0
SELECT count(*) FROM "PesoRebanho" w JOIN "PosicaoRebanho" p ON p.id = w.posicao_id
 WHERE left(p.chave_identidade, 6) <> '["pc",';                -- os pesos que saem (todos inativos)
SELECT count(*) FROM "PartidaRebanho" WHERE origem_id IS NULL; -- 0
SELECT count(*) FROM "PartidaRebanho" x WHERE NOT EXISTS
  (SELECT 1 FROM "Lote" l WHERE l.cliente_id = x.cliente_id AND l.empresa_id = x.empresa_id AND l.id = x.origem_id);  -- 0
SELECT count(*), sum(quantidade_cabecas) FROM "PosicaoRebanho";  -- 211 e 4.329
SELECT count(*) FROM "PartidaRebanho";                         -- anotar
SELECT count(*) FROM "PesoRebanho" WHERE ativa;                -- anotar
SELECT count(*) FROM "EventoRebanho";                          -- 120
SELECT (SELECT count(*) FROM "RebanhoMigracaoModelo"), (SELECT count(*) FROM "RebanhoPosicaoMigrada"), (SELECT count(*) FROM "RebanhoMigracaoItem");  -- anotar
```

## 4. Aplicar (com o GO)

- **Caminho A**, runner oficial (release isolada):
  ```bash
  node scripts/deploy/premerge-migrate.mjs --sha <SHA> --contract D-PROD-411 --aplicar
  ```
- **Caminho B**, uma `execute_sql`, numa transação só (como na etapa 2 e na 3A):
  1. uma guarda sobre o histórico, que aborta se `_prisma_migrations` não tiver exatamente 88 concluídas e 0 abertas, se a anterior (`20261202100000_rebanho_modelo_pasto_categoria`) não tiver o checksum do repositório ou se a nova já existir;
  2. o `migration.sql` **integral**, como está no repositório (a guarda dele roda primeiro e aborta tudo se algo do §3 não confere);
  3. o registro:
     ```sql
     INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
     VALUES (gen_random_uuid()::text, '8d7b442ed35e8bcd8a66ed249aff0aa5079c8380c3492bb087495f0faecbd485', now(), '20261203100000_rebanho_cadanimais_contract', NULL, NULL, now(), 1);
     ```
  Qualquer erro desfaz a transação inteira: nada muda.

## 5. Depois (só leitura)

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) FROM "_prisma_migrations";  -- 89
SELECT checksum FROM "_prisma_migrations" WHERE migration_name = '20261203100000_rebanho_cadanimais_contract';  -- igual ao pinado
SELECT to_regclass('public."Lote"'), to_regclass('public."CADANIMAIS"');               -- NULL e CADANIMAIS
SELECT to_regclass('public."RebanhoMigracaoModelo"'), to_regclass('public."RebanhoPosicaoMigrada"'), to_regclass('public."RebanhoMigracaoItem"');  -- NULL, NULL, NULL
SELECT count(*) FROM "CADANIMAIS";                                                  -- 84
SELECT count(*) FROM "CADANIMAISLINHA";                                             -- 84 (uma por entrada)
SELECT count(*) FROM "CADANIMAIS" l WHERE NOT EXISTS (SELECT 1 FROM "CADANIMAISLINHA" x WHERE x.entrada_id = l.id);  -- 0
SELECT count(*) FROM "PosicaoRebanho";                                              -- 99 (211 − 112)
SELECT count(*) FROM "PosicaoRebanho" WHERE left(chave_identidade, 6) <> '["pc",';  -- 0
SELECT sum(quantidade_cabecas) FROM "PosicaoRebanho";                               -- 4.329
SELECT count(*) FROM "PartidaRebanho";                                              -- igual ao de antes
SELECT count(*) FROM "PesoRebanho" WHERE ativa;                                     -- igual ao de antes
SELECT count(*) FROM "PesoRebanho" WHERE NOT ativa;                                 -- 0 (os inativos eram das posições antigas)
SELECT count(*) FROM "EventoRebanho";                                               -- 120
SELECT is_nullable FROM information_schema.columns WHERE table_name = 'PartidaRebanho' AND column_name = 'origem_id';  -- NO
SELECT is_nullable, column_default FROM information_schema.columns WHERE table_name = 'RebanhoLedgerAtivacao' AND column_name = 'modelo';  -- NO, 'pasto_categoria'
SELECT conname FROM pg_constraint WHERE conname IN ('PartidaRebanho_cliente_id_empresa_id_origem_id_fkey', 'RebanhoLedgerAtivacao_modelo_valido');  -- as 2
SELECT relrowsecurity FROM pg_class WHERE relname = 'CADANIMAIS';                   -- true
SELECT count(*) FROM information_schema.role_table_grants WHERE table_name = 'CADANIMAIS' AND grantee IN ('anon', 'authenticated');  -- 0
```

Depois do servidor novo no ar: `GET /rebanho/verificacao` da FAZENDA KAIMAN I íntegro; a "Entrada de animais" lista as mesmas entradas de antes, cada uma com a linha dela; o mapa mostra os mesmos 72 grupos com cabeças e 4.329 no total.

## 6. Reversão

Não há reversão automática. Os dados apagados (rastreio da 3A, posições antigas, pesos inativos delas, as 3 colunas da posição e as 7 da entrada) só voltam do **backup do passo 2**. Os valores das 7 colunas da entrada continuam nas linhas. Voltar o nome da tabela exigiria uma migration nova (nunca editar esta).

## Registro

| Passo | Quando | Quem | Resultado |
|---|---|---|---|
| GO da migration e da lista "O que sai do banco" | 2026-12-01 19:47 UTC | proprietário | "GO 3B-2" escrito no chat, sobre a lista do §1 |
| Backup | 2026-12-01 | — | sem cópia manual do banco: valem o backup diário automático do banco e a planilha Excel "Rebanho FAZENDA KAIMAN I 2026-12-01" (pasto × categoria, origens, entradas) entregue ao proprietário antes do GO |
| Ensaio | 2026-12-01 19:54 UTC | agente | o mesmo script, num banco local no mesmo ponto (88 migrations): aplicou, e uma segunda execução foi recusada pela guarda sem mudar nada |
| Antes (§3) | 2026-12-01 19:55 UTC | agente | 88 concluídas, 0 abertas, checksum anterior `2b5e34d8…65b0`, modelo só `pasto_categoria`; 84 entradas (11 excluídas), 0 com cabeças ≤ 0, 0 sem categoria, 0 linhas; 211 posições (112 antigas, 0 ocupadas), 122 pesos das antigas; 0 partidas sem origem e 0 com origem inválida; **4.329 cabeças**; 170 partidas (159 ativas), 95 pesos ativos, 121 eventos; rastreio 1 / 112 / 373 |
| Aplicação (§4) | 2026-12-01 19:56 UTC | agente | caminho B, uma transação só (guarda do histórico + `migration.sql` integral + registro em `_prisma_migrations`); sem erro |
| Merge da PR | 2026-12-01 19:56 UTC | agente, com o GO do proprietário | PR #500, squash `e73e3953`; publicação `dpl_7aMvP1ZCaJz487THEqdZN9EgjeRR` pronta |
| Depois (§5) | 2026-12-01 19:56 UTC | agente | 89 concluídas, checksum `8d7b442e…d485` igual ao pinado; `Lote` não existe, `CADANIMAIS` sim; as 3 tabelas de rastreio saíram; 84 entradas e 84 linhas; 99 posições, 0 antigas; **4.329 cabeças** nas posições e 4.329 nas partidas ativas; 170 partidas (159 ativas), 95 pesos ativos, 0 inativos (os 122 saíram); 121 eventos; `origem_id` NOT NULL com a FK; `modelo` NOT NULL com o CHECK; RLS ligada e 0 permissões públicas em `CADANIMAIS` |
| Servidor novo no ar | 2026-12-01 até 23:10 UTC | agente | nenhum erro 5xx desde a publicação; leituras do rebanho (`/rebanho/posicoes`, manejos) respondendo 200 |
