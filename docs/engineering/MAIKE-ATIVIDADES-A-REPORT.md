**FATIA A — Tipo de atividade · `claude/atividades-a-tipo-atividade` · PR #535**

# MAIKE — Atividades, fatia A: cadastro de Tipo de atividade

> Decisão: **D-PROD-444**, em [`DECISIONS.md`](./DECISIONS.md). O número foi tirado na hora do merge com `proxima-decisao`: o marcador era D-PROD-443, reservado pela PR #538.

## 1. O que foi feito

- **Cadastro novo "Tipos de atividade"**: o serviço que se faz na área (gradagem, calagem, roçada, cerca…). Fica ao lado de "Tipos de tarefa", no mesmo motor Base1, sem mudança visual.
- **Campos do tipo de atividade:**
  - Nome (obrigatório, único dentro do grupo);
  - Grupo (do cadastro de grupos de atividade);
  - Vale para: PASTAGEM, LAVOURA ou AMBOS (padrão PASTAGEM);
  - Medido em: HA, HORA, METRO ou UNIDADE (padrão HA);
  - O lançamento pede: Produto, Máquina, Mão de obra;
  - Carência: sim/não + dias, de 1 a 365;
  - Descrição;
  - Ativo.
- **Regras no servidor:**
  - Carência "não" grava os dias vazios.
  - Carência "sim" sem dias, ou fora de 1..365, é recusada com mensagem clara.
  - Grupo inexistente, de outro cliente ou inativo é recusado.
  - Excluir só quando nenhum tipo de tarefa está ligado. Se houver, recusa com "inative-o".
  - O banco repete as regras como última barreira, com 3 CHECKs.
- **"Gera atividade" no Tipo de tarefa:**
  - Campo opcional; "NÃO GERA" é o vazio.
  - O tipo de atividade ligado precisa ser ativo e do mesmo cliente.
  - As tarefas e os tipos de tarefa que já existem continuam iguais: o campo nasce vazio.
- **Grupo de atividade:**
  - Renomear o grupo atualiza o nome nos tipos de atividade.
  - Excluir o grupo é bloqueado quando há tipos de atividade nele.
- **Permissões** no mesmo padrão de Tipos de tarefa:
  - tela nova `sup-tipos-de-atividade` (módulo `suporte-mapa`);
  - a leitura é aberta a quem está logado.

  A tela antiga `sup-tipos-atividade`, que a D-PROD-383 removeu, fica inerte. Assim, uma permissão velha não reabre nada.
- **Códigos de erro:**
  - `TIPO_ATIVIDADE_NOT_FOUND`, `TIPO_ATIVIDADE_NAME_CONFLICT` e `TIPO_ATIVIDADE_DELETE_BLOCKED` foram reaproveitados com o sentido novo.
  - `TIPO_ATIVIDADE_INVALIDO` (422) é novo e traz o campo e o motivo.
  - `TIPO_ATIVIDADE_PADRAO_INVALIDO` foi **apagado**, com os textos no servidor e no app.
- **Uma migration EXPAND**, aditiva, sem CONTRACT.

## 2. O que NÃO foi feito, e por quê

| Fora | Por quê |
|---|---|
| Modelo de processo, cadastros de mão de obra e de manutenção | Fatias seguintes, pela ordem do proprietário |
| Lançamento de atividade | Fatia seguinte; esta fatia é só cadastro e regras |
| Tarefa concluída gerar o lançamento da atividade | Fatia seguinte; aqui só fica gravado o vínculo "Gera atividade" |
| Nenhuma mudança visual nas telas | Pedido explícito; a tela nova usa o motor Base1 como Tipos de tarefa e Grupos |
| Nada em suplementação, cocho, rebanho ou movimentação | Pedido explícito; há missões em paralelo nessas áreas |
| Gravação sem internet do tipo de atividade | Cadastro raro, feito no escritório; leitura offline registrada (`/tipos-atividade`), gravação só online |
| Número da decisão | Escolhido na hora do merge, conforme o pedido |

## 3. Arquivos e funções

**Banco**

- `backend/prisma/schema.prisma`:
  - `model TipoAtividade` com `@@unique([cliente_id, id])`, `@@unique([cliente_id, grupo_atividade_id, nome])` e índices `(cliente_id, grupo_atividade_id)` e `(cliente_id, ativo)`;
  - `TipoTarefa.tipo_atividade_id` e `tipo_atividade_nome`, com FK composta `[cliente_id, tipo_atividade_id]` e ON DELETE RESTRICT;
  - relações em `Cliente` e `GrupoAtividade`.
