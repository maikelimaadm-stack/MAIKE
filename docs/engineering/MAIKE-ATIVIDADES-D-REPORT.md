# MAIKE-ATIVIDADES-D — Lançar a etapa (apontamento do dia)

**FATIA D — Lançar a etapa · `claude/atividades-d-lancar-etapa` · PR #555**

O processo da fatia C era só planejamento. Agora cada etapa recebe o que foi FEITO, dia a dia. As etapas seguintes
são reprogramadas pelo que foi feito e pelo hoje da fazenda, e o processo se conclui sozinho. Decisão: **D-PROD-460**.

## 1. O que foi feito

**Banco** (`backend/prisma/schema.prisma`, migration `20261213100000_apontamento_atividade`)

- `ProcessoAreaEtapa` ganha 3 colunas, uma por comando, anuláveis e sem padrão:
  - `situacao`: PENDENTE, EM_ANDAMENTO, FEITA ou PULADA, conferida no serviço;
  - `data_conclusao`;
  - `motivo_pulo`.
- Tabela nova `ApontamentoAtividade` (o que foi feito num dia numa etapa):
  - campos: `empresa_id`, `processo_area_etapa_id`, `data` (data pura), `quantidade > 0` (CHECK), `medido_em`, `concluiu_etapa`, `observacao`, `usuario_id`, `usuario_nome`;
  - `cliente_id` e índices que começam por ele: `(cliente_id, processo_area_etapa_id, data)` e `(cliente_id, empresa_id)`;
  - RLS como nas tabelas novas;
  - FK para a etapa `RESTRICT`: é ela que impede excluir processo com apontamento.

**Servidor** (`backend/src/modules/processosArea/`)

- `apontamentoAtividadeService.js` (novo): `lancar`, `editarApontamento`, `excluirApontamento`, `reabrirEtapa`,
  `pularEtapa`, `desfazerPulo`.
  - Todos passam por `comandoNoProcesso`: trava o processo (`travarProcessoArea`, `FOR UPDATE`), lê, executa e chama `recalcularSituacoes`.
  - Na mesma transação, `recalcularSituacoes` acerta a situação e a data de conclusão de cada etapa e a situação do processo, e devolve o processo inteiro.
  - `validarApontamento` reúne as regras de data, quantidade, teto em ha e concluinte.
- `processoAreaService.js`:
  - `comoProcessoAreaPublico(registro, hoje)` agora devolve o andamento:
    - no processo: `hoje`, `atraso_dias`, `proxima_etapa` real, `fim_previsto`, `pode_editar_apontamentos`, `pode_excluir_apontamentos`;
    - em cada etapa: `situacao`, `data_conclusao`, `motivo_pulo`, `data_prevista`, `atraso_dias`, `feito_total`, `falta_ha`, `pode.{lancar, pular, reabrir, desfazer_pulo}` e os `apontamentos`.
  - `listar` usa o hoje de cada fazenda (`hojeNoFuso`).
  - `atualizar`, `cancelar` e `excluir` ganharam as regras novas (`exigirProcessoAberto`, `jaLancado`, `processoAreaDeleteBlocked`).
- `processoAreaRepository.js`:
  - as etapas vêm com a situação, a unidade do tipo e os apontamentos;
  - situação vazia vira PENDENTE (`comSituacaoDaEtapa`), e etapa nova nasce PENDENTE;
  - funções novas: `travarProcessoArea`, `buscarFusosDasEmpresas`, `buscarNomeDoUsuario`, `inserirApontamento`, `atualizarApontamentoPorId`, `excluirApontamentoPorId`, `atualizarEtapaPorId`, `contarApontamentosDoProcesso`.
- `processoAreaRoutes.js`: 6 rotas novas.
  - Cada uma recebe só os campos permitidos (`additionalProperties: false`): situação, empresa, usuário e unidade no corpo → 400.
  - Toda escrita devolve o processo inteiro.

  | Rota | Guarda |
  |---|---|
  | `POST /processos-area/:id/etapas/:etapaId/apontamentos` | criar |
  | `PATCH /processos-area/:id/apontamentos/:apontamentoId` | editar |
  | `DELETE /processos-area/:id/apontamentos/:apontamentoId` | excluir |
  | `POST /processos-area/:id/etapas/:etapaId/pular` | editar |
  | `POST /processos-area/:id/etapas/:etapaId/desfazer-pulo` | editar |
  | `POST /processos-area/:id/etapas/:etapaId/reabrir` | editar |

