ETAPA 1 — Levantamento e decisão escrita · branch `claude/rebanho-etapa1-levantamento` · PR (número no título da PR)

# Rebanho por PASTO × CATEGORIA, com a ORIGEM guardada por trás — plano (D-PROD-389)

**Data:** 2026-11-30 · **Missão:** REBANHO POR PASTO × CATEGORIA (5 etapas, uma PR por etapa) · **Esta etapa:** só levantamento e plano, sem código de produto e sem migration.

## Situação (2026-12-02)

**A missão terminou**, menos o modo sem internet, que é missão própria (abaixo). Fechamento: [`REBANHO-MISSAO-FECHAMENTO-REPORT.md`](./REBANHO-MISSAO-FECHAMENTO-REPORT.md). O plano abaixo fica como foi escrito em 2026-11-30; as mudanças pedidas pelo proprietário no caminho estão nas decisões de cada etapa.

Datas de produção: dia (UTC) do merge na `main`, que publica o servidor e o site; nas etapas com banco, a migration foi aplicada logo antes do merge, pelo runbook.

| Etapa | PR | Decisão | Em produção | Relatório |
|---|---|---|---|---|
| 1 — plano | #480 | D-PROD-389 | não se aplica (só documento) | este plano |
| 2 — entrada de animais | #486 | D-PROD-396 | sim, 2026-11-30 (EXPAND) | [relatório](./REBANHO-ENTRADA-ANIMAIS-ETAPA2-REPORT.md) · [runbook](./REBANHO-ENTRADA-ANIMAIS-RUNBOOK-RELEASE.md) |
| 3A — modelo novo | #488 | D-PROD-400 | sim, 2026-12-01 (EXPAND) | [relatório](./REBANHO-ETAPA3A-REPORT.md) · [desenho](./REBANHO-ETAPA3A-DESENHO.md) · [runbook](./REBANHO-ETAPA3A-RUNBOOK-RELEASE.md) |
| 4 — movimentações | #490 | D-PROD-403 | sim, 2026-12-01 | [relatório](./REBANHO-ETAPA4-REPORT.md) |
| Simulação para o administrador | #492 | D-PROD-404 | sim, 2026-12-01 | [relatório](./REBANHO-SIMULACAO-ADMIN-REPORT.md) |
| Ativação para o administrador | #494 e #495 (ajuste da tela) | D-PROD-406 | sim, 2026-12-01 | [relatório](./REBANHO-ATIVACAO-ADMIN-REPORT.md) |
| FAZENDA KAIMAN I ativada; botão removido | #496 | D-PROD-407 | sim, 2026-12-01 | [relatório](./REBANHO-ATIVACAO-KAIMAN-REPORT.md) |
| 3B-1 — o modelo antigo sai do código | #498 | D-PROD-410 | sim, 2026-12-01 | [relatório](./REBANHO-ETAPA3B1-REPORT.md) |
| 3B-2 — `CADANIMAIS` (CONTRACT) | #500 (registro #501) | D-PROD-411 | sim, 2026-12-01 | [relatório](./REBANHO-ETAPA3B2-REPORT.md) · [runbook](./REBANHO-ETAPA3B2-RUNBOOK-RELEASE.md) |
| 5 — outros módulos | #502 | D-PROD-412 | sim, 2026-12-02 | [relatório](./REBANHO-ETAPA5-REPORT.md) |
| 3C — saldo e nome do cabeçalho (CONTRACT) | #503 (registro #504) | D-PROD-413 | sim, 2026-12-02 | [relatório](./REBANHO-ETAPA3C-REPORT.md) · [runbook](./REBANHO-ETAPA3C-RUNBOOK-RELEASE.md) |
| Sobras das etapas 3C e 5 | #507 | D-PROD-416 | sim, 2026-12-02 | [relatório](./REBANHO-SOBRAS-REPORT.md) |
| 3D — nomes das colunas da entrada (CONTRACT) | #506 (registro #509) | D-PROD-415 | sim, 2026-12-02 | [relatório](./REBANHO-ETAPA3D-REPORT.md) · [runbook](./REBANHO-ETAPA3D-RUNBOOK-RELEASE.md) |

**Fica para a missão do modo sem internet** (seção 5; nada começado):
- tipos `rebanho.*` na fila única do aparelho (`rebanho.entrada`, `rebanho.transferencia`, `rebanho.baixa`, `rebanho.nascimento`, `rebanho.pesagem`, `rebanho.categoria`, `rebanho.identificador`); hoje os comandos do rebanho são só online;
- fila `cocho.lancamento` na `versao: 2` (pendência da etapa 5);
- fim da janela de compatibilidade dos nomes da entrada: saem `backend/src/modules/lotes/nomesDaEntrada.js`, `src/domain/rebanho/nomesDaEntrada.js` e a regra `P415-NOMES-DA-ENTRADA` do gate (etapa 3D);
- subir `nativoMinimo` em `app-version.json` acima da primeira versão do app que usa os nomes novos (é o que fecha a janela).

Levantamento feito por quatro frentes em paralelo:
- **A:** o motor do rebanho;
- **B:** os comandos e as telas;
- **C:** quem cita lote ou posição;
- **D:** offline e celular.

Os caminhos citados são do repositório em `origin/main` `d57ed9fbb`.

