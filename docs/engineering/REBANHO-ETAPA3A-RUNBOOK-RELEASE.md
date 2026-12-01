# MAIKE — Rebanho por pasto × categoria, etapa 3A: runbook (migration EXPAND e ativação por fazenda) (D-PROD-400)

> **Migration APLICADA EM PRODUÇÃO em 2026-12-01 (caminho B).** `SCHEMA_APPLIED_PROD: SIM`. **FAZENDA KAIMAN I ATIVADA em 2026-12-01** (D-PROD-407); a trava foi desligada de novo. (A empresa RANCHO, vazia, foi excluída a pedido do proprietário em 2026-12-01.)
>
> Cada passo exige o GO escrito do proprietário e para no primeiro desvio com **`RELEASE_BLOCKED`**.

Decisão: [D-PROD-400](./DECISIONS.md) · Desenho: [`REBANHO-ETAPA3A-DESENHO.md`](./REBANHO-ETAPA3A-DESENHO.md) · Relatório: [`REBANHO-ETAPA3A-REPORT.md`](./REBANHO-ETAPA3A-REPORT.md).

## Parte 1 — Migration `20261202100000_rebanho_modelo_pasto_categoria`

| Item | Valor |
|---|---|
| Natureza | **EXPAND puro**: colunas anuláveis sem DEFAULT em `PartidaRebanho` (`origem_id`), `RebanhoLedgerAtivacao` (`modelo`, `modelo_ativado_em`, `modelo_ativado_por_usuario_id`), `PosicaoRebanho` (`identificador_desde DATE`) e `Lote` (`nascimento_evento_id`); 3 índices não únicos; tabelas novas `RebanhoMigracaoModelo`, `RebanhoPosicaoMigrada` e `RebanhoMigracaoItem` com RLS. Nenhum dado é migrado |
| SHA-256 pinado (`MIGRATIONS_APROVADAS`) | `2b5e34d81081c5664ca08635b6d5511ca3a605e5abc855c687496033efb265b0` |
| Bloco RLS (`DO_RLS_APROVADOS`) | `d7a1ba418a768c7d3f9c26b8b5824cefbed096b5c8f5bc1a56045a9fbeeaa335` |
| Antes do merge | sim: o runtime novo lê as colunas novas (`modelo` em toda leitura do rebanho). O runtime antigo ignora tudo (colunas anuláveis, tabelas vazias) |

**Antes (leituras):** `_prisma_migrations` com as da `main` concluídas e 0 abertas (a última, a mais recente da `main`); as 3 tabelas ausentes; as colunas ausentes; contagem de partidas, posições e eventos por cliente.

**Aplicar (com o GO):**
- **Caminho A**, runner oficial:
  ```bash
  node scripts/deploy/premerge-migrate.mjs --sha <SHA> --aplicar
  ```
- **Caminho B**, uma `execute_sql`: guarda (contagem e a anterior concluída), o `migration.sql` integral e o registro em `_prisma_migrations` (nome + checksum acima), numa transação. Foi o caminho usado na etapa 2.

**Depois (leituras):**
- `_prisma_migrations` com +1 e o checksum igual ao pinado;
- as 3 tabelas vazias, com RLS ligado e a política `maike_backend_all`, e sem grant para `anon`/`authenticated`;
- as colunas novas todas nulas;
- as contagens iguais às de antes.

**Reversão (não executada):** `DROP TABLE` das 3 tabelas novas, `DROP INDEX` dos 3 índices e `DROP COLUMN` das 7 colunas. Só é possível enquanto nenhuma fazenda foi ativada.

## Parte 2 — Ativação de uma fazenda (depois da etapa 4)

1. **Simulação** (não grava nada): o proprietário aperta **Simular modelo novo** em Configurações Gerais (D-PROD-404), ou `POST /rebanho/modelo-novo/simulacao {empresa_id}` como admin. Levar ao proprietário:
   - os totais por pasto, categoria, origem e dia;
   - os avisos;
   - `pode_ativar`;
   - a `assinatura`.
2. **GO escrito** do proprietário para aquela fazenda e aquela assinatura.
3. **Ligar a trava** `REBANHO_MODELO_NOVO_ATIVACAO=on` no ambiente do servidor e reimplantar.
4. **Ativação:** o proprietário simula de novo e aperta **Ativar modelo novo** digitando o nome da fazenda (D-PROD-406); é o mesmo `POST /rebanho/modelo-novo/ativacao {operation_id, empresa_id, assinatura_simulacao}`. Respostas possíveis:
   - 201 = gravado com zero diferenças;
   - 409 `REBANHO_MODELO_NOVO_SIMULACAO_DESATUALIZADA` = algo mudou desde a simulação: refazer a simulação e pedir novo GO;
   - 409 `REBANHO_MIGRACAO_DIVERGENTE` = nada foi gravado: levar o relatório ao proprietário.
5. **Desligar a trava** de novo.
6. **Conferir:** `GET /rebanho/verificacao` íntegro, `GET /rebanho/modelo-novo/situacao` e o mapa.
7. **Volta** (só se o proprietário pedir): `POST /rebanho/modelo-novo/volta {operation_id, empresa_id, motivo}`. Não depende da trava; confere por dia e só grava sem diferenças.

## Registro

| Passo | Quando | Quem | Resultado |
|---|---|---|---|
| GO da migration | 2026-12-01 | proprietário | "Go pode fazer a migração eu autorizo", por escrito no chat (desvio registrado da D-PROD-74, caminho B) |
| Antes (§ Parte 1) | 2026-12-01 | agente | 87 concluídas (a última `20261201100000_entrada_animais_linhas`), 0 abertas; as 3 tabelas e as 6 colunas ausentes; 149 partidas, 108 posições, 116 eventos, 84 lotes, 103 tabelas |
| Aplicação da migration | 2026-12-01 | agente | uma `execute_sql`: guarda (87/0, a anterior com o checksum do repositório, a nova ausente) + `migration.sql` integral + registro em `_prisma_migrations`, numa transação |
| Depois (§ Parte 1) | 2026-12-01 | agente | 88 concluídas, 0 abertas, checksum `2b5e34d8…65b0` igual ao pinado; as 3 tabelas vazias, RLS ligado sem FORCE, política `maike_backend_all` nas 3, 0 grants a `anon`/`authenticated`; as 6 colunas presentes e todas nulas; 149 partidas, 108 posições, 116 eventos, 84 lotes (iguais); 106 tabelas |
| Simulação da fazenda | 2026-12-01 13:08 e 13:09 UTC | proprietário (botão, D-PROD-404) | duas simulações, 200; "parece tudo certo". Conferência do agente no banco, só leitura: nada gravado (0 migrações, 0 partidas com origem, modelo NULL); 4.329 cabeças, 72 grupos em 64 pastos, nenhum saldo negativo, cache igual à soma das partidas |
| GO da ativação | 2026-12-01 | proprietário | "GO escrito para ativar a FAZENDA KAIMAN I", por escrito no chat |
| Ativação | 2026-12-01 | proprietário (botão, D-PROD-406), trava ligada pelo agente | 201; migração `cmx4x9gfh00iyjx08j02aiiys`; conferência do agente no banco, só leitura: modelo `pasto_categoria`, 13 dias, 4.329 = 4.329, 0 diferenças, 0 avisos, 72 grupos em 64 pastos, 0 saldo negativo, 0 partida sem origem, 0 origem negativa |
| Trava desligada | 2026-12-01 | agente | `REBANHO_MODELO_NOVO_ATIVACAO=off` e servidor republicado (D-PROD-407) |