- Erros (`AppError.js`, `errorCodes.js`):
  - `PROCESSO_AREA_INVALIDO` ganhou as recusas da fatia D, com frases que dizem a etapa, quanto falta, o hoje e o início;
  - códigos novos: `PROCESSO_AREA_DELETE_BLOCKED` (409) e `APONTAMENTO_ATIVIDADE_NOT_FOUND` (404);
  - reabrir com outro processo aberto na área usa `PROCESSO_AREA_ABERTO_CONFLITO`, que diz qual processo.

**Datas** (função pura `andamentoDoProcesso` + `diasEntre`)

- Ficam em `backend/src/modules/processosArea/datasPrevistas.js` e na cópia `src/domain/atividades/datasPrevistasProcessoArea.js`. As duas são iguais, e o teste de paridade confere.
- Percorre as etapas na ordem, com uma referência que começa no início do processo:
  - prevista = referência + dias;
  - FEITA → a referência vira a data de conclusão;
  - PULADA → a referência não muda;
  - PENDENTE ou EM_ANDAMENTO → a referência vira a maior entre a prevista e hoje.
- Atraso = hoje − prevista, quando a prevista já passou.
- Próxima etapa = a primeira PENDENTE ou EM_ANDAMENTO.
- Fim previsto = a prevista da última etapa não pulada; processo CONCLUIDO mostra a maior data de conclusão.
- Nada disso é gravado.

**Tela** (motor Base1, dentro de Processos; componentes que já existiam)

- Lista (`TabelaProcessosArea.jsx`, `opcoesProcessoArea.js`, `ProcessosArea.jsx`):
  - "Próxima etapa" passa a ser a real;
  - coluna nova "Atraso";
  - filtro Situação com "Concluído" e filtro novo "Só atrasados".
- Consulta (`EtapasDoProcesso.jsx`, novo):
  - colunas Nº · Tipo de atividade · Situação · Data prevista · Feito em · Feito (soma / total com a unidade) · Atraso;
  - a próxima etapa destacada;
  - ações Lançar, Pular, Reabrir e Desfazer pulo, cada uma só quando o servidor diz `pode`;
  - os apontamentos debaixo de cada etapa, com editar e excluir.
- Diálogos (`DialogosEtapa.jsx`, novo):
  - Lançar/Editar:
    - Data: o hoje da fazenda;
    - Quanto fez: em ha, o que falta;
    - Terminou: já marcado quando a soma fecha a área;
    - Observação.
  - Pular pede o motivo; reabrir, desfazer pulo e excluir pedem confirmação.
  - A recusa do servidor aparece dentro do diálogo, com a etapa, quanto falta e qual processo.
- Celular: botões de 44 de altura abaixo de 1024 px; um toque em "Lançar <próxima etapa>" já abre o formulário.
- Só com internet. Nada no Mapa Geral nem no detalhe do pasto.
- Porta e serviço:
  - `processoAreaNativePort.js`, `tarefasApi.js`, `index.js` e `tarefaCadastroService.js` ganharam as 6 chamadas;
  - `ApiError.js` e `nativeHttpClient.js` ganharam os 2 códigos novos.

**Espelhos da migration:**
- `premergeMigrateLib.mjs`: a nova migration com o sha256 pinado;
- `preflightSchemaLib.mjs`;
- os testes de deploy;
- os ensaios de `scripts/dev`;
- `scripts/ops/sql-editor` 01–04 (109 tabelas);
- os testes de backend que contam migrations e tabelas;
- `helpers.mjs`: `apontamentoAtividade` antes de `processoAreaEtapa` na limpeza.

## 2. O que NÃO foi feito, e por quê