> **Numeração.** O prompt cita a D-PROD-385 como a última registrada. Na `main` a D-PROD-386 já está registrada; a D-PROD-387 está reservada pela PR #478 e a D-PROD-388 pela PR #479. `node scripts/dev/proxima-decisao.mjs` indicou **D-PROD-389**.

---

## 0. O que o levantamento achou e que muda o tamanho da missão

| # | Achado | Consequência |
|---|---|---|
| 1 | **Hoje nenhum comando do rebanho funciona sem internet.** O app recusa com `MANEJO_REBANHO_OFFLINE` (`src/services/manejoRebanhoService.js:4-5, 56, 159`; `docs/engineering/OFFLINE-INVENTARIO.md:61-63`). A fila única (`src/lib/offline/sincronizacao/motorDeSincronizacao.js`) só tem tipos de cocho e depósito (`tiposDeEnvio.js:10-18`). | A regra 6 ("tudo funciona sem internet") vira **trabalho novo**: tipos de envio do rebanho na fila única nas etapas 2 (entrada) e 4 (movimentações). Não é só manter algo que já existe. |
| 2 | **A origem já faz parte da identidade da posição.** `chave_identidade = [origem ?? lote_entrada_id, categoria, sexo, categoria_manejo_id]`, por área (`backend/src/modules/rebanhoLedger/rebanhoLedgerNucleo.js:116-118`; `@@unique([cliente_id, empresa_id, area_id, chave_identidade])` em `schema.prisma` PosicaoRebanho). | É exatamente isso que cria várias linhas "Pasto 4 · Garrote" e que faz a junção existir. Tirar a origem da chave é o centro da etapa 3. |
| 3 | **A partida não tem origem.** `PartidaRebanho` só tem `evento_id`, `posicao_id`, `data_operacional` e `delta` (schema 2299-2318). A origem vive só na posição (`lote_entrada_id`, `linhagem`). | A coluna nova `origem_id` vai na partida (etapa 3). O saldo por origem passa a ser a soma das partidas. |
| 4 | **O financeiro não toca o gado.** Todo `lote_id` do financeiro e do estoque é o `EstoqueLoteNota` (insumo): `OperacaoFinanceiraConsumoLote` (schema 2654-2667), `MovimentacaoEstoque.lotes_consumidos[]`. A compra de gado está gravada no próprio `Lote` (1032-1042). | Na etapa 5, o financeiro só ganha o vínculo novo **compra → conta a pagar** (etapa 2). Não há nada a migrar. |
| 5 | **O ponto único de tradução posição → lote** é `backend/src/shared/lotes/loteVivo.js:70-86` (`resolverPosicoesNosDocumentos`). Ele grava `posicao_id` e troca `lote_id` por `p.lote_entrada_id`, e é usado por sanidade, manejo técnico, suplementação, movimentações e tarefas. | É por ele que passa a etapa 5. Com várias origens numa posição, `p.lote_entrada_id` deixa de existir. |
| 6 | **Inconsistências que já existem e "congelam" com o ledger ativo:**<br>• `TarefasMapaPanel.jsx:87` compara a entrada com a posição;<br>• o fechamento do cocho usa o `Lote` (`consumoUtils.jsx:125`, `suplementacaoService.js:273-287`);<br>• `DetalhesBebedouro.jsx:189` usa `Lote.area_atual_id`. | Corrigir na etapa 5 (estão na lista). |
| 7 | **Cache e fila sem versão de formato:**<br>• `mapa_lotes` (`mapaCacheService.js:104-110`);<br>• resposta guardada de `/rebanho/posicoes` (`respostasOffline.js`);<br>• fila antiga `entity_queue` com `Lote` criado offline (`loteNativePort.js:162-171`);<br>• `cocho.lancamento` v1 leva `lote_id` (`FormularioLancamentoSuplementacao.jsx:657`). | Plano do item 6 (offline): endpoint e chave de cache novos para o formato novo, `versao: 2` com `migrar` nos tipos que mudam, e o servidor aceitando a forma antiga por uma janela documentada. |
| 8 | **Quem ainda escolhe uma posição concreta:**<br>• Pesagem "Por Lote" (`FormularioPesagem.jsx:165-180`);<br>• Junção (`DetalhesLote.jsx:694-765`);<br>• a rota `POST /movimentacoes-mapa/comandos/manejo-lote` (`lote_id` obrigatório, **sem uso no frontend**);<br>• "Editar informação" da posição. | Pesagem passa a ser por pasto × categoria. A junção sai. A rota `manejo-lote` sai (é código morto). "Editar informação" vira o identificador (etapa 4). |

---

## 1. O modelo de dados novo

### 1.1 Origem = ENTRADA DE ANIMAIS (a tabela `Lote` de hoje, renomeada)

A origem é a entrada de animais da etapa 2, e não se cria outra tabela de origem. Para os ids continuarem valendo (`LancamentoTarefa.lote_id`, `RegistroAnexo(entidade='Lote')`, `dados.lote_id` dos documentos, `PosicaoRebanho.lote_entrada_id`), **a tabela `Lote` é renomeada, não recriada**: `ALTER TABLE "Lote" RENAME TO "EntradaAnimais"`, mantendo `id`.

**`EntradaAnimais` (cabeçalho)**: uma linha por entrada. A entrada é a origem.