- `backend/prisma/migrations/20261208100000_tipo_atividade_cadastro/migration.sql`: tabela, 4 índices, 2 FKs, 3 CHECKs, 2 colunas anuláveis no `TipoTarefa` com índice e FK, e RLS no padrão.

**Servidor**

- `backend/src/modules/tiposAtividade/tipoAtividadeRepository.js`:
  - leitura e busca: `listarTiposAtividade`, `buscarTipoAtividade`, `existeTipoAtividadeComNomeNoGrupo`;
  - gravação: `inserirTipoAtividade`, `atualizarTipoAtividadePorId`, `excluirTipoAtividadePorId`;
  - vínculos com o tipo de tarefa: `contarTiposTarefaLigados`, `propagarNomeTipoAtividade`;
  - vínculos com o grupo: `propagarNomeGrupoNosTiposAtividade`, `contarTiposAtividadeDoGrupo`.
- `backend/src/modules/tiposAtividade/tipoAtividadeService.js`:
  - constantes `VALE_PARA`, `MEDIDO_EM`, `DIAS_CARENCIA_MIN`/`MAX`;
  - funções `comoTipoAtividadePublico`, `diasDeCarencia`, `grupoAtivo`, `listar`, `criar`, `atualizar`, `excluir`, `tipoAtividadeAtivoParaTarefa`.
- `backend/src/modules/tiposAtividade/tipoAtividadeRoutes.js`: GET/POST/PATCH/DELETE `/tipos-atividade`, com `additionalProperties: false`.
- `backend/src/app.js`: registra `registrarTipoAtividadeRoutes`.
- `backend/src/modules/tiposTarefa/tipoTarefaService.js`: `resolverGeraAtividade`, que só valida quando o vínculo muda; `null` limpa o vínculo.
- `tipoTarefaRepository.js`: os campos novos entram na seleção.
- `tipoTarefaRoutes.js`: o schema aceita `tipo_atividade_id`.
- `backend/src/modules/gruposAtividade/grupoAtividadeService.js`: o `atualizar` propaga o nome do grupo; o `excluir` é bloqueado quando há tipos de atividade no grupo.
- `backend/src/modules/referencias/propagationRules.js`: `TipoAtividade` entra como dependente de `GrupoAtividade`.
- `backend/src/shared/auth/autorizacaoTela.js` (`TIPOS_ATIVIDADE`) e `guardasRotas.js` (`tipoAtividade`).
- `backend/src/shared/errors/AppError.js`:
  - `tipoAtividadeNotFound`, `tipoAtividadeNomeConflito`, `tipoAtividadeDeleteBlocked`;
  - `tipoAtividadeInvalido(field, reason)`, com o catálogo de mensagens `MENSAGENS_TIPO_ATIVIDADE_INVALIDO`.
- `backend/src/shared/errors/errorCodes.js`.

**App (site e celular)**

- Novos:
  - `src/pages/TiposAtividade.jsx`;
  - `src/components/tipos-atividade/FormularioTipoAtividade.jsx`, `TabelaTiposAtividade.jsx` e `opcoesTipoAtividade.js`;
  - `src/apis/tarefas/tipoAtividadeNativePort.js`.
- Alterados:
  - `src/apis/tarefas/tarefasApi.js` e `index.js`: `listTiposAtividade`, `createTipoAtividade`, `updateTipoAtividade`, `deleteTipoAtividade`;
  - `src/services/tarefaCadastroService.js` e `src/domain/deleteRules.js`;
  - `src/components/tipos-tarefa/FormularioTipoTarefa.jsx` ("Gera atividade") e `TabelaTiposTarefa.jsx`;
  - `src/pages/TiposTarefa.jsx` e `src/apis/tarefas/tipoTarefaNativePort.js`;
  - `src/apis/_core/ApiError.js` e `nativeHttpClient.js`: sai o PADRAO e entram as mensagens fechadas por campo e motivo;
  - navegação: `src/lib/menuConfig.js` (menu "Tipos de Atividade"), `src/components/navigation/MobileModulesView.jsx` (celular), `src/pages.config.js`;
  - configuração: `config/mapa-manejo-scope.json`, `vercel.json`.

**Gates e scripts**