- **Produto, dose e estoque, máquina e horas, mão de obra:** são a fatia E.
- **Custo por pasto e por processo, e carência:** são a fatia F.
- **Processo e carência no Mapa Geral, e lançar sem internet:** são a fatia G.
- **Valor padrão `'PENDENTE'` na coluna `situacao`:** o pedido dizia "ficam PENDENTE pelo padrão da coluna". A regra EXPAND do deploy (`premergeMigrateLib`) recusa coluna NOT NULL com padrão, e também coluna anulável com padrão, em tabela que já existe. O mesmo resultado sai de outro jeito, sem backfill:
  - a coluna é anulável e sem padrão;
  - o servidor lê vazia como PENDENTE;
  - toda etapa nova nasce gravada com PENDENTE;
  - um teste força a situação vazia no banco e confere que a etapa aparece PENDENTE, recebe apontamento e pode ser pulada.
- **Mensagem do servidor "como está":** a tela mostra a frase do servidor, com a etapa, quanto falta e qual processo. O auxiliar que já existia (`fraseDoServidor`, o mesmo da fatia C) só põe a primeira letra em maiúscula e troca "; nada foi gravado" por ". Nada foi gravado.". O conteúdo não muda.
- **Fazenda sem fuso:** o lançamento recusa (`EMPRESA_FUSO_NAO_CONFIGURADO`, como o rebanho). Na lista, sem fuso não há "hoje": as datas não são empurradas e o atraso não aparece.

## 3. Esperado × obtido

Exemplo do proprietário: Reforma completa de pastagem, início 05/01/2027. Conferido pela função pura (smoke de
paridade) e pela API com o banco real (`backend/tests/apontamentoAtividade.test.mjs`, com o relógio de teste).

**Cenário 1** — a Dessecação terminou em 08/01/2027; hoje = 08/01/2027.

| Nº | Tipo de atividade | Situação | Esperado | Obtido |
|---|---|---|---|---|
| 1 | Dessecação | FEITA | feita em 08/01/2027 | feita em 08/01/2027 |
| 2 | Calagem | PENDENTE | prevista 23/01/2027 | 23/01/2027 |
| 3 | Gradagem pesada | PENDENTE | prevista 07/02/2027 | 07/02/2027 |
| 4 | Gradagem niveladora | PENDENTE | prevista 22/02/2027 | 22/02/2027 |
| 5 | Adubação | PENDENTE | prevista 27/02/2027 | 27/02/2027 |
| 6 | Semeadura de capim | PENDENTE | prevista 27/02/2027 | 27/02/2027 |
| 7 | Vedação do pasto | PENDENTE | prevista 27/02/2027 | 27/02/2027 |
| — | Próxima etapa | | Calagem em 23/01/2027 | Calagem em 23/01/2027 |
| — | Fim previsto | | 27/02/2027 | 27/02/2027 |
| — | Atraso | | nenhum | 0 |

**Cenário 2** — o mesmo processo, Calagem ainda não feita; hoje = 30/01/2027.

| Nº | Tipo de atividade | Situação | Esperado | Obtido |
|---|---|---|---|---|
| 2 | Calagem | PENDENTE | prevista 23/01/2027 · atrasada 7 dias | 23/01/2027 · 7 dias |
| 3 | Gradagem pesada | PENDENTE | prevista 14/02/2027 | 14/02/2027 |
| 4 | Gradagem niveladora | PENDENTE | prevista 01/03/2027 | 01/03/2027 |
| 5 | Adubação | PENDENTE | prevista 06/03/2027 | 06/03/2027 |
| 6 | Semeadura de capim | PENDENTE | prevista 06/03/2027 | 06/03/2027 |
| 7 | Vedação do pasto | PENDENTE | prevista 06/03/2027 | 06/03/2027 |
| — | Fim previsto | | 06/03/2027 | 06/03/2027 |

**Testes mínimos pedidos** (todos em `backend/tests/apontamentoAtividade.test.mjs`, 15 testes):