| Coluna | Tipo | Observação |
|---|---|---|
| `id`, `cliente_id`, `empresa_id` | já existem | ids mantidos |
| `numero_entrada` | VarChar(32) | renomeada de `numero_lote` (mesmo valor, mesma unique `[cliente_id, numero_entrada]`) |
| `tipo` | VarChar(32) | renomeada de `motivo_entrada`: `COMPRA`, `SALDO_INICIAL`, `TRANSFERENCIA_EMPRESA`, `AJUSTE`, `NASCIMENTO` (este só criado pelo manejo) |
| `data_entrada` | Date | já existe |
| `area_destino_id`, `area_destino_nome` | VarChar | renomeadas de `area_entrada_*` |
| `identificador_nome/sigla/cor` | já existem | identificador da chegada (opcional) |
| `observacoes` | já existe | |
| `fornecedor_id/nome`, `cidade_origem`, `estado_origem`, `nota_fiscal`, `chave_nfe`, `numero_gta` | já existem | compra |
| `peso_origem_total_kg`, `peso_chegada_total_kg` | Decimal(14,4)? **novas** | quebra de peso = calculada, não gravada |
| `preco_forma` | VarChar(16)? **nova** | `por_cabeca` \| `por_arroba` \| `por_kg` \| `total` |
| `preco_valor` | Decimal(14,2)? **nova** | o valor digitado na forma escolhida |
| `valor_total_compra` | já existe | |
| `valor_frete` | já existe | |
| `valor_comissao`, `valor_outras_despesas` | Decimal(14,2)? **novas** | |
| `divisor_arroba` | Decimal(6,2) default 30 **nova** | configurável |
| `operacao_financeira_id` | VarChar(64)? **nova** | conta a pagar gerada (FK para `OperacaoFinanceira`, quando a empresa usa o financeiro) |
| `nascimento_evento_id` | VarChar(64)? **nova** | só na origem `NASCIMENTO`: o `EventoRebanho` que a criou |
| `excluido_em`, `excluido_por_usuario_id`, `campos_personalizados`, `createdAt`, `updatedAt` | já existem | |

**Saem do cabeçalho**, porque vão para a linha ou já estavam congelados com o ledger ativo (banco limpo):
- `nome`, porque o usuário não digita mais e o rótulo é calculado (ver 1.4);
- `quantidade_cabecas`, `quantidade_entrada`, `categoria`, `categoria_entrada`, `categoria_manejo_*`, `categoria_manejo_entrada_*`, `sexo`, `peso_medio_kg`, `peso_entrada_kg`, `idade_media_meses`, `raca_predominante`, `area_atual_*`, `status`, `valor_por_cabeca` (calculado), `origem` (texto livre, que vira `cidade_origem`/`estado_origem`), `motivo_ajuste` e `motivo_outros` (que vão para `observacoes`), `setor_*` (derivado da área) e `sistema_produtivo` (vai para a linha).
- **A remoção física só acontece na etapa 3**, depois da migração conferida. Na etapa 2 as colunas velhas ainda alimentam a migração e o modelo atual das empresas não ativadas (garantia).

**`EntradaAnimaisLinha` (nova)**: uma linha por categoria.

| Coluna | Tipo |
|---|---|
| `id`, `cliente_id`, `empresa_id`, `entrada_id` (FK `[cliente_id, empresa_id, entrada_id]`) | |
| `ordem` | Int |
| `categoria` | VarChar(128) |
| `sexo` | VarChar(32) (vem da categoria) |
| `categoria_manejo_id`, `categoria_manejo_nome` | VarChar? |
| `cabecas` | Int, CHECK > 0 |
| `peso_medio_kg` | Decimal(14,4)?, CHECK > 0 (peso de chegada) |
| `peso_origem_medio_kg` | Decimal(14,4)? |
| `raca` | VarChar(128)? |
| `idade_media_meses` | Int? |
| `sistema_produtivo` | VarChar(32)? |

- Índices: `[cliente_id, empresa_id, entrada_id]` e unique `[cliente_id, entrada_id, ordem]`.
- Lote existente: vira **uma** linha com a categoria, o sexo, a categoria de manejo, a quantidade de entrada, o peso de entrada, a raça e a idade que ele já tem (etapa 2, item 4).

### 1.2 Posição = PASTO × CATEGORIA (etapa 3)

`PosicaoRebanho`:

- **Identidade nova:** `chave_identidade = JSON [categoria normalizada, sexo normalizado, categoria_manejo_id, identificador normalizado]` por `area_id`. A **origem sai da chave**.
- **Saem:** `lote_entrada_id` (com o índice dele), `linhagem` (vira o resumo por origem, calculado das partidas; ver 1.3), `nome` (calculado como "Pasto · Categoria (· Identificador)"), `numero_lote`.
- **Entra:** `identificador_desde Date?`, para o aviso de 30 dias.
- **Ficam:** `area_id`, `categoria`, `categoria_manejo_id/nome`, `sexo`, `peso_medio_kg`, `quantidade_cabecas`, `identificador_nome/sigla/cor`.
- **Identificador normalizado:** `upper(trim(identificador_sigla))` e, sem sigla, `upper(trim(identificador_nome))`; vazio = sem identificador. *Ponto para o proprietário confirmar (seção 7).*

### 1.3 Partida com ORIGEM (etapa 3)