- `scripts/gates/gate-tarefa-cadastro-native.mjs`: `verificarTipoAtividadeNovo` exige o model novo e recusa a volta das colunas antigas (as 8 flags, os padrões de centro e unidade, `coeficiente_padrao` e `alvo`).
- `scripts/deploy/premergeMigrateLib.mjs`: a migration é aprovada com o hash pinado.
- `scripts/deploy/preflightSchemaLib.mjs`: exige `TipoTarefa.tipo_atividade_id`.
- `scripts/dev/ensaio-categoria-manejo-cadcategoria.mjs`, `ensaio-patrimonio-simplifica.mjs` e `ensaio-tipo-tarefa-drop-colunas.mjs`: espelhos atualizados.
- `scripts/ops/sql-editor/01` a `04`: `TipoAtividade` na lista de tabelas de tenant (104 tabelas, 89 de tenant).

**Testes**

- Novos:
  - `backend/tests/tipoAtividadeCadastro.test.mjs` (14);
  - `tests/smoke/tiposAtividade.test.jsx` (12).
- Ajustados:
  - `backend/tests/tarefaCadastroNativo`, `permissoesR2Rotas` e `helpers`;
  - os 4 testes de espelho de migration;
  - `scripts/tests/deploy/premerge-migrate` (B59a–c), `preflight-schema` e `scripts/tests/gates/tarefa-cadastro-native`;
  - smoke: `scope`, `vercelSpaRoutes`, `motorbase1Batch01`, `suporteServices`, `permissoesAntigasInertes`.

## 4. Esperado × obtido (banco local de teste, servidor real)

Os exemplos do proprietário, cadastrados pela API:

| Nome | Grupo | Vale para | Medido | Pede | Carência | Obtido |
|---|---|---|---|---|---|---|
| Gradagem pesada | Preparo de solo | AMBOS | HA | máquina, mão de obra | — | igual ✅ |
| Calagem | Correção | AMBOS | HA | produto, máquina, mão de obra | — | igual ✅ |
| Herbicida em área | Aplicação | AMBOS | HA | produto, máquina, mão de obra | 30 | igual ✅ |
| Roçada | Manutenção | PASTAGEM | HA | máquina, mão de obra | — | igual ✅ |
| Construção de cerca | Benfeitoria | PASTAGEM | METRO | produto, mão de obra | — | igual ✅ |
| Vedação do pasto | Manutenção | PASTAGEM | HA | (nada) | 60 | igual ✅ |

| Caso | Esperado | Obtido |
|---|---|---|
| Tipo de tarefa "Roçar pasto" (Manutenção) gera "Roçada" | `tipo_atividade_nome` = ROÇADA | ROÇADA ✅ |
| Tipo de tarefa "Conferir cerca" | não gera nada | `tipo_atividade_id` nulo ✅ |
| Excluir "Roçada" ligada a "Roçar pasto" | recusa, pede inativar | 409 `TIPO_ATIVIDADE_DELETE_BLOCKED` ✅ |
| Carência "sim" sem dias | recusa clara | 422 `TIPO_ATIVIDADE_INVALIDO` `dias_carencia/obrigatorio` ✅ |
| Carência 0 ou 366 | recusa clara | 422 `dias_carencia/fora_da_faixa` ✅ |
| Carência "não" com dias | grava vazio | `dias_carencia` nulo ✅ |
| Grupo inativo | recusa | 422 `grupo_atividade_id/inativo` ✅ |
| Grupo de outro cliente | recusa | 404 `GRUPO_ATIVIDADE_NOT_FOUND` ✅ |
| Mesmo nome no mesmo grupo | recusa | 409 `TIPO_ATIVIDADE_NAME_CONFLICT` ✅ |
| Mesmo nome em outro grupo | aceita | 201 ✅ |
| Tarefa ligada a tipo de atividade inativo | recusa | 422 `tipo_atividade_id/inativo` ✅ |
| Tarefa ligada a tipo de outro cliente | recusa | 404 `TIPO_ATIVIDADE_NOT_FOUND` ✅ |
| Renomear a atividade | o nome muda no tipo de tarefa | ✅ |
| Renomear o grupo | o nome muda no tipo de atividade | ✅ |
| Excluir grupo com tipo de atividade | recusa | 409 `GRUPO_ATIVIDADE_DELETE_BLOCKED` ✅ |
| Tarefas antigas, sem o campo | seguem iguais | `tarefaCadastroNativo` verde ✅ |
| Sem permissão de cadastro | 403 no POST/PATCH/DELETE | `permissoesR2Rotas` verde ✅ |

## 5. Resultados reais

