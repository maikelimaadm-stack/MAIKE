# ETAPA 3C — Sai a fazenda sem ledger, o saldo e o nome do cabeçalho da entrada e o lote da tarefa · branch claude/rebanho-etapa3c-cabecalho · PR #503

Decisão: **D-PROD-413**. Base: [`REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md`](./REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md) (D-PROD-389; seção 1.4, o rótulo automático), [`REBANHO-ETAPA3B2-REPORT.md`](./REBANHO-ETAPA3B2-REPORT.md) (D-PROD-411, "Colunas que ficam, e por quê" e "Pendências"). Runbook: [`REBANHO-ETAPA3C-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3C-RUNBOOK-RELEASE.md). Também fecha a pendência da etapa 5 ([`REBANHO-ETAPA5-REPORT.md`](./REBANHO-ETAPA5-REPORT.md), D-PROD-412): as últimas leituras de `LancamentoTarefa.lote_id`/`lote_nome` saem do código e as duas colunas saem do banco na mesma migration.

> **Numeração:** a etapa 5 (PR #502) ficou com a D-PROD-412. Depois do merge da `main` (`6a550ca3`) nesta branch, `node scripts/dev/proxima-decisao.mjs` indicou D-PROD-413, que é esta; o marcador passa a D-PROD-414.

**A migration NÃO foi aplicada em produção.** Ela é aplicada logo antes do merge, com o GO escrito do proprietário, pelo runbook.

## O que mudou

### Regra

Toda fazenda está no ledger do rebanho (modelo pasto × categoria). Não existe mais fazenda "sem ledger" com o saldo guardado no cabeçalho da entrada de animais, nem ativação de fazenda antiga, nem cutover. O cabeçalho da entrada (`CADANIMAIS`) é só o cadastro: o que entrou está nas linhas (`CADANIMAISLINHA`) e o saldo está nos grupos (`PosicaoRebanho` e `PartidaRebanho`).

### Banco — migration CONTRACT `20261204100000_rebanho_cadanimais_cabecalho_contract`

Vigésima segunda entrada de `MIGRATIONS_CONTRACT_APROVADAS` (decisão `D-PROD-413`), formato de sempre, sem DROP TABLE e sem resto: a guarda pinada e as 19 instruções pinadas, nesta ordem.

| # | O quê |
|---|---|
| 1 | **Ativação das fazendas vazias**: toda fazenda que ainda não tem `RebanhoLedgerAtivacao` e não tem entrada nem grupo ganha a ativação (id `'ativacao_' || id`, modelo `pasto_categoria`, modo `entradas`, corte = hoje). Em produção, nenhuma (a FAZENDA KAIMAN I já está no ledger) |
| 2 | **Drop** da FK `CADANIMAIS_cliente_id_area_atual_id_fkey` |
| 3 | **Drop** dos índices `CADANIMAIS_cliente_id_area_atual_id_idx`, `CADANIMAIS_cliente_id_status_idx` e `CADANIMAIS_cliente_id_nome_idx` |
| 4 | **Drop** das 10 colunas de `CADANIMAIS`: `nome`, `quantidade_cabecas`, `categoria`, `categoria_manejo_id`, `categoria_manejo_nome`, `sexo`, `peso_medio_kg`, `area_atual_id`, `area_atual_nome`, `status` |
| 5 | **Drop** da FK `LancamentoTarefa_cliente_id_lote_id_fkey`, do índice `LancamentoTarefa_cliente_id_lote_id_idx` e das colunas `LancamentoTarefa.lote_id` e `lote_nome` |

Guarda (falha fechada; qualquer recusa desfaz tudo): as tabelas, as 10 colunas, a FK e os 3 índices existem, e as 2 colunas da tarefa com a FK e o índice delas; nenhuma função cita `"CADANIMAIS"`; trava `Empresa` (SHARE) e `RebanhoLedgerAtivacao`, `CADANIMAIS`, `CADANIMAISLINHA`, `PosicaoRebanho` e `LancamentoTarefa` (ACCESS EXCLUSIVE); **recusa** se alguma fazenda COM entrada ou grupo não tem a ativação, se alguma ativação não é `pasto_categoria`, se alguma entrada tem cabeças no cabeçalho e nenhuma linha (o que entrou se perderia) ou se alguma tarefa ainda cita uma entrada (`lote_id` não nulo; em produção, 0 de 9).

> **Diferença em relação ao pedido:** o pedido era abortar se existir qualquer fazenda sem a ativação. A guarda aborta para a fazenda **com** entrada ou grupo (a que teria o saldo no cabeçalho que sai) e **ativa** a fazenda vazia, que só existe em banco de teste (os ensaios das migrations antigas semeiam fazendas sem rebanho e aplicam todas as migrations posteriores). Em produção o efeito é o mesmo: a FAZENDA KAIMAN I já está ativada, o "Antes" do runbook confere 0 fazendas sem a ativação, e depois da migration toda fazenda está no ledger.

Pinagem:

| Item | Valor |
|---|---|
| SHA-256 do arquivo (`MIGRATIONS_APROVADAS`) | `7953afced1792d00879da9d9e7fa1b6009efbc2e06ba733913ad05c5ce960c2e` |
| SHA-256 da guarda (`guarda_sha256`) | `60dc50d91af154d66a8186b4c92667159c8ab29e9188220a782733d6dd729a90` |
| `drop` | nenhum |
| `literais_guarda` | `CADANIMAIS`, `CADANIMAISLINHA`, `Empresa`, `RebanhoLedgerAtivacao`, `PosicaoRebanho`, `LancamentoTarefa` |
| `alter_antigas` | 19 instruções (texto pinado) |

### O que sai do banco (lista para o proprietário aprovar)

1. `CADANIMAIS.quantidade_cabecas` — as cabeças "atuais" da entrada (sem uso: as cabeças estão nos grupos).
2. `CADANIMAIS.categoria`, `categoria_manejo_id`, `categoria_manejo_nome`, `sexo`, `peso_medio_kg` — a classificação e o peso "atuais" (os de quem entrou ficam nas linhas; os de hoje, nos grupos).
3. `CADANIMAIS.area_atual_id`, `area_atual_nome` e a FK `CADANIMAIS_cliente_id_area_atual_id_fkey` — o pasto "atual" (o de entrada fica; o de hoje, nos grupos).
4. `CADANIMAIS.status` — a situação da entrada (excluída continua marcada em `excluido_em`).
5. `CADANIMAIS.nome` — o nome digitado (o nome na tela é o rótulo automático; os antigos ficam na auditoria e nos documentos que os copiaram).
6. Os índices `CADANIMAIS_cliente_id_area_atual_id_idx`, `CADANIMAIS_cliente_id_status_idx`, `CADANIMAIS_cliente_id_nome_idx`.
7. `LancamentoTarefa.lote_id` e `lote_nome`, a FK `LancamentoTarefa_cliente_id_lote_id_fkey` e o índice `LancamentoTarefa_cliente_id_lote_id_idx` — a entrada citada pela tarefa (a tarefa cita só o grupo do pasto desde a etapa 5).

Nenhuma tabela sai. Resumo: **12 colunas** (10 em `CADANIMAIS`, 2 em `LancamentoTarefa`), **4 índices**, **2 FKs**, **0 tabelas**.

### Colunas que ficam, e por quê

| Coluna | Uso real hoje |
|---|---|
| `CADANIMAIS.numero_lote`, `motivo_entrada`, `area_entrada_id/nome` | o número, o tipo e o pasto da entrada (renomes do plano ficam para depois, ver abaixo) |
| `CADANIMAIS.setor_id/nome` | propagação do nome do setor e o cadastro |
| `CADANIMAIS.sistema_produtivo` | lido pela leitura dos grupos (o sistema da origem com mais cabeças) |
| `CADANIMAIS.valor_por_cabeca` | entrada antiga gravada sem a forma do preço |
| `CADANIMAIS.origem` | separa entrada de lote gerado por manejo (`origemDerivadaDeManejo`) |
| `CADANIMAIS.motivo_ajuste`, `motivo_outros` | do cadastro |
| `CADANIMAIS.identificador_*` | o identificador da chegada (vai para o grupo na entrada) |

### Código

| Onde | O quê |
|---|---|
| `backend/prisma/schema.prisma` | `EntradaAnimais` sem as 10 colunas, sem a relação `areaAtual` e sem os 3 índices; `AreaPastagem` sem `lotesAtual`. `prisma migrate diff` contra o banco migrado: vazio |
| `rebanhoLedgerService.js`, `rebanhoLedgerRoutes.js` | sai a ativação de fazenda antiga (`ativarLedger`, `ativarEmpresaNaTransacao`, saldo de abertura, reconstrução pelas entradas, linhagem legada) e a rota `POST /rebanho/ativacao`; entra `ativarEmpresaNova` (só a fazenda vazia, sem fato); `registrarEntradaSeAtivo` vira `registrarEntrada`, que recusa sem a ativação (409 `REBANHO_LEDGER_INATIVO`) |
| `empresaService.js` | a empresa nova nasce ativada (`ativarEmpresaNova`, na mesma transação) |
| `rebanhoLedgerManejos.js` | a guarda dos comandos do mapa recusa com `REBANHO_LEDGER_INATIVO` (sai `REBANHO_CUTOVER_PENDENTE`) |
| `loteService.js`, `loteRepository.js`, `loteRoutes.js`, `entradaDasLinhas.js` | a entrada não lê, não grava nem devolve o saldo do cabeçalho nem o nome; o registro lido traz o `rotulo` (e, só na leitura interna, o mesmo rótulo em `nome`, para a tarefa e a busca de vínculo legado); corpo antigo aceito (linha única, `area_atual_id` como área de entrada); PATCH com saldo → 409 `REBANHO_LEDGER_SALDO_SOMENTE_POR_EVENTO`; `nome` ignorado; `estado_esperado` aceito e ignorado; sai a recusa "várias categorias sem ledger" |
| `loteCorrecaoEntradaService.js` | grava só a linha, a data, o setor e a área da entrada; sem a ativação, a correção é bloqueada (`fazenda_sem_ledger`); `nome` ignorado |
| `loteExclusaoService.js`, `loteRepository.js` | sai a trava "há tarefa ligada a este lote" (a tarefa cita o grupo; quem a trava é a exclusão do grupo) |
| `src/domain/deleteRules.js`, `scripts/ops/seed-demo-tenant.mjs` | a regra de exclusão do app e a semente sem `LancamentoTarefa.lote_id`/`lote_nome` |
| `schema.prisma` (tarefa) | `LancamentoTarefa` sem `lote_id`, `lote_nome`, a relação `lote` e o índice; `EntradaAnimais` sem `lancamentos` |
| `src/services/suplementacaoService.js` | o rebanho do lançamento do cocho vem só dos grupos (sai a leitura das entradas `status = 'Ativo'`) |
| `loteExclusaoService.js` | o retrato sem saldo (entrada de hoje, auditoria nova) está "no estado da entrada"; a busca de vínculo legado por nome olha o rótulo e os nomes da auditoria |
| `rebanhoLedgerOrigemNascimento.js` | a origem NASCIMENTO nasce sem nome nem saldo no cabeçalho |
| `rebanhoLedgerPastoCategoria.js`, `rebanhoLedgerIdentificador.js` | o rótulo da origem é calculado (`rotuloDaOrigem`), não lido de `nome`; a entrada usa só `area_entrada_id` |
| `areaPastagemRepository.js` (`gadoPorArea`) | a ocupação do pasto vem só dos grupos |
| `ledgerPecuarioRepositorioPg.js` | o retrato da entrada sem a situação e a classificação atuais |
| `assistenteFerramentas.js`, `assistenteAcoes.js` | o rebanho do assistente vem só dos grupos; sai o filtro `status` da lista de entradas |
| `propagationRules.js`, `syncEntityReferencesService.js` | a entrada deixa de ser origem de propagação de nome (`ORIGENS.Lote`) e de área atual |
| `errorCodes.js` | saem `REBANHO_CUTOVER_PENDENTE`, `ENTRADA_VARIAS_CATEGORIAS_SEM_LEDGER`, `REBANHO_ATIVACAO_ENTRADAS_COM_HISTORICO`, `REBANHO_ATIVACAO_CORTE_ANTERIOR_AO_HISTORICO`, `REBANHO_ATIVACAO_LOTE_SEM_AREA`; entra `REBANHO_ATIVACAO_EMPRESA_NAO_VAZIA` |
| `scripts/ops` | saem `cutover-rebanho.mjs`, `cutoverRebanhoLib.mjs`, `reset-rebanho-empresa-teste.mjs` e `resetRebanhoEmpresaTesteLib.mjs`; os seeds (`seed-demo-tenant.mjs`, `seed-demo-lotes-mapa.mjs`) sem nome nem saldo |
| `scripts/dev/e2e-*` | as fazendas dos e2e nascem ativadas; a entrada sem nome nem saldo |
| `scripts/deploy/premergeMigrateLib.mjs` | a entrada CONTRACT D-PROD-413 e o manifesto |
| `scripts/gates/gate-rebanho-ssot.mjs` | regra nova `P413-SEM-FAZENDA-SEM-LEDGER` (inclui: `LancamentoTarefa` sem `lote_id`/`lote_nome`) |
| App: `mapaCacheService.js` | o mapa lê só os grupos (sai a leitura das entradas `status = 'Ativo'`) |
| App: `DetalhesLote.jsx`, `manejoRebanhoService.js` | sai a mensagem "cutover pendente" e o formulário antigo de renomear lote (`RenomearLoteForm.jsx`, apagado) |
| App: `FormularioLote.jsx` (revisão da PR) | a categoria, a categoria de manejo e o peso do formulário vêm sempre da entrada (linhas), também quando o formulário já abre em correção; antes a correção salvaria `categoria: null` e `peso_entrada_kg: null` (teste em `r1CorrecaoEntradaLote.test.jsx`) |
| App: `FormularioLote.jsx`, `TabelaLotes.jsx`, `CadastroLotes.jsx`, `campoEngine.js`, `correcaoEntrada.js`, `saldoLote.js`, `loteCadastroService.js` | sem a chave "Ativo" e sem a coluna "Status" na entrada; o sexo da entrada é o da primeira linha; o PATCH não leva situação nem nome; sem a sincronização do nome e sem o estado esperado do saldo; o "estado divergente" do cabeçalho saiu |
| App: `linhasDaEntrada.js`, `filtroTela.js`, `FormularioMovimentacaoLote.jsx` | saem a mensagem "várias categorias sem ledger", o filtro `status` do assistente e a leitura morta das entradas `Ativo` |

### Renames de coluna (não feitos nesta missão) — o impacto

| Rename do plano | API | App | Fila do aparelho (offline) | Documentos guardados |
|---|---|---|---|---|
| `numero_lote` → `numero_entrada` | o campo da resposta da entrada e das origens dos grupos (`numero_entrada` já existe nas origens) e o corpo da correção; a unique `[cliente_id, numero_lote]` | a coluna "Nº da entrada", a busca, o rótulo, o histórico | a entrada criada sem internet não leva o número (o servidor numera): sem impacto | `AuditLog` da entidade `Lote` e documentos de outros módulos que copiaram `numero_lote` (só leitura histórica) |
| `motivo_entrada` → `tipo` | corpo da criação, da edição e da correção; o filtro do assistente (`motivo`) | o formulário (lista de tipos), a coluna "Motivo", o rótulo | itens antigos na fila com `motivo_entrada`: o servidor teria de aceitar os dois nomes por uma janela | a auditoria e o evento ENTRADA (`dados`) guardam o nome antigo |
| `area_entrada_*` → `area_destino_*` | corpo da criação e da correção; a resposta; a propagação do nome da área (`DEPENDENTES_NOME_AREA`) | o formulário, a coluna "Área Entrada", o mapa (pasto da chegada) | itens antigos na fila com `area_entrada_id`: o mesmo cuidado acima | a auditoria guarda o nome antigo |

Mudariam o contrato da API, o app e a fila do aparelho sem ganho no banco; ficam para uma missão própria, com a janela de compatibilidade.

## Conferência da GARANTIA

- **Totais de cabeças idênticos:** o saldo vem das posições e das partidas, que a migration não toca (prova CAB-05: o retrato de entradas, linhas, grupos, partidas, pesos e eventos é idêntico antes e depois, 83 cabeças nos grupos; o cabeçalho dizia outro número, que era valor morto). Em produção, 99 grupos e **4.329** cabeças antes e depois (runbook §3 e §5).
- **O que entrou não se perde:** a guarda recusa entrada com cabeças no cabeçalho e sem linha (prova CAB-03).
- **Só sai o que é cadastro morto:** a guarda recusa fazenda com rebanho e sem a ativação (prova CAB-02) e função que cite a tabela (prova CAB-04).
- **Tarefa:** a guarda recusa tarefa que ainda cite uma entrada (prova CAB-04b); a tarefa no grupo fica igual (o retrato de CAB-05 inclui as tarefas).
- **Falha fechada:** qualquer recusa desfaz tudo (CAB-02 a CAB-04: o banco fica idêntico e a migration volta a pender).
- **Toda fazenda no ledger:** a empresa nova nasce ativada; a fazenda vazia sem a ativação é ativada pela migration (CAB-05); o servidor recusa a entrada e os manejos sem a ativação.

## Como o peão usa

Nada muda no mapa nem nos manejos. Na "Entrada de animais" some a chave "Ativo" do formulário e a coluna "Status" da lista (a entrada não tem situação; os animais estão nos grupos do mapa). O nome da entrada continua sendo o rótulo automático ("Compra · Faz. Boa Vista · 10/08/2026"). No mapa, o "Editar Informação" é sempre o do grupo (o formulário antigo de renomear lote saiu).

## Sem internet

Nada muda: os comandos do rebanho continuam só online (D-PROD-389). A fila antiga que ainda mande uma entrada no formato antigo (sem `linhas`, com `nome`, `status` e `area_atual_id`) é aceita: vira uma linha, o nome e a situação são ignorados e a área atual vale como área de entrada.

## Testes novos e resultado do verify:all

Testes novos ou mudados nesta etapa:

- `backend/tests/rebanhoCadanimaisCabecalhoContractMigration.test.mjs` (PostgreSQL real, banco próprio): CAB-01 partida (89 migrations); CAB-02 fazenda com rebanho sem a ativação → recusa; CAB-03 entrada com cabeças e sem linha → recusa; CAB-04 função que cita a tabela → recusa; **CAB-04b tarefa com `lote_id` → recusa**; CAB-05 GREEN (as 12 colunas, os 4 índices e as 2 FKs saem; entradas, linhas, grupos, partidas, pesos, eventos e tarefas iguais; 83 cabeças; `migrate diff` vazio); CAB-06 2ª execução sem mudança.
- `scripts/tests/deploy/premerge-migrate.test.mjs` (B55a–c): o contrato pinado (checksum, guarda, 19 instruções), as recusas fora do contrato e a ordem de produção (89 concluídas → a única pendente é esta).
- `scripts/tests/gates/rebanho-ssot.test.mjs`: provas da regra `P413-SEM-FAZENDA-SEM-LEDGER` (criação da empresa sem ativar, saldo de volta no cabeçalho, `lote_id` de volta na tarefa).
- Ajustados ao cabeçalho sem saldo e à tarefa sem lote: `referenciasSincronizarIntegrada` (a entrada não é mais origem → 400; a falha no meio agora prova com o setor), `loteExclusaoCancelados`, `rebanhoEtapa5Modulos`, `g4AreaPropagacaoOcupacao`, `rebanhoModeloNovoComandos`, `estoquePecuarioLedgerTransacional`, `patrimonioSimplificaMigration` (impressão digital sem as colunas da tarefa), os testes do editor SQL e da inicialização do tenant; no app, `penteFinoOffline` e `cadastroLotesEntrada`.

`npm run verify:all` (com `FRONTEND_ORIGINS=http://localhost:5173`, PostgreSQL 16 local), rodado em partes por causa dos reinícios do container:

| Parte | Resultado |
|---|---|
| todas as etapas menos `test:backend` e `test:smoke` (gates, testes dos gates, tipos, lint, build, build do admin) | **PASS** |
| `test:backend`, em 8 partes (`TEST_BACKEND_SHARD=1/8` … `8/8`, 205 arquivos) | **PASS** — 2.485 testes, 0 falhas |
| `test:smoke` | **PASS** — 419 arquivos, 4.896 testes |

Observação: numa primeira rodada, `estoqueP0ReconciliacaoR2` (RX1, orçamento de leitura do `AuditLog`) falhou num banco local reaproveitado por muitas rodadas (o plano do PostgreSQL mudou com as estatísticas acumuladas); com o banco recriado, passa. O teste não toca o que esta etapa mudou.

## Pendências

- ~~Aplicar a migration em produção pelo runbook, com o GO escrito do proprietário, logo antes do merge.~~ Feito em 2026-12-02; números de antes e depois no "Registro" do runbook: **4.329 = 4.329** cabeças.
- ~~Renames de coluna da entrada (`numero_entrada`, `tipo`, `area_destino_*`), com a janela de compatibilidade da fila do aparelho (tabela acima).~~ Feito na etapa 3D (D-PROD-415, [`REBANHO-ETAPA3D-REPORT.md`](./REBANHO-ETAPA3D-REPORT.md)).
- (Resolvido na revisão da PR) O rateio antigo do consumo do cocho (`calcularConsumoLotesPonderadoPorTempo`), para linhas antigas só com `lote_id`, não pondera mais sem as cabeças da entrada: devolve lista vazia e o fechamento usa as cabeças gravadas na linha (`cabecas_na_area`), em vez de gravar consumo zero (teste `tests/smoke/rebanhoEtapa3cFechamentoLegado.test.js`).
- ~~O POST genérico `/movimentacoes-mapa` e `/movimentacoes-pecuaria` ainda aceita o fato material numa fazenda sem a ativação (`rebanhoLedgerGuardaGenerica.js`). Depois desta migration nenhuma fazenda fica sem a ativação, então esse caminho não acontece mais em produção; tirá-lo do código muda os testes de outros módulos que usam o POST genérico e fica para a etapa 5.~~ Feito nas sobras 3C/5 (D-PROD-416, [`REBANHO-SOBRAS-REPORT.md`](./REBANHO-SOBRAS-REPORT.md)): sem a ativação → 409 `REBANHO_LEDGER_INATIVO`.
- ~~A capacidade `rebanho-ledger-cutover-r6` do `/health` continua (marca a versão do servidor; o script que a lia saiu).~~ Saiu nas sobras 3C/5 (D-PROD-416): nada a lia.