`PartidaRebanho` ganha:
- `origem_id VarChar(64)`, NOT NULL depois da migração, com FK `[cliente_id, empresa_id, origem_id]` → `EntradaAnimais`;
- o índice `[cliente_id, posicao_id, origem_id, data_operacional]`.

Regras:
- **Saldo da posição** = Σ `delta` das partidas ativas (como hoje).
- **Saldo por origem** = Σ `delta` das partidas ativas da posição com aquela origem.
- **Validação nova:** o saldo histórico por (posição, origem) nunca pode ficar negativo. Isso entra junto com o `primeirosSaldosNegativos` de hoje, que é uma window SUM por dia com `PARTITION BY posicao_id, origem_id` além da de hoje.
- **`linhagem` sai:** o que ela mostrava ("de onde vieram") passa a ser `origens[]` = saldo por origem na data, calculado na leitura (`GET /rebanho/posicoes`).

`PesoRebanho` continua **por posição** (sem origem):
- O peso é do grupo no pasto; peso ponderado e projetado pela curva continuam como estão (`pesoProjetado.js`).
- O custo por origem usa o peso da entrada (linha), não o peso corrente.

`EventoRebanho` ganha os campos novos da etapa 4 dentro de `dados`: altura do capim na saída e na entrada, e escore corporal. São opcionais e ficam no JSON que já existe.

### 1.4 Rótulo automático da entrada (sem nome)

O rótulo é calculado, não gravado: `"{Tipo} · {Fornecedor ou cidade/UF} · {dd/mm/aaaa}"`.
- Exemplo: "Compra · Faz. Boa Vista · 10/08/2026".
- Sem fornecedor nem cidade: "{Tipo} · Nº {numero_entrada} · {data}".

O número da entrada continua visível.

### 1.5 Ativação do modelo novo por empresa

`RebanhoLedgerAtivacao` ganha:
- `modelo VarChar(24) default 'por_origem'` (o de hoje), com `'pasto_categoria'` sendo o novo;
- `modelo_ativado_em DateTime?` e `modelo_ativado_por_usuario_id VarChar(64)?`.

Empresa com `por_origem` segue **idêntica** ao código de hoje (garantia). Empresa nova nasce em `pasto_categoria` depois que a etapa 3 estiver estável.

### 1.6 Tabela de rastreio da migração (etapa 3)

`RebanhoPosicaoMigrada` (`cliente_id`, `empresa_id`, `posicao_antiga_id`, `posicao_nova_id`, `origem_id`, `migrado_em`):
- guarda o caminho de volta e os ids antigos citados em documentos JSON (`dados.posicao_id`);
- não é coluna dormente: é o registro de que a migração aconteceu e é lido pela volta e pela leitura de documentos antigos (etapa 5).

---

## 2. Regra do PROPORCIONAL e do arredondamento

Quando uma saída ou movimentação tira **Q** cabeças de uma posição **sem escolher a origem**:

1. Para cada origem *i* com saldo `s_i > 0` na data do fato, a cota exata é `Q × s_i ÷ S`, com `S = Σ s_i`.
2. Cada origem recebe `floor(cota_i)`.
3. As cabeças que sobram, `R = Q − Σ floor`, vão **uma a uma** para as origens com maior parte fracionária (método dos maiores restos).
4. **Desempate:** primeiro a origem de **data de entrada mais antiga**; depois o menor `numero_entrada`; depois o menor `id`. É determinístico e sai igual no servidor, no celular e num reprocessamento.
5. Nenhuma origem recebe mais do que o próprio saldo, o que é garantido porque `floor(cota_i) ≤ s_i` e o resto só vai para quem tem fração > 0. A soma fecha exata em Q.
6. **Saída escolhendo a origem** (abate, venda, morte): tira só da origem escolhida. Se ela não tiver saldo, o erro é tipado, `REBANHO_ORIGEM_SEM_SALDO`.

Exemplo: 100 cabeças da compra A, 50 da compra B e 1 nascimento. Tirar 10:
- cotas 6,62 / 3,31 / 0,066;
- floors 6 / 3 / 0, com resto 1;
- o resto vai para A (fração 0,62).
- Resultado: **7 / 3 / 0**.

A função é pura, tem a mesma implementação no servidor e no `src/domain/rebanho/` e é testada com casos-limite (uma origem só, todas iguais, Q = S, saldo 1).

---

## 3. Quem cita lote ou posição e o que muda (lista completa)