| Pedido | Obtido |
|---|---|
| 60 ha em 3 de 20: EM_ANDAMENTO, EM_ANDAMENTO, FEITA no 3º | ok |
| soma em ha acima da área recusa dizendo quanto falta | "etapa 2: a soma em ha passa da área trabalhada (60 ha): falta 20 ha" |
| data futura recusa; antes do início recusa | ok ("corrija a data de início do processo") |
| 2º concluinte recusa; concluinte com data menor recusa | ok |
| excluir o concluinte → EM_ANDAMENTO; o único → PENDENTE | ok |
| pular com apontamento / sem motivo recusa; desfazer → PENDENTE | ok |
| última etapa feita → CONCLUIDO e a área aceita processo novo | ok |
| todas puladas → continua ABERTO | ok |
| reabrir de CONCLUIDO com outro aberto na área recusa | ok (409, diz o processo e o início) |
| CANCELADO recusa tudo; excluir com apontamento → DELETE_BLOCKED | ok |
| editar: início depois do 1º apontamento / área abaixo do lançado recusam | ok |
| usuário e empresa da sessão/processo mesmo se o corpo mandar outro | ok (o corpo com esses campos → 400; gravado com os da sessão e do processo) |
| isolamento por cliente e por empresa | ok |
| etapas da fatia C aparecem PENDENTE | ok (inclusive com a situação vazia no banco) |

## 4. Resultado real dos testes e dos gates

**`verify:all` local** (commit `b687d16e9`, com o servidor e um PostgreSQL local; uma vez no fim):

| Etapa | Resultado |
|---|---|
| test:gates | PASS: 1197/1197 |
| api-boundary, no-secrets, sem-referencias-externas | PASS |
| prisma:generate, types, typecheck:backend, lint | PASS |
| test:backend | 2646 testes: 2639 pass, **1 fail**, 6 todo (explicado abaixo) |
| test:smoke | PASS: 468 arquivos, 5461/5461 |
| build, build:admin | PASS |

**A falha do backend local não é desta PR.**
- O teste é `estoqueP0ReconciliacaoR2.test.mjs` RX1 (estoque, que esta PR não toca). Ele mede quantas linhas de AuditLog uma chamada lê: "1361 linhas lidas (orçamento 250)".
- O banco local `maike_fd` já tinha sido usado por outras rodadas e guardava auditoria velha.
- O mesmo arquivo, num banco local novo (`maike_fg`, só com as migrations), passou 16/16, duas vezes seguidas.
- No CI, que sobe um banco limpo, todos os blocos de backend passaram.

**Testes tocados, rodados à parte:**
- backend, num banco limpo: `apontamentoAtividade` (15), `processoAreaCadastro` (13), `modeloProcessoCadastro`, `permissoesR2Rotas` (6 rotas novas) e os testes de migration e sql-editor tocados: 116/116;
- `scripts/tests/deploy/*`: 435/435;
- smoke `processosArea` 35/35 e `datasPrevistasProcessoAreaParidade` 14/14.

**Gates:** `gate:tenancy`, `gate:indices`, `gate:deploy-migrations`, `gate:supabase-public-grants`, `gate:modelobase1-pecuario`, `gate:sem-referencias-externas`, `gate:no-secrets`, `gate:product-scope`, `gate:import-integrity`, `gate:paridade-app-site`, `gate:types`: todos PASS.

**CI da PR #555** (commit `b687d16e9`): tudo verde. `verify:all` success; `verify:full` estático, backend 1–4/4 e smoke 1–2/2 success; `docs-fast` skipped (pulado por regra do próprio workflow). O vermelho que apareceu antes, no commit `b01972e4d`, foi a rodada cancelada pelo push seguinte (`full=cancelled`), não uma falha.

## 5. Runbook da migration (EXPAND, antes do merge)

