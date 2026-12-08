# MAIKE-ATIVIDADES-C — Processo na área

**FATIA C — Processo na área · `claude/atividades-c-processo-na-area` · PR #553**

Aplicar um Modelo de processo (fatia B) num ou em vários pastos, com uma data de início, e ver as datas previstas
de cada etapa. É o planejamento: nada é lançado, nenhuma etapa é marcada feita.

## 1. O que foi feito

**Regras (servidor, `backend/src/modules/processosArea/processoAreaService.js`)**

- Aplicar 1 modelo em N áreas com 1 data de início cria **1 processo por área na mesma transação**. Se uma área
  falhar, nenhum processo é criado (`criar`).
- O modelo tem de ser do mesmo cliente, estar ativo e ter pelo menos 1 etapa. Etapa com tipo de atividade inativo
  → recusa dizendo **qual etapa** ("etapa 3: o tipo de atividade está inativo…").
- A área tem de ser do mesmo cliente, estar ativa e servir para o "Vale para" do modelo (`areaServeParaModelo`).
  A recusa diz **qual área** ("área RESERVA LEGAL: …").
  - Pastagem aceita modelo PASTAGEM ou AMBOS.
  - Agricultura aceita LAVOURA ou AMBOS.
  - Reserva, APP e Infraestrutura não recebem processo.
  - Todas as áreas de uma aplicação têm de ser da mesma fazenda; `empresa_id` vem da área, nunca do corpo.
- Área trabalhada: padrão é o tamanho do pasto; maior que zero e no máximo o tamanho do pasto. Só é informada
  com 1 área escolhida.
- **Só 1 processo ABERTO por área**: conferido no serviço (a recusa diz qual processo está aberto, com o modelo
  e o início) e no banco (índice único parcial `ProcessoArea_area_aberto_key`).
- As etapas são **copiadas** do modelo no momento de aplicar: editar o modelo depois não muda o processo.
- Editar processo ABERTO: só data de início, área trabalhada e observação (o schema da rota recusa o resto).
- Cancelar: CANCELADO + motivo obrigatório. Cancelado não é editado nem reaberto, e a área fica livre.
- Excluir processo é permitido (aberto ou cancelado); as etapas saem junto.
- Excluir Modelo de processo já aplicado → `MODELO_PROCESSO_DELETE_BLOCKED` ("inative-o").
- Excluir área (que no sistema é desativar, não há DELETE) com processo → `AREA_PASTAGEM_DELETE_BLOCKED`.
- Inativar modelo ou tipo de atividade não mexe nos processos que já existem.
- Só com internet: sem fila offline.

**Datas previstas (função pura, igual no servidor e no app)**

- Data prevista = data de início + dia previsto da etapa, em **dias corridos, sem fuso** (31/01 + 15 = 15/02;
  vira o mês, o ano e passa por fevereiro, com e sem bissexto). Não é gravada.
- Fim previsto = data prevista da última etapa.
- Próxima etapa = a primeira que não está entre as feitas. Nesta fatia nenhuma é feita, então é a etapa 1;
  `proximaEtapa(dataInicio, etapas, ordensFeitas)` já recebe as feitas para a fatia D, sem campo novo agora.

**Tela "Processos" (menu Manejo)**

- Lista: Área · Setor · Modelo · Início · Próxima etapa (nome + data) · Fim previsto · Situação. Filtros:
  Situação (abre em Aberto), Modelo e Setor. Segue a fazenda escolhida no topo.
- Novo: Modelo (só ativos); Áreas (várias: ativas, compatíveis e sem processo aberto); Data de início;
  Observação. Antes de salvar, a lista das etapas com as datas (só leitura). Com 1 área, "Área trabalhada (ha)".
- Consulta: cabeçalho (área, modelo, início, área trabalhada, fim previsto, situação, motivo, observação) e as
  etapas (Nº · Tipo · Data prevista · Observação). Ações: Editar (se aberto) · Cancelar (pede o motivo) · Excluir.
