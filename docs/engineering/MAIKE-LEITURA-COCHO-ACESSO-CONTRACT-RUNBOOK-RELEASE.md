# MAIKE — Cocho de suplementação, fatia 5b: runbook (migration CONTRACT da coluna "acesso" da leitura de cocho) (D-PROD-442)

> **Migration NÃO aplicada em produção.** `SCHEMA_APPLIED_PROD: NÃO`.
>
> Cada passo exige o GO escrito do proprietário e para no primeiro desvio com **`RELEASE_BLOCKED`**.

Decisão: [D-PROD-442](./DECISIONS.md) · Relatório: [`MAIKE-LEITURA-COCHO-ACESSO-CONTRACT-D442-REPORT.md`](./MAIKE-LEITURA-COCHO-ACESSO-CONTRACT-D442-REPORT.md) · Fatia anterior: [`MAIKE-COCHO-FATIA5-D441-REPORT.md`](./MAIKE-COCHO-FATIA5-D441-REPORT.md).

## 0. Pré-requisitos

- A PR da fatia 5 (D-PROD-441, PR #534) já está na `main` e o servidor dela está no ar. Desde ela, o app não manda `acesso`, e o servidor grava 'BOM' quando o campo não vem.
- As migrations anteriores estão aplicadas em produção, inclusive as da fatia 1 (`20261206100000_leitura_cocho_sobra`, D-PROD-437) e da fatia 2 (`20261207100000_posicao_rebanho_fator_consumo`, D-PROD-438). São **94 concluídas e 0 abertas** (leitura de 04/12/2026, 14h50 UTC): a 94ª é `20261208100000_tipo_atividade_cadastro` (EXPAND da PR #535, Atividades, aplicada antes do merge dela), checksum `262a31e7b1f1ba0ecd65a0af63e0c3aa3b63304cd67634e0eaed58aa8b54d43d`. Por isso esta migration usa o carimbo `20261209100000`: fica depois dela na ordem. Como a branch não tem o arquivo dessa migration, a ferramenta `premerge-migrate` recusaria o alvo ("migration no banco sem arquivo nesta release"); por isso a aplicação é pelo caminho B (§5).
- Esta PR está atualizada com a `main`, e o `npm run verify:all` passa nela.

## 1. A migration

| Item | Valor |
|---|---|
| Nome | `20261209100000_leitura_cocho_acesso_contract` |
| Natureza | **CONTRACT**: vigésima quarta entrada de `MIGRATIONS_CONTRACT_APROVADAS`, decisão `D-PROD-442`. Guarda pinada e 2 instruções pinadas, sem DROP TABLE e sem resto |
| SHA-256 do arquivo (`MIGRATIONS_APROVADAS`, o checksum de `_prisma_migrations`) | `1c07e99df30c30ff96526145db1fd43ec58f20704f130209accc8ac9a122d340` |
| SHA-256 da guarda (`guarda_sha256`) | `bd057cd4662224aa459be59167ecc240aa2be871c2dcba8ee947cfd06722043a` |
| Autorização do runner | `MIGRATION_CONTRACT_AUTORIZADO=D-PROD-442` (caminho A) |
| Release | **isolada**: é a única migration nova da release |

As 2 instruções, depois da guarda:

```sql
ALTER TABLE "LEITURACOCHO" DROP CONSTRAINT "LEITURACOCHO_acesso_check";
ALTER TABLE "LEITURACOCHO" DROP COLUMN "acesso";
```

### O que sai do banco (para o proprietário aprovar)

Em português simples, o que a migration apaga e não volta sem o backup:

1. **O "acesso" de cada leitura de cocho** (`LEITURACOCHO.acesso`, BOM ou RUIM). Desde a fatia 5 o app não pergunta mais isso. Com a coluna sai também a regra que só aceitava BOM ou RUIM (`LEITURACOCHO_acesso_check`).

Lista exata (banco):

| Tabela | Coluna | Regra (CHECK) | Índice | Ligação (FK) |
|---|---|---|---|---|
| `LEITURACOCHO` | `acesso` | `LEITURACOCHO_acesso_check` | nenhum | nenhuma |

Nenhuma tabela sai e nada entra.

O que **não** muda:

- as leituras continuam, com a data, o escore, a estrutura, a sobra, o desvio, o motivo, o "o cocho precisa de", a observação e quem registrou;
- o farol do mapa continua igual;
- os cochos, os eventos de suplementação e o estoque não são tocados.

Em 04/12/2026 a tabela tinha **0 leituras**: hoje nada se perde. A migration funciona do mesmo jeito com leituras gravadas. Se houver alguma no dia, o §3 anota o acesso de cada uma antes.

## 2. Ordem da release e a janela de risco

O servidor novo (esta PR) não lê nem grava a coluna. O servidor de hoje (fatia 5) grava `acesso`, que é obrigatório, na criação da leitura (padrão 'BOM') e o pede em toda leitura da lista. A ordem:

1. **GO escrito do proprietário** para a migration e para a lista "O que sai do banco".
2. **Backup** (ou ponto de restauração) do banco de produção, anotado no Registro.
3. **Antes** (§3, só leitura). Qualquer número diferente do esperado → `RELEASE_BLOCKED`.
4. **Ensaio com ROLLBACK** (§4). Precisa terminar no `ROLLBACK`, sem erro antes dele.
5. **Aplicar** (§5).
6. **Imediatamente depois**, fazer o merge da PR na `main`. A publicação automática sobe o servidor novo.
7. **Depois** (§6, só leitura) e a conferência no app.

**Janela de risco:** do passo 5 até o servidor novo no ar (o tempo da publicação, alguns minutos):

- o servidor antigo pede a coluna que saiu. A **leitura de cocho responde 500** na lista (`GET /leituras-cocho` e `/leituras-cocho/mudancas`), na criação e na exclusão;
- o mapa abre, mas sem leituras novas: o farol usa a cópia do aparelho;
- o lançamento do cocho (abastecer), os eventos e o rebanho não leem a coluna e seguem;
- nada é gravado errado: a gravação falha inteira. A leitura feita no celular nessa janela fica na fila do aparelho e sobe depois, com o código único.

Para reduzir: aplicar num horário sem uso, avisar quem usa o app e fazer o merge logo depois da aplicação. Se a publicação falhar, a correção é publicar de novo o servidor novo. **Não** reverter o banco.

O servidor novo é compatível com o app antigo e com a fila do aparelho:

- o POST aceita `acesso` e o ignora;
- valor fora de BOM/RUIM continua recusado com 400;
- o reenvio de uma leitura que já chegou com `acesso` casa com o recibo.

## 3. Antes (só leitura)

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS concluidas,
       count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS abertas,
       bool_or(migration_name = '20261209100000_leitura_cocho_acesso_contract') AS ja_existe
  FROM "_prisma_migrations";                                   -- esperado: 94, 0, false
SELECT migration_name, checksum FROM "_prisma_migrations" ORDER BY started_at DESC LIMIT 1;
  -- 20261208100000_tipo_atividade_cadastro, 262a31e7b1f1ba0ecd65a0af63e0c3aa3b63304cd67634e0eaed58aa8b54d43d
SELECT column_name, data_type, character_maximum_length, is_nullable FROM information_schema.columns
 WHERE table_name = 'LEITURACOCHO' AND column_name = 'acesso';  -- acesso, character varying, 8, NO
SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
 WHERE conrelid = '"LEITURACOCHO"'::regclass AND contype = 'c' ORDER BY 1;
  -- LEITURACOCHO_acesso_check (BOM, RUIM), LEITURACOCHO_escore_check, LEITURACOCHO_estrutura_check
SELECT count(*) FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
 WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema') AND ns.nspname NOT LIKE 'pg\_%' AND p.prosrc ~ '"LEITURACOCHO"';  -- 0
SELECT count(*) FROM pg_depend d JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
 WHERE d.refobjid = '"LEITURACOCHO"'::regclass AND a.attname = 'acesso' AND d.deptype = 'n'
   AND d.classid <> 'pg_constraint'::regclass;  -- 0 (fora o próprio CHECK, nenhuma visão ou regra usa a coluna)
SELECT count(*) FROM "LEITURACOCHO";                           -- 0 em 04/12/2026; anotar
SELECT acesso, count(*) FROM "LEITURACOCHO" GROUP BY 1;        -- anotar (o que se perde)
SELECT id, data_leitura, acesso FROM "LEITURACOCHO" WHERE acesso = 'RUIM';  -- anotar (o que se perde)
SELECT count(*) FROM "PontoSuplementacao";                     -- anotar
SELECT count(*) FROM "SuplementacaoEvento";                    -- anotar
```

## 4. Ensaio com ROLLBACK (com o GO)

Numa sessão SQL de produção, **dentro de uma transação que termina em ROLLBACK**:

```sql
BEGIN;
-- o migration.sql INTEGRAL, como está no repositório (a guarda roda primeiro)
SELECT count(*) FROM information_schema.columns WHERE table_name = 'LEITURACOCHO' AND column_name = 'acesso';  -- 0
SELECT count(*) FROM pg_constraint WHERE conname = 'LEITURACOCHO_acesso_check';  -- 0
SELECT count(*) FROM "LEITURACOCHO";                           -- igual ao do §3
ROLLBACK;
SELECT count(*) FROM information_schema.columns WHERE table_name = 'LEITURACOCHO' AND column_name = 'acesso';  -- 1 (nada mudou)
```

Erro da guarda (`leitura_cocho_acesso: …`) ou do DROP → `RELEASE_BLOCKED`, com a mensagem anotada.

Enquanto o ensaio está aberto, a tabela fica travada (ACCESS EXCLUSIVE): leitura de cocho espera, por no máximo os segundos do ensaio. Rodar as 4 consultas de uma vez e fechar com o ROLLBACK.

## 5. Aplicar (com o GO)

- **Caminho A**, runner oficial (release isolada):
  ```bash
  node scripts/deploy/premerge-migrate.mjs --sha <SHA> --contract D-PROD-442 --aplicar
  ```
- **Caminho B**: uma `execute_sql`, numa transação só, como nas releases anteriores. São 3 partes:
  1. uma guarda sobre o histórico. Ela aborta se `_prisma_migrations` não tiver exatamente **94 concluídas e 0 abertas**, se a última (`20261208100000_tipo_atividade_cadastro`) não tiver o checksum `262a31e7b1f1ba0ecd65a0af63e0c3aa3b63304cd67634e0eaed58aa8b54d43d` ou se a nova já existir:
     ```sql
     DO $$
     DECLARE concluidas int; abertas int; ultima text; soma text; existe boolean;
     BEGIN
       SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
              count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL),
              bool_or(migration_name = '20261209100000_leitura_cocho_acesso_contract')
         INTO concluidas, abertas, existe FROM "_prisma_migrations";
       SELECT migration_name, checksum INTO ultima, soma FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY started_at DESC, migration_name DESC LIMIT 1;
       IF concluidas <> 94 OR abertas <> 0 OR existe OR ultima <> '20261208100000_tipo_atividade_cadastro'
          OR soma <> '262a31e7b1f1ba0ecd65a0af63e0c3aa3b63304cd67634e0eaed58aa8b54d43d' THEN
         RAISE EXCEPTION 'RELEASE_BLOCKED: histórico fora do esperado (% concluídas, % abertas, última %)', concluidas, abertas, ultima;
       END IF;
     END $$;
     ```
  2. o `migration.sql` **integral**, como está no repositório. A guarda dele roda primeiro e aborta tudo se algo do §3 não confere;
  3. o registro:
     ```sql
     INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
     VALUES (gen_random_uuid()::text, '1c07e99df30c30ff96526145db1fd43ec58f20704f130209accc8ac9a122d340', now(), '20261209100000_leitura_cocho_acesso_contract', NULL, NULL, now(), 1);
     ```

  Qualquer erro desfaz a transação inteira: nada muda.

## 6. Depois (só leitura)

```sql
SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) FROM "_prisma_migrations";  -- 95
SELECT checksum FROM "_prisma_migrations" WHERE migration_name = '20261209100000_leitura_cocho_acesso_contract';  -- igual ao pinado
SELECT column_name FROM information_schema.columns WHERE table_name = 'LEITURACOCHO' AND column_name = 'acesso';  -- nenhuma linha
SELECT conname FROM pg_constraint WHERE conrelid = '"LEITURACOCHO"'::regclass AND contype = 'c' ORDER BY 1;
  -- LEITURACOCHO_escore_check, LEITURACOCHO_estrutura_check