| Módulo | Tabela.coluna (hoje) | Aponta para | Arquivos | No modelo novo | Etapa |
|---|---|---|---|---|---|
| Cadastro | `Lote` (inteiro) | a entrada | `backend/src/modules/lotes/*`, `src/pages/CadastroLotes.jsx`, `FormularioLote.jsx`, `TabelaLotes.jsx` | vira `EntradaAnimais` + linhas; tela "Entrada de animais" (mesma tela adaptada) | 2 |
| Motor | `PosicaoRebanho.lote_entrada_id/linhagem/nome/numero_lote/chave_identidade` | origem dentro da posição | `rebanhoLedgerNucleo.js:116-226`, `rebanhoLedgerService.js:136-339`, `rebanhoLedgerManejos.js` | chave sem origem; colunas saem; `origens[]` calculado | 3 |
| Motor | `PartidaRebanho` | posição | idem | + `origem_id` | 3 |
| Ativação | `RebanhoLedgerAtivacao` | empresa | `rebanhoLedgerService.js:136-289`, `empresaService.js:187` | + `modelo` | 3 |
| Junção | `EventoRebanho.tipo='JUNCAO'`, comando, rota, telas | — | `manejoJuncaoComandoService.js`, `juncaoConstantes.js`, `movimentacaoMapaRoutes.js:10-11, 162-183, 252-256`, `rebanhoLedgerManejos.js:340-423`, `DetalhesLote.jsx:113-116, 562-591, 635-663, 694-765`, `domain/lotes/manejoRebanho.js:105-117, 193-200`, `lib/mapaGeralPermissions.js:23, 69, 103`, `errorCodes.js:693-708`, gate `gate-rebanho-ssot.mjs` e os testes listados em 3.1 | **sai** (código, rota, permissão `juntar_lotes`, testes). O **histórico antigo continua legível** (`historicoDoPasto.js:359-415`, `HistoricoMovimentacoes.jsx:88`). A migration nova tira `JUNCAO` do CHECK só para fatos novos, mantendo os cancelados e antigos válidos | 4 |
| Manejo por lote | `POST /movimentacoes-mapa/comandos/manejo-lote` | posição | `manejoMapaComandoService.js`, `movimentacaoMapaRoutes.js:240` | **sai** (sem uso no frontend) | 4 |
| Pesagem | linhas com `lote_id` (posição) | posição | `FormularioPesagem.jsx:165-180`, `manejoRebanho.js:64-89`, `rebanhoLedgerManejos.js:263-280` | por pasto × categoria (+ identificador) | 4 |
| Tarefas | `LancamentoTarefa.posicao_id` (FK), `lote_id` (FK Lote), `lote_nome` | posição + origem | `lancamentoTarefaService.js:202-215`, `TarefasMapaPanel.jsx:87, 223`, `FormularioTarefaMapa.jsx:217` | `posicao_id` → posição nova (remapeada pela `RebanhoPosicaoMigrada`); `lote_id`/`lote_nome` **saem** (banco limpo; a origem se lê das partidas); corrigir o filtro da linha 87 | 5 |
| Suplementação | `SuplementacaoLote.dados.{posicao_id, lote_id, lote_nome}` | posição + origem | `suplementacaoEventoComandoService.js:46-126`, `suplementacaoLoteService.js:102-148`, cancelamento `:217-408`, `FormularioLancamentoSuplementacao.jsx:648-680`, `consumoUtils.jsx`, `timeWeightedAllocation.jsx`, `suplementacaoService.js:273-368` | chave = posição nova; `origens[]` como retrato. O fechamento passa a usar o saldo do ledger por posição em vez do `Lote` congelado. O tipo da fila `cocho.lancamento` vai para `versao: 2` com `migrar` | 5 |
| Sanidade | `AplicacaoMedicamento.dados`, `EventoSanitario.dados` (`lote_id`, `posicao_id`) | origem + posição | `aplicacaoMedicamentoService.js:33-72`, `eventoSanitarioService.js:33-72`, `HistoricoMovimentacoes.jsx:294-331` | posição nova + `origens[]` com cabeças (rastreio sanitário por procedência) | 5 |
| Manejo técnico | `ManejoTecnicoRebanho.dados` | origem + posição | `manejoTecnicoRebanhoService.js:33-72` | posição nova | 5 |
| Movimentos (docs) | `MovimentacaoMapa/Pecuaria.dados.{lote_id, linhas[].*_posicao_id, efeitos[]}` | posição + origem | `movimentacaoMapaService.js`, `loteExclusaoService.js:68-101`, `rebanhoLedgerExclusao.js:58`, `mapaGeralDerivados.js:242-313` | posição nova nas linhas; a origem fica na partida, não no documento | 4/5 |
| Tradução posição→lote | `loteVivo.js:70-86` | origem | chamado por 7 serviços (sanidade, manejo técnico, suplementação, movimentações) | `resolverPosicoesNosDocumentos` passa a gravar `posicao_id` + `origens[]`; `exigirLotesNaoExcluidos` vira "origens não excluídas" | 5 |
| Exclusão do cadastro | `loteExclusaoService.js:36-128` | origem | — | bloqueia por `PartidaRebanho.origem_id` e por `origens[]` nos documentos | 2/3 |
| Correção de entrada | `loteCorrecaoEntradaService.js:20-28` | origem | — | corrige a linha da entrada; a regra "uma posição da linhagem" vira "partidas da origem" | 3 |
| Bebedouro | `Bebedouro.pasto_id` | área | `DetalhesBebedouro.jsx:136-189` | nada no banco; "lotes atendidos" passa a vir das posições do pasto | 5 |
| Anexos | `RegistroAnexo(entidade='Lote')` | origem | `registroAnexoService.js:37-48` | `entidade='EntradaAnimais'` (migration troca o texto; mesmo id) | 2 |
| Mapa | `GET /rebanho/posicoes` → `comoPosicaoPublica` | posição + origem | `rebanhoLedgerNucleo.js:131-160`, `mapaCacheService.js:104-110`, `MapaGeral.jsx:526-636`, `itensDoMapaGeral.js:38-82` | o contrato por posição continua; `lote_entrada_id`/`origem`/`numero_lote`/`data_entrada` viram `origens[]`; `nome` calculado. **Tela e editor do mapa não mudam** (o ícone por faixa já escolhe um por pasto) | 3/5 |
| Assistente | `PartidaRebanho.posicao_id` | posição | `assistenteFerramentas.js:465-486` | nada | — |
| Área | `PosicaoRebanho.area_id` | posição | `areaPastagemRepository.js:165-200` | nada | — |
| Financeiro | `OperacaoFinanceiraConsumoLote` etc. | `EstoqueLoteNota` (insumo) | — | nada; só o vínculo novo compra→conta a pagar | 2 |
| Estoque | `MovimentacaoEstoque.lote_vinculado_*` (legado, sem gravação) | — | `estoqueConsultaService.js:619` | nada nesta missão | — |