| Verificação | Resultado |
|---|---|
| `backend/tests/tipoAtividadeCadastro.test.mjs` | 14/14 ✅ |
| `tarefaCadastroNativo`, `permissoesR2Rotas` e os 4 espelhos de migration | todos verdes (45 nos espelhos) ✅ |
| `scripts/tests/deploy/premerge-migrate.test.mjs` | 257/257 ✅ |
| `scripts/tests/deploy/preflight-schema.test.mjs` | 11/11 ✅ |
| `scripts/tests/gates/tarefa-cadastro-native.test.mjs` | 8/8 ✅ |
| `tests/smoke/tiposAtividade.test.jsx` e smokes tocados | verdes ✅ |
| `node scripts/gates/verify-all.mjs --pular=test:backend` (local, 2026-12-04) | **TODAS AS ETAPAS PASSARAM**, exit 0, 644,8 s: gates (inclusive tenancy, índices, deploy-migrations, sem-referências-externas), prisma:generate, types, typecheck do backend, lint, test:smoke (426 s), build e build:admin. A suíte do backend roda no CI em 4 blocos |
| CI da PR, 1ª rodada (`43fe2f7`) | backend 1/4 e 4/4, smoke 1/2 e 2/2 e estático verdes. **Vermelhos:** backend 3/4, com 13 falhas no espelho `tipoTarefaDropColunasMigration` (esperava 13 colunas no TipoTarefa, que agora tem 15), e backend 2/4, com 15 falhas nos scripts do editor SQL (`sqlEditorBootstrap`, `sqlEditorPreservaMaike`), que não conheciam a tabela nova |
| Correção | `scripts/dev/ensaio-tipo-tarefa-drop-colunas.mjs` ganhou `COLUNAS_NOVAS_POSTERIORES`/`COLUNAS_DEPOIS`. Os 4 scripts `scripts/ops/sql-editor/0*.sql` ganharam `TipoAtividade` entre `TipoTarefa` e `AreaPastagem` (ordem de FK), com 104 tabelas e 89 de tenant. Localmente: `tipoTarefaDropColunasMigration` 15/15 e os dois do editor SQL 19/19 |
| CI da PR, 2ª rodada (`ae8bb48`) | **verde**: verify:all, backend 1/4 a 4/4, smoke 1/2 e 2/2, estático |
| Depois do rebase no main (com a D-PROD-442 do cocho) | testes tocados de novo: smoke 123/123, scripts 158/158, premerge 260/260, backend tocados todos verdes; o teste LCA-01 do main passou a contar 94 na partida (o tipo de atividade entrou antes do CONTRACT do cocho) |

## 6. Runbook da migration (EXPAND, antes do merge)

| Item | Valor |
|---|---|
| Migration | `20261208100000_tipo_atividade_cadastro` (timestamp do dia; se colidir na hora do merge, renomear e repinar o hash) |
| Natureza | **EXPAND puro**: tabela nova `TipoAtividade` com RLS; 2 colunas **anuláveis, sem DEFAULT** em `TipoTarefa`, com índice e FK composta RESTRICT. Nenhuma linha muda |
| SHA-256 pinado | `262a31e7b1f1ba0ecd65a0af63e0c3aa3b63304cd67634e0eaed58aa8b54d43d` |
| Antes (produção, leitura de 2026-12-04) | 93 concluídas, 0 abertas; a última é `20261207100000_posicao_rebanho_fator_consumo` (checksum `2d6ec987…ea89`); tabela `TipoAtividade` ausente; colunas novas ausentes |
| Depois | **94** concluídas, 0 abertas, checksum igual ao pinado |

**Por que ANTES do merge:**

- O servidor novo lê `TipoTarefa.tipo_atividade_id` em toda consulta de tipo de tarefa. Sem a migration, Tipos de tarefa e Tarefas respondem 500.
- O servidor antigo não conhece as colunas novas, que são anuláveis, e ignora a tabela nova. Por isso **não há janela**.
- A hospedagem não aplica migrations (D-PROD-28).

**Passos:**

1. **Leituras antes:**
   - `_prisma_migrations`: 93 concluídas, 0 abertas, e a última é a da fator de consumo;
   - `to_regclass('"TipoAtividade"')` é nulo;
   - as colunas `tipo_atividade_id`/`tipo_atividade_nome` não existem em `TipoTarefa`.

   Qualquer desvio → **`RELEASE_BLOCKED`**.