- Motor Base1, componentes que já existiam; no celular como as outras telas Base1.
- Permissão no padrão dos Modelos de Processo: tela `pec-processos`, módulo `manejo`.
- Paridade (R14): mesma tela e mesmas regras no app, no site no computador e no site no celular;
  `config/paridade-app-site.json` não muda.

**Banco**

- Migration `20261212100000_processo_area`, só EXPAND: tabelas `ProcessoArea` e `ProcessoAreaEtapa`, `cliente_id`,
  `empresa_id` no processo, índices que começam por `cliente_id`, CHECKs (área trabalhada > 0; ordem ≥ 1;
  dias 0..365), o índice único parcial e RLS.
- FKs: etapa → processo `CASCADE`; processo → área, modelo e empresa `RESTRICT`; etapa → tipo de atividade
  `RESTRICT`.
- A situação **não** tem CHECK de domínio: é conferida no serviço, e a fatia D acrescenta CONCLUIDO sem mexer no banco.

## 2. O que NÃO foi feito, e por quê

- **Fatias D, E e F** (marcar etapa feita, CONCLUIDO, lançar atividade, estoque, custo, carência): fora desta fatia.
- **Nada no Mapa Geral nem no detalhe do pasto**: pedido do proprietário.
- **Fila offline**: o processo é só com internet nesta fatia.
- **Coluna de situação ou data real na etapa**: a etapa só tem a cópia; a fatia D decide.
- **Propagar o nome novo da área ou do modelo para o processo**: os nomes são o retrato do momento de aplicar.
- **Migration com a data de hoje (2026-12-07)**: ficaria antes de migrations já aplicadas; ganhou
  `20261212100000`, logo depois da última (mesmo caminho da fatia B).

## 3. Arquivos e funções

**Banco**

- `backend/prisma/schema.prisma`: models `ProcessoArea` e `ProcessoAreaEtapa`; relações em `Cliente`, `Empresa`,
  `AreaPastagem`, `ModeloProcesso` e `TipoAtividade`.
- `backend/prisma/migrations/20261212100000_processo_area/migration.sql`.

**Servidor**

- `backend/src/modules/processosArea/datasPrevistas.js`: `somarDiasCorridos`, `datasPrevistasDasEtapas`,
  `fimPrevisto`, `proximaEtapa`.
- `backend/src/modules/processosArea/processoAreaService.js`: `areaServeParaModelo`, `comoProcessoAreaPublico`,
  `listar`, `criar`, `atualizar`, `cancelar`, `excluir`.
- `backend/src/modules/processosArea/processoAreaRepository.js`: `listarProcessosArea`, `buscarProcessoArea`,
  `buscarModeloParaAplicar`, `buscarAreasParaAplicar`, `buscarAbertosDasAreas`, `inserirProcessoArea`,
  `contarProcessosDoModelo`, `contarProcessosDaArea` e afins.
- `backend/src/modules/processosArea/processoAreaRoutes.js`: `GET /processos-area`, `POST /processos-area`,
  `PATCH /processos-area/:id`, `POST /processos-area/:id/cancelar`, `DELETE /processos-area/:id`.
- `backend/src/modules/modelosProcesso/modeloProcessoService.js` (`excluir`): bloqueio do modelo aplicado.
- `backend/src/modules/areas/areaPastagemService.js` (`atualizarNaTransacao`): bloqueio de desativar área com processo.
- `backend/src/shared/errors/AppError.js` e `errorCodes.js`: `PROCESSO_AREA_NOT_FOUND`, `PROCESSO_AREA_INVALIDO`,
  `PROCESSO_AREA_ABERTO_CONFLITO`, `MODELO_PROCESSO_DELETE_BLOCKED`, `AREA_PASTAGEM_DELETE_BLOCKED`.
- `backend/src/shared/auth/autorizacaoTela.js` (`PROCESSOS_AREA`), `guardasRotas.js` (`processoArea`), `app.js`.