### 3.1 Testes que citam junção (serão reescritos ou removidos na etapa 4)

**Backend:**
- `r2eR5ComandosLedgerConvertidos`, `r2eR1ManejosLedger`;
- `certificacaoManejosExclusoes`, `r2eR2Fechamento`, `r2eR4ContratoTresResponsabilidades`;
- `exclusaoMovimentacaoLedger`, `r2eR5CancelamentoLedger`, `loteExclusaoCancelados`;
- `permissoesAutorizacao`, `posicaoEditarInformacao`, `r2eP1LedgerRebanho`, `dProd122IntegridadeTemporal`, `r2eR5CutoverSemLegado`.

**Smoke:**
- `r2bManejoRebanho`, `r2eLedgerRebanho`, `historicoDoPasto`, `historicoMovimentacoes`;
- `iconesManejo`, `exclusaoMovimentacao`, `atualizacaoAposManejo`, `cadastroMapaMotor`;
- `detalhesLoteCutoverPendente`, `editarInformacaoPosicao`, `mudancasCadastrosD345`.

---

## 4. Plano da migração (etapa 3) com a conferência da GARANTIA

### 4.1 O que a migração faz, por empresa

1. **Mapa de origem de cada posição antiga.**
   - `lote_entrada_id` → a entrada.
   - `origem='nascimento'` sem entrada → cria uma `EntradaAnimais` do tipo `NASCIMENTO` para cada evento de nascimento que criou a posição (`nascimento_evento_id`).
   - `legado:<id>` e `nascimento-legado:<id>` → a entrada `<id>` do cadastro, ou uma `NASCIMENTO` com o id do movimento legado no `nascimento_evento_id`. A regra exata está em `origemDaPosicao` (`rebanhoLedgerNucleo.js:121-128`).