2. **Aplicar, só com o GO escrito do proprietário.** Caminho A (runner oficial) ou caminho B (conector do banco, precedente das fatias do cocho).
   - No caminho B: uma única execução `BEGIN … COMMIT` com:
     1. a guarda `DO $$` (93/0, migration ausente, tabela e colunas ausentes);
     2. o conteúdo do `migration.sql`;
     3. o `INSERT` em `_prisma_migrations` com o checksum pinado.
   - Fica registrado como desvio da D-PROD-74 só para esta migration.
3. **Leituras depois:**
   - 94 migrations, 0 abertas, checksum igual;
   - a tabela `TipoAtividade` existe com RLS ligado e a política `maike_backend_all`;
   - as 2 colunas são anuláveis;
   - todas as linhas de `TipoTarefa` estão com `tipo_atividade_id` nulo.
4. **Merge:** depois do passo 3, com rebase na `main`, testes tocados de novo e CI verde.
5. **Reversão (não executada):**
   1. DROP da FK `TipoTarefa_cliente_id_tipo_atividade_id_fkey`, do índice e das 2 colunas de `TipoTarefa`;
   2. `DROP TABLE "TipoAtividade"`.

   Só os tipos de atividade cadastrados se perdem.

**Registro da aplicação (2026-12-04) — `SCHEMA_APPLIED_PROD: SIM`:**

- **GO:** o proprietário escreveu "aplica" no chat. Caminho B, registrado como desvio da D-PROD-74 só para esta migration.
- **Antes (leitura):**
  - banco `7692130048193495360`;
  - 93 concluídas e 0 abertas;
  - a última é `20261207100000_posicao_rebanho_fator_consumo`, com o checksum `2d6ec987…ea89`;
  - a migration nova não estava registrada;
  - a tabela `TipoAtividade` não existia, e as 2 colunas também não;
  - 2 tipos de tarefa.
- **Aplicação:** uma única `execute_sql`, numa transação `BEGIN … COMMIT`, com três partes:
  1. a guarda `DO $g$`: banco, 93/0, a anterior com o checksum, a nova ausente, a tabela e as colunas ausentes; qualquer diferença dá `RELEASE_BLOCKED`;
  2. o `migration.sql` byte a byte;
  3. o `INSERT` em `_prisma_migrations` com o checksum pinado.

  `finished_at`: 2026-12-04 14:22:39 UTC.
- **Depois (leitura):**
  - 94 concluídas e 0 abertas;
  - o checksum é `262a31e7…d43d`, igual ao pinado;
  - `TipoAtividade` com RLS ligado, a política `maike_backend_all` e 3 CHECKs, e 0 linhas;
  - `tipo_atividade_id` e `tipo_atividade_nome` anuláveis e sem DEFAULT;
  - os 2 tipos de tarefa continuam sem vínculo (0 com `tipo_atividade_id`).

## 7. Decisão

**D-PROD-444** — "Atividades, fatia A: cadastro de Tipo de atividade e 'Gera atividade' no Tipo de tarefa". O marcador passa a D-PROD-445.

**Rebase na `main` antes do merge.** Entraram a fatia 5 do cocho (D-PROD-441) e a CONTRACT `20261209100000_leitura_cocho_acesso_contract` (D-PROD-442). A CONTRACT foi renomeada para vir depois desta migration e já está aplicada em produção, que agora tem 95 migrations.

Conflitos resolvidos juntando as duas:
- o manifesto do runner;
- os espelhos de migration, com +1 migration posterior em cada;
- `premerge-migrate.test.mjs`: os testes desta fatia viraram B60a–B60c; a CONTRACT do cocho é a 95ª, e os índices antigos `NOMES.at` andaram uma casa;
- o CURRENT-STATE.

## 8. Teste manual para o proprietário (5 minutos)

1. **Menu Suporte do mapa → "Tipos de Atividade"** (no celular: Módulos → Tipos de Atividade). Clique em **Novo**.
2. Cadastre **Roçada**:
   - Grupo Manutenção;
   - Vale para PASTAGEM;
   - Medido em HA;
   - marque Máquina e Mão de obra;
   - Carência "não".

   Salve: aparece na lista.
3. Cadastre **Vedação do pasto**, com Carência "sim" e o campo de dias **vazio**, e salve. Deve aparecer o aviso pedindo os dias. Ponha **60** e salve.
4. Vá em **Tipos de Tarefa**, abra (ou crie) **Roçar pasto** e, em **Gera atividade**, escolha **ROÇADA**. Salve.
5. Volte em Tipos de Atividade e tente **excluir Roçada**. Deve recusar e pedir para inativar.
6. Abra uma tarefa antiga qualquer: tudo continua igual.