**App**

- `src/domain/atividades/datasPrevistasProcessoArea.js` (cópia exata da função do servidor).
- `src/pages/ProcessosArea.jsx`; `src/components/processos-area/` (`FormularioProcessoArea.jsx`,
  `TabelaProcessosArea.jsx`, `DialogoCancelarProcesso.jsx`, `opcoesProcessoArea.js`).
- `src/apis/tarefas/processoAreaNativePort.js`, `tarefasApi.js`, `index.js`; `src/services/tarefaCadastroService.js`.
- `src/apis/_core/ApiError.js` e `nativeHttpClient.js` (os 5 códigos novos).
- `src/lib/menuConfig.js`, `src/pages.config.js`, `src/components/navigation/MobileModulesView.jsx`,
  `config/mapa-manejo-scope.json`, `vercel.json`, `src/domain/deleteRules.js`.
- `src/pages/ModelosProcesso.jsx`: mensagem própria quando o modelo já foi aplicado ("inative-o").

**Deploy e scripts**

- `scripts/deploy/premergeMigrateLib.mjs` (manifesto com o checksum e o hash do bloco RLS) e
  `preflightSchemaLib.mjs`; `scripts/ops/sql-editor/01` a `04` (108 tabelas); `scripts/dev/ensaio-*.mjs`.

**Testes**

- `backend/tests/processoAreaCadastro.test.mjs` (novo); `backend/tests/permissoesR2Rotas.test.mjs`;
  contagens das migrations em `backend/tests/*Migration.test.mjs`, `sqlEditorBootstrap.test.mjs` e `helpers.mjs`.
- `tests/smoke/datasPrevistasProcessoAreaParidade.test.js` (novo), `tests/smoke/processosArea.test.jsx` (novo),
  `scope`, `suporteServices`, `vercelSpaRoutes`, `motorbase1Batch01`.
- `scripts/tests/deploy/premerge-migrate.test.mjs` e `preflight-schema.test.mjs`.

## 4. Esperado × obtido (banco local de teste, servidor real)

O exemplo do proprietário: modelo "Reforma completa de pastagem", início **05/01/2027**.

| Nº | Tipo | Dias depois | Data prevista esperada | Obtida |
|---|---|---|---|---|
| 1 | Dessecação | 0 | 05/01/2027 | 05/01/2027 |
| 2 | Calagem | 15 | 20/01/2027 | 20/01/2027 |
| 3 | Gradagem pesada | 15 | 04/02/2027 | 04/02/2027 |
| 4 | Gradagem niveladora | 15 | 19/02/2027 | 19/02/2027 |
| 5 | Adubação | 5 | 24/02/2027 | 24/02/2027 |
| 6 | Semeadura de capim | 0 | 24/02/2027 | 24/02/2027 |
| 7 | Vedação do pasto | 0 | 24/02/2027 | 24/02/2027 |

Fim previsto: esperado 24/02/2027, obtido 24/02/2027. Próxima etapa: esperado Dessecação em 05/01/2027,
obtido Dessecação em 05/01/2027.