2. **Agrupar** as posições antigas pela identidade nova (área, categoria, sexo, categoria de manejo, identificador) e criar uma posição nova por grupo.
3. **Reapontar as partidas:** `posicao_id` antigo → novo, e `origem_id` = a origem de cada cabeça, **reconstruída** antes (achado da revisão da PR #480). `delta`, `data_operacional`, `evento_id` e `ativa` **não mudam**, cancelados incluídos.
   - **Junção já feita entre origens diferentes:** hoje a junção põe as cabeças de B na posição principal A sem mudar a origem de A, e a contribuição de B fica só na `linhagem` de A (`juncaoNoLedger`, `rebanhoLedgerManejos.js:350-423`). Dar a todas as partidas de A a origem de A transformaria "10 de A + 10 de B" em "20 de A".
   - **Regra da reconstrução:** a partida `+q` da junção em A recebe a origem da posição de onde as cabeças saíram (B). Uma linha `contribuicao_juncao` da `linhagem` vira uma partida por origem, com a quantidade dela. Os movimentos **depois** da junção que tiram de A (morte, transferência, mudança de categoria) são repartidos entre as origens de A naquele dia pela regra do proporcional da seção 2, e a partida de destino de uma transferência leva as mesmas origens.
   - A soma por origem, assim reconstruída, é conferida contra a `linhagem`: a quantidade de cada contribuição e as cabeças da entrada original.
4. **Peso:** grava na nova o **peso ponderado** pelos saldos (mesma regra de `combinarPesos`; peso desconhecido continua desconhecido) em **todo dia em que muda o peso OU o saldo** de alguma posição antiga do grupo. Isso também vale para mudança de saldo sem pesagem (achado da revisão da PR #480):
   - Exemplo: 10 cabeças a 200 kg + 10 a 400 kg = 300 kg. A morte de 5 da primeira muda a média para 333,3333 kg sem nenhuma pesagem.
   - **Cancelamento:** a reconstrução usa só partidas e pesos **ativos** e é refeita na hora da ativação. Um cancelamento posterior no modelo novo reprojeta pelo motor como hoje (`validarEReprojetar`).
   - As observações originais ficam guardadas na tabela de rastreio para a volta.
5. **Reapontar referências:** `LancamentoTarefa.posicao_id` e os `dados.posicao_id` dos documentos (via `RebanhoPosicaoMigrada` na leitura). Os documentos antigos **não são reescritos** (são prova histórica).
6. **Marcar** `RebanhoLedgerAtivacao.modelo = 'pasto_categoria'`.

### 4.2 Conferência (antes de gravar e depois de gravar, na mesma transação)

Para cada empresa, a conferência compara o modelo antigo com o novo calculado:

| Corte | Número conferido |
|---|---|
| empresa | Σ cabeças no fim de **cada dia** do histórico (da primeira partida até hoje) |
| pasto | idem, por `area_id` |
| categoria | idem, por (categoria, sexo, categoria de manejo) |
| pasto × categoria | idem |
| origem | idem, por origem (posições antigas da origem × partidas novas com `origem_id`) |
| peso | peso médio ponderado por pasto × categoria em **cada dia em que muda o peso ou o saldo** de qualquer posição do grupo, não só nos dias com pesagem (tolerância 0,0001 kg, da `Decimal(14,4)`) |
| origem com junção | soma por origem reconstruída × `linhagem` (contribuições da junção) e × cabeças da entrada original; nenhuma origem negativa em dia nenhum |
| eventos | contagem de eventos ativos e cancelados por tipo e data (não podem mudar) |
| entradas | `EntradaAnimais` × `Lote`: número, data, área, categoria, cabeças, peso, valores, fornecedor, NF, GTA (etapa 2) |

- **Simulação:** `POST /rebanho/modelo-novo/simulacao?empresa_id=` (admin) roda tudo numa transação com ROLLBACK e devolve o relatório: totais antes e depois e a lista de diferenças com pasto, categoria, origem e dia.
- **Ativação:** `POST /rebanho/modelo-novo/ativacao` roda a mesma conta, confere de novo dentro da transação e **só grava se a lista de diferenças estiver vazia**. Com qualquer diferença: 409 `REBANHO_MIGRACAO_DIVERGENTE`, com o relatório.
- **Teste obrigatório:** a soma por dia fecha igual antes e depois, em base de teste com casos reais: junção já feita, nascimento, mudança de categoria, transferência ida e volta, cancelados e peso desconhecido.

### 4.3 Caminho de volta (documentado e testado na etapa 3)

`POST /rebanho/modelo-novo/volta`:
- recria as posições antigas a partir de (posição nova, `origem_id`);
- usa os ids guardados em `RebanhoPosicaoMigrada`;
- devolve as observações de peso guardadas;
- volta `modelo = 'por_origem'`;
- passa pela mesma conferência.

Fatos lançados **depois** da ativação também voltam, porque cada partida tem origem e a posição antiga é (área, origem, categoria, sexo, categoria de manejo). Proporcionais feitos no modelo novo continuam corretos na volta.

**Limite documentado:** um identificador posto no modelo novo, que não existe no antigo, se perde na volta (vira o identificador da entrada).

### 4.4 Modos de abertura

`saldo_abertura` e `entradas` continuam valendo para empresas ainda não ativadas no ledger. No modelo novo:
- o saldo de abertura cria uma `EntradaAnimais` do tipo `SALDO_INICIAL` com uma linha por categoria;
- o modo `entradas` usa as entradas cadastradas.

---

## 5. Sem internet (regra 6) — **adiado pelo proprietário para depois da etapa 5**

> 2026-11-30: "sem internet ainda ok, offline é depois". Nas etapas 2 a 5 os comandos ficam online, como os do rebanho já são hoje (`MANEJO_REBANHO_OFFLINE`). O plano abaixo fica guardado para a missão do offline.


Hoje os comandos do rebanho são só online (achado 1). Plano:

- **Tipos novos na fila única** (`motorDeSincronizacao.js`), cada um com `tipo`, `versao: 1`, `recursos: [area:<id>]` e `enviar` chamando o comando com o `operation_id` nascido no aparelho:
  - etapa 2: `rebanho.entrada` (entrada com linhas, compra);
  - etapa 4: `rebanho.transferencia`, `rebanho.baixa`, `rebanho.nascimento`, `rebanho.pesagem`, `rebanho.categoria`, `rebanho.identificador`.
- **Ordem:** `recursos` por pasto garante a ordem dos fatos do mesmo pasto. A transferência tem dois recursos (origem e destino).
- **Saldo no celular:** o formulário confere contra o saldo em cache somado aos pendentes da fila (como o mapa já faz em `mapaCacheService.js:186-193`).
- **Conflito no servidor** (saldo mudou por outro aparelho): o item fica em "atenção" com mensagem simples ("o pasto 4 tem só 38 garrotes agora"). O `reajustar` remonta com o saldo real e o mesmo `operation_id`, e **o próprio peão** confirma no celular. Nada depende do escritório.
- **Formato novo no celular:**
  - a leitura das posições do modelo novo usa a rota nova `GET /rebanho/posicoes?modelo=2`, com chave de cache nova, porque o cache antigo não tem versão;
  - o `mapa_lotes` ganha `formato: 2`, e formato diferente é descartado e relido.
- **App antigo:**
  - o servidor aceita a forma antiga dos comandos de empresas ativadas por uma janela de transição (o corpo antigo com `posicao_id` é traduzido para a posição nova pela tabela de rastreio);
  - `/lotes` (POST/PATCH da fila antiga) é aceito e convertido em entrada de uma linha;
  - a janela termina quando a versão mínima do app (cabeçalho novo `X-Maike-App`, que hoje não existe) passar da versão da etapa 4. A data fica documentada.
- **Idempotência:** o `migrar` da `versao: 2` é aplicado antes da primeira tentativa. Item já tentado com o corpo antigo é aceito pelo servidor na forma antiga (mesmo fingerprint).

---

## 6. Riscos

| Risco | Mitigação |
|---|---|
| Migração com número diferente em alguma empresa | simulação obrigatória; ativação só com zero diferença; ativação por empresa; volta testada |
| Peso ponderado diferente por arredondamento | conferência com tolerância de 0,0001 kg; peso desconhecido continua desconhecido (regra de `combinarPesos`) |
| Origem "nascimento" sem entrada (legado) | criar entradas `NASCIMENTO` por evento; conferência por origem |
| Documentos antigos (JSON) citam a posição antiga | não reescrever; ler pela `RebanhoPosicaoMigrada` |
| Celular offline com app antigo e fila antiga | janela de transição no servidor; cabeçalho de versão do app; tipos com `versao` e `migrar` |
| Fingerprint × `migrar` (IDEMPOTENCY_CONFLICT) | `migrar` antes da 1ª tentativa; servidor reconhece a forma antiga pelo mesmo `tipo_operacao` |
| Offline do rebanho é trabalho novo | entra nas etapas 2 e 4 (aumenta o tamanho delas) |
| Remover a junção quebra o histórico | leitura do histórico antigo mantida; só o comando sai |
| Fechamento de cocho já hoje lê o `Lote` congelado | corrigido na etapa 5 com o saldo do ledger |
| `numero_lote` / `nome` em relatórios e telas | não mexer em relatórios (regra da missão); telas mostram "Pasto · Categoria" e o rótulo da entrada |

---

## 7. Confirmações do proprietário (2026-11-30)

As regras do repositório (`docs/constitution/08-REGRAS-DE-IA.md` §4) pedem parada quando há ambiguidade que muda o schema. O proprietário respondeu em telas de escolha:

| # | Pergunta | Resposta | O que vale no plano |
|---|---|---|---|
| 1 | Nome da tabela da entrada | "O banco poderia ser renomeado para **CADANIMAIS**, e no menu seria **Entrada de animais**, e na tela também" | tabela física **`CADANIMAIS`** (`ALTER TABLE "Lote" RENAME TO "CADANIMAIS"`, mesmos ids), como a `CADCATEGORIA` (D-PROD-187). Model Prisma `EntradaAnimais` com `@@map("CADANIMAIS")`. As linhas ficam na tabela física `CADANIMAISLINHA` (model `EntradaAnimaisLinha`). Menu e tela: **"Entrada de animais"**. Rota `/entradas-animais` |
| 2 | Campo do identificador | **a sigla** | identidade da posição usa `upper(trim(identificador_sigla))` e, sem sigla, `upper(trim(identificador_nome))` |
| 3 | Desempate do proporcional | **compra mais antiga** | maiores restos; desempate pela entrada mais antiga, depois `numero_entrada`, depois `id` (seção 2) |
| 4 | `nome` da entrada | **sai de vez** | sem coluna `nome`; rótulo automático calculado (1.4); a observação continua |
| 5 | Sem internet | primeiro "incluir nas etapas 2 e 4"; depois (2026-11-30): **"sem internet ainda, offline é depois"** | as etapas 2 a 5 ficam **online** (como os comandos do rebanho já são hoje); os tipos `rebanho.*` na fila única (seção 5) viram **missão própria depois da etapa 5**. O formato novo já nasce pronto para isso: `operation_id` vindo do cliente e comandos idempotentes |
| 6 | Tarefas | **só o grupo do pasto** | `LancamentoTarefa.lote_id` e `lote_nome` saem; tarefa só em `posicao_id` (etapa 5) |

Nas seções 1 a 6, onde está escrito `EntradaAnimais` e `EntradaAnimaisLinha`, os nomes físicos são `CADANIMAIS` e `CADANIMAISLINHA`.

---

## 8. Ajustes nas etapas 2 a 5 (vindos do levantamento)

- **Etapa 2:** (o tipo `rebanho.entrada` da fila única fica para a missão do offline) a troca de `RegistroAnexo(entidade='Lote')` e a aceitação de `/lotes` antigo. A remoção física das colunas velhas do `Lote` fica para a etapa 3.
- **Etapa 3:** inclui `RebanhoPosicaoMigrada`, as rotas de simulação, ativação e volta, e as entradas `NASCIMENTO` para nascimentos legados.
- **Etapa 4:** remove também a rota morta `manejo-lote` (os tipos offline das movimentações ficam para a missão do offline).
- **Etapa 5:** inclui corrigir as três inconsistências que já existem (tarefas, fechamento do cocho, bebedouro).

---

## 9. Relatório da etapa

ETAPA 1 — Levantamento e decisão escrita · branch `claude/rebanho-etapa1-levantamento` · PR (número no título)

- **O que mudou:**

  | Onde | O quê |
  |---|---|
  | `docs/engineering/REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md` | este plano |
  | `DECISIONS.md` | D-PROD-389 |
  | `CURRENT-STATE.md` | missão ativa |

- **Conferência da garantia:** não se aplica (sem dado migrado nesta etapa); o método está na seção 4.2.
- **Como o peão usa:** nada muda nesta etapa.
- **Sem internet:** nada muda nesta etapa; o plano está na seção 5.
- **Testes:** nenhum teste novo (só documento); `npm run verify:all` na PR.
- **Pendências para a etapa 2:** nenhuma; as seis confirmações da seção 7 foram dadas.