| Item | Valor |
|---|---|
| Migration | `20261213100000_apontamento_atividade` |
| Natureza | **EXPAND puro**: 3 colunas anuláveis, sem padrão, em `ProcessoAreaEtapa` (uma por comando) e a tabela nova `ApontamentoAtividade` com CHECK, índices tenant-first e RLS. Nenhum DROP, RENAME, ALTER COLUMN ou DML |
| SHA-256 pinado | `6f510c33a771a20a0b24a99f1ff937fe7c1e70a4c5da538b16014fb7e07b29b7` |
| Antes (produção, leitura de 2026-12-08) | banco `7692130048193495360`; **98** concluídas, 0 abertas; a última é `20261212100000_processo_area` (checksum `558ef3f0…`); 108 tabelas; `ApontamentoAtividade` ausente; as 3 colunas ausentes; 0 processos e 0 etapas (nada a migrar) |
| Aplicada | **sim, em 2026-12-08**, antes do merge, com o GO escrito do proprietário ("Pode aplicar"). Guarda conferida; migration byte a byte; registro com o sha256 acima e 1 passo |
| Depois (produção, leitura de 2026-12-08) | **99** concluídas, 0 abertas; 109 tabelas; RLS ligado (sem FORCE) com a política `maike_backend_all` só para `maike_vercel`; `anon` sem leitura; as 3 colunas anuláveis e sem padrão; as 3 FKs RESTRICT e o CHECK da quantidade; 0 apontamentos |

**Por que ANTES do merge:**

- O servidor novo lê `situacao`, `data_conclusao` e `motivo_pulo` e a tabela de apontamentos em toda leitura de processo. Sem a migration, `/processos-area` responde 500.
- O servidor antigo não lê as colunas nem a tabela novas, então não é afetado. Por isso **não há janela**.
- A hospedagem não aplica migrations (D-PROD-28).

**Passos:**

1. **Leituras antes:** as do quadro acima. Qualquer desvio → **`RELEASE_BLOCKED`**.
2. **Aplicar, só com o GO escrito do proprietário.** Mesmo caminho das fatias A, B e C: uma única execução `BEGIN … COMMIT` com:
   1. a guarda `DO $g$`: banco certo; 98 concluídas e 0 abertas; a anterior com o checksum certo; a nova ainda não registrada; a tabela e as colunas ausentes;
   2. o `migration.sql` byte a byte;
   3. o `INSERT` em `_prisma_migrations` com o sha256 acima.
3. **Leituras depois:**
   - 99 concluídas, 0 abertas, a nova com o checksum;
   - 109 tabelas;
   - RLS e a política `maike_backend_all` em `ApontamentoAtividade`;
   - as 3 colunas anuláveis;
   - FK para a etapa RESTRICT;
   - 0 apontamentos.
4. **Merge** só depois disso, com o CI verde.

**Reversão (não executada):** `DROP TABLE "ApontamentoAtividade"` e `DROP COLUMN` das 3 colunas, com o servidor antigo no ar.

## 6. Passo a passo para o proprietário testar à mão

1. Manejo → **Processos**. Aplique "Reforma completa de pastagem" num pasto de 60 ha com início alguns dias atrás.
2. Abra o processo (consulta). A Dessecação aparece destacada como próxima. Toque **Lançar <Dessecação>**:
   - a data vem com hoje e "Quanto fez" com 60 ha;
   - "Terminou a etapa?" já vem marcado;
   - salve.
   A etapa fica **Feita** e as datas das seguintes mudam.
3. Na Calagem, lance **20 ha** sem marcar terminou → **Em andamento**, "Feito 20 / 60 ha".
4. Tente lançar **50 ha** na Calagem → a mensagem diz "falta 40 ha".
5. Tente lançar com **data de amanhã** → recusa.
6. **Pule** a Gradagem niveladora sem motivo → pede o motivo. Com motivo → **Pulada**. Depois, **Desfazer pulo** → Pendente.
7. Na lista, filtre **Só atrasados**. Um processo com etapa vencida mostra a coluna **Atraso** em dias.
8. Lance e termine todas as etapas, ou pule algumas e termine o resto. O processo vira **Concluído** e o pasto aceita outro processo.
9. Tente **excluir** um processo que tem apontamento → a mensagem pede para cancelar.
10. No celular, repita o passo 2: os botões são grandes e um toque abre o formulário.

## 7. Decisão

**D-PROD-460** em [`DECISIONS.md`](./DECISIONS.md). Missão ativa em [`CURRENT-STATE.md`](./CURRENT-STATE.md).