| Caso | Esperado | Obtido |
|---|---|---|
| 3 áreas | 3 processos, 21 etapas | 201, 3 processos, 21 etapas |
| 3 áreas, a do meio é Reserva | 422 dizendo a área; nada gravado | 422 `area_incompativel` "área RESERVA LEGAL: …"; 0 processos |
| 2º processo aberto na mesma área | 409 dizendo qual está aberto | 409 "…já tem processo aberto: REFORMA COMPLETA DE PASTAGEM, início 05/01/2027" |
| 2º aberto direto no banco | recusado pelo índice | erro P2002 do índice parcial |
| Depois de cancelar o 1º | aceita | 201 |
| Modelo inativo / sem etapa | 422 com o motivo | `modelo_inativo` / `modelo_sem_etapas` |
| Etapa 3 com tipo inativo | 422 dizendo a etapa | "etapa 3: o tipo de atividade está inativo…" |
| Área incompatível / inativa / outra fazenda | 422 dizendo a área | `area_incompativel` / `area_inativa` / `area_outra_empresa`, com o nome |
| Área de outro cliente | 422 não encontrada | `area_nao_encontrada` (sem oráculo) |
| Área trabalhada 0, −1, maior que o pasto | 422 | `area_trabalhada_invalida` (criar e editar) |
| Área trabalhada com 2 áreas | 422 | `area_trabalhada_varias` |
| Data 30/02, "05/01/2027", vazia | 400 | 400 |
| Editar o modelo depois | processo igual | nome, 7 etapas e fim previsto iguais |
| Início 31/01/2027 → etapa 2 | 15/02/2027 | 15/02/2027 |
| Mudar início para 25/12/2027 | datas recalculadas | 25/12/2027 … 13/02/2028 |
| Cancelar sem motivo | 422 | `motivo_obrigatorio` |
| Editar ou cancelar cancelado | 422 | `cancelado` |
| Excluir processo | etapas saem | 0 processos, 0 etapas |
| Excluir modelo aplicado | 409 | `MODELO_PROCESSO_DELETE_BLOCKED` |
| Desativar área com processo | 409 | `AREA_PASTAGEM_DELETE_BLOCKED` |
| Sem processo | modelo e área saem | 204 e 200 |
| Outro cliente: listar, editar, cancelar, excluir | vazio / 404 | `[]` / `PROCESSO_AREA_NOT_FOUND` |
| Filtro por fazenda | só os da fazenda | só os da fazenda |
| `empresa_id` no corpo | 400 | 400 |

## 5. Resultados reais

**`npm run verify:all`** (local, com o backend e o banco de teste, commit `e932ca498`, antes de juntar a `main`):
**TODAS AS ETAPAS PASSARAM**, saída 0, 43 etapas PASS.

| Etapa | Resultado |
|---|---|
| gates (escopo, imports, segredos, sem referências externas, paridade app × site, tenancy, índices, deploy-migrations, grants…) | PASS |
| `test:gates` | 1194/1194 |
| `prisma:generate`, `gate:types`, `typecheck:backend`, `lint` | PASS |
| `test:backend` | 2630 testes: 2624 pass, 0 fail, 6 todo (já existentes) |
| `test:smoke` | 467 arquivos, 5422/5422 |
| `build`, `build:admin`, isolamento do admin nos bundles | PASS |

**Depois de juntar a `main` com a PR #552** (forragem, D-PROD-458, sem migration; conflito só em `DECISIONS.md` e
`CURRENT-STATE.md`), local:

- backend `processoAreaCadastro`, `modeloProcessoCadastro`, `permissoesR2Rotas`, `medicaoForragemNativo`: 52/52;
- smoke `processosArea`, `datasPrevistasProcessoAreaParidade`, `scope`, `mapaGeral`, `crescimentoCapacidadeD458`: 80/80;
- `gate:product-scope` e `gate:types`: PASS.

**CI da PR #553** (commit `629ea4722`): tudo verde. `verify:all` success; `verify:full` estático, backend 1–4/4 e smoke 1–2/2 success; `docs-fast` skipped (pulado por regra do próprio workflow).

## 6. Runbook da migration (EXPAND, antes do merge)