SELECT count(*) FROM "LEITURACOCHO";                           -- igual ao de antes
SELECT count(*) FROM "PontoSuplementacao";                     -- igual ao de antes
SELECT count(*) FROM "SuplementacaoEvento";                    -- igual ao de antes
SELECT relrowsecurity FROM pg_class WHERE relname = 'LEITURACOCHO';  -- true
SELECT count(*) FROM information_schema.role_table_grants WHERE table_name = 'LEITURACOCHO' AND grantee IN ('anon', 'authenticated');  -- 0
```

Depois do servidor novo no ar:

- o detalhe de um cocho abre sem erro, com a última leitura e sem a linha "Acesso";
- uma leitura nova de teste é gravada e aparece no mapa. Depois, sai pela exclusão;
- os logs não mostram 500 em `/leituras-cocho`.

## 7. Reversão

Não há reversão automática. O acesso das leituras gravadas só volta do **backup do passo 2** (em 04/12/2026 não havia leitura). Voltar a coluna exige uma migration nova, nunca editar esta: VARCHAR(8) com DEFAULT 'BOM' e o CHECK de BOM/RUIM. Ela sobe junto com o servidor antigo.

## Registro

| Passo | Quando | Quem | Resultado |
|---|---|---|---|
| GO da migration e da lista "O que sai do banco" | 2026-12-04 | proprietário | "GO migration"; depois do ajuste do carimbo (a migration de Atividades, da PR #535, já estava em produção), "pode seguir" para o ensaio e a aplicação |
| Backup | 2026-12-04 | Claude | sem cópia manual: a tabela `LEITURACOCHO` estava vazia (0 linhas); vale o backup diário automático do banco |
| Antes (§3) | 2026-12-04 ~15h00 UTC | Claude | confere: 94 concluídas, 0 abertas, não existia; última `20261208100000_tipo_atividade_cadastro` com checksum `262a31e7…d43d`; coluna `acesso` VARCHAR(8) NOT NULL; 3 CHECKs (acesso, escore, estrutura); 0 funções citando a tabela; 0 dependências da coluna; 0 linhas |
| Ensaio com ROLLBACK (§4) | 2026-12-04 ~16h05 UTC | Claude | `migration.sql` integral seguido de um bloco que confere e aborta de propósito (`ENSAIO_OK_DESFEITO coluna=0 checks=LEITURACOCHO_escore_check,LEITURACOCHO_estrutura_check`): a transação inteira foi desfeita |
| Aplicação (§5) | 2026-12-04 16:06:31 UTC | Claude | caminho B, uma `execute_sql` numa transação: guarda do histórico + `migration.sql` integral + registro em `_prisma_migrations` (checksum `1c07e99d…d340`, 1 passo) |
| Merge da PR | 2026-12-04 ~16:06:43 UTC | Claude | PR #536 mergeada (`1de655323`), cerca de 12 s depois da aplicação |
| Depois (§6) | 2026-12-04 ~16h07 UTC | Claude | confere: 95 concluídas, 0 abertas; a nova com o checksum pinado; coluna `acesso` ausente; CHECKs só escore e estrutura; 0 linhas; RLS ligada; 0 grants para anon/authenticated |
| Servidor novo no ar | 2026-12-04 16:08:09 UTC | Vercel | publicação de produção de `1de655323` pronta, cerca de 1,5 min depois da aplicação; 0 erros de runtime desde 16:00 UTC. O painel administrativo (projeto à parte) falhou na publicação, como já falhava no merge anterior (`3927227ef`): não é desta mudança |