| Item | Valor |
|---|---|
| Migration | `20261212100000_processo_area` |
| Natureza | **EXPAND puro**: 2 tabelas novas `ProcessoArea` e `ProcessoAreaEtapa`, com RLS, índices tenant-first, 3 CHECKs e o índice único parcial. Nenhuma tabela antiga muda |
| SHA-256 pinado | `558ef3f0561da82072cd53191e10a9d82c19e9ca15f7715ba31a90b938e7b1ce` |
| Antes (produção, leitura de 2026-12-07) | banco `7692130048193495360`; **97** concluídas, 0 abertas; a última é `20261211100000_modelo_processo_cadastro` (checksum `4d5d92e4…`); 106 tabelas; as 2 tabelas ausentes; 0 modelos de processo; 108 áreas |
| Aplicada | **sim, em 2026-12-07**, com o GO escrito do proprietário ("go, pode aplicar e fazer o merge"). Caminho B, uma única transação; a guarda passou |
| Depois (leitura de 2026-12-07) | **98** concluídas, 0 abertas; a nova com o checksum `558ef3f0…`; **108** tabelas; RLS ligado e a política `maike_backend_all` nas 2 tabelas; `ProcessoArea_area_aberto_key` é parcial (`WHERE situacao = 'ABERTO'`); FKs: etapa → processo CASCADE, as outras 6 RESTRICT; 0 linhas nas 2 tabelas |

**Por que ANTES do merge:**

- O servidor novo conta processos ao excluir modelo e ao desativar área, e serve `/processos-area`. Sem a
  migration, essas coisas respondem 500.
- O servidor antigo não conhece as tabelas novas e não é afetado. Por isso **não há janela**.
- A hospedagem não aplica migrations (D-PROD-28).

**Passos:**

1. **Leituras antes:** 97 concluídas, 0 abertas; a `modelo_processo_cadastro` com o checksum acima; as 2 tabelas
   não existem. Qualquer desvio → **`RELEASE_BLOCKED`**.
2. **Aplicar, só com o GO escrito do proprietário.** Caminho B (o mesmo das fatias A e B): uma única execução
   `BEGIN … COMMIT` com:
   1. a guarda `DO $g$` (banco, 97/0, a anterior com o checksum, a nova ausente, as 2 tabelas ausentes);
   2. o `migration.sql` byte a byte;
   3. o `INSERT` em `_prisma_migrations` com o checksum pinado.
3. **Leituras depois:** 98 migrations, 0 abertas, checksum igual; 108 tabelas; as 2 com RLS ligado e a política
   `maike_backend_all`; o índice `ProcessoArea_area_aberto_key` parcial; FKs: etapa → processo `CASCADE`, as outras
   `RESTRICT`; 0 linhas.
4. **Merge:** depois do passo 3, com rebase na `main`, testes tocados de novo e CI verde.
5. **Reversão (não executada):** `DROP TABLE "ProcessoAreaEtapa"` e `DROP TABLE "ProcessoArea"`. Só os processos
   aplicados se perdem.

## 7. Decisão

**D-PROD-459**, em `DECISIONS.md`. `proxima-decisao` indicou 459: a D-PROD-458 é da PR #552 (forragem), mergeada antes.
Conferir de novo na hora do merge.

## 8. Teste manual para o proprietário (5 minutos)

1. Em **Modelos de Processo**, cadastre (ou confira) "Reforma completa de pastagem" com as 7 etapas (0, 15, 15, 15, 5, 0, 0).
   Em produção ainda não há nenhum modelo cadastrado.
2. Escolha a fazenda no topo e abra **Manejo → Processos**. A lista abre filtrada em "Aberto".
3. **Novo**: escolha o modelo, marque **um** pasto, início **05/01/2027**. Confira a lista das etapas: 05/01, 20/01,
   04/02, 19/02, 24/02, 24/02, 24/02; e "Área trabalhada (ha)" com o tamanho do pasto. Salve.
4. Na lista: Próxima etapa "Dessecação 05/01/2027" e Fim previsto 24/02/2027.
5. **Novo** de novo com o mesmo modelo: o pasto do passo 3 não aparece mais nas áreas (já tem processo aberto).
   Marque dois outros pastos: "Área trabalhada" some. Salve: 2 processos.
6. Abra o primeiro, **Editar**, mude o início para 10/01/2027: as datas andam 5 dias. Salve.
7. **Cancelar**: sem motivo não deixa; com motivo, a situação vira Cancelado e o filtro "Aberto" esconde o processo.
8. Tente excluir o modelo em Modelos de Processo: a mensagem manda inativar.
9. **Excluir** os processos de teste.
