# ETAPA 3D — Os nomes do plano nas colunas da entrada de animais, com compatibilidade · branch claude/rebanho-etapa3d-renomes · PR #506

Decisão: **D-PROD-415**. Base: [`REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md`](./REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md) (D-PROD-389; seção 1.1, os renames), [`REBANHO-ETAPA3C-REPORT.md`](./REBANHO-ETAPA3C-REPORT.md) (D-PROD-413, "Renames de coluna (não feitos nesta missão) — o impacto"). Runbook: [`REBANHO-ETAPA3D-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3D-RUNBOOK-RELEASE.md).

> **Numeração:** o marcador da `main` é D-PROD-414, reservado pela PR #505; `node scripts/dev/proxima-decisao.mjs` indicou D-PROD-415, que é esta. O marcador passou a D-PROD-416; a PR #507 (sobras das etapas 3C e 5, D-PROD-416) entrou na `main` antes, as duas entradas ficam e o marcador fica em D-PROD-417.

**A migration NÃO foi aplicada em produção.** Ela é aplicada logo antes do merge, com o GO escrito do proprietário, pelo runbook.

## O que mudou

### Regra

As colunas da entrada de animais têm os nomes do plano. O banco, o servidor e o app web usam só os nomes novos:

| Antes | Depois |
|---|---|
| `numero_lote` | `numero_entrada` (a unique continua `[cliente_id, numero_entrada]`) |
| `motivo_entrada` | `tipo` |
| `area_entrada_id` | `area_destino_id` |
| `area_entrada_nome` | `area_destino_nome` |

O app antigo em campo e os itens que já estão na fila do celular continuam funcionando: a API da entrada aceita e devolve os nomes antigos durante uma janela (abaixo).

### Banco — migration CONTRACT `20261205100000_rebanho_cadanimais_renomes_contract`

Vigésima terceira entrada de `MIGRATIONS_CONTRACT_APROVADAS` (decisão `D-PROD-415`), formato de sempre, sem DROP e sem resto: a guarda pinada e as 6 instruções pinadas, nesta ordem.

| # | O quê |
|---|---|
| 1 | `ALTER TABLE "CADANIMAIS" RENAME COLUMN "numero_lote" TO "numero_entrada"` |
| 2 | `ALTER TABLE "CADANIMAIS" RENAME COLUMN "motivo_entrada" TO "tipo"` |
| 3 | `ALTER TABLE "CADANIMAIS" RENAME COLUMN "area_entrada_id" TO "area_destino_id"` |
| 4 | `ALTER TABLE "CADANIMAIS" RENAME COLUMN "area_entrada_nome" TO "area_destino_nome"` |
| 5 | `ALTER INDEX "CADANIMAIS_cliente_id_numero_lote_key" RENAME TO "CADANIMAIS_cliente_id_numero_entrada_key"` (a mesma unique) |
| 6 | `ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "CADANIMAIS_cliente_id_area_entrada_id_fkey" TO "CADANIMAIS_cliente_id_area_destino_id_fkey"` (a mesma ligação com a área) |

Os nomes novos do índice e da FK seguem a regra do Prisma (`tabela_colunas_key` / `tabela_colunas_fkey`); com eles, o `prisma migrate diff` do banco migrado contra o schema do repositório é vazio. Nenhum outro índice, CHECK ou ligação da tabela cita as colunas renomeadas (conferido no banco local depois de todas as migrations: só a unique do número e a FK da área).

Guarda (falha fechada; qualquer recusa desfaz tudo): a tabela existe; as 4 colunas de nome antigo existem e nenhuma das 4 de nome novo existe; o índice único e a FK existem com o nome antigo e o nome novo está livre; nenhuma função cita `"CADANIMAIS"` (o texto dela citaria a coluna antiga); trava a tabela. Visão e regra acompanham o RENAME sozinhas no PostgreSQL.

Pinagem:

| Item | Valor |
|---|---|
| SHA-256 do arquivo (`MIGRATIONS_APROVADAS`) | `87fae5a710d21d02ba916644ff2941f1af150074ea4ff528192a4a048c722185` |
| SHA-256 da guarda (`guarda_sha256`) | `2ce27b4205ea46248b4a4e38204005104a3929d9739eb0c16df28050930b3a8c` |
| `drop` | nenhum |
| `literais_guarda` | `CADANIMAIS` |
| `alter_antigas` | 6 instruções (texto pinado) |

O descritor do classificador mostra só os 2 nomes renomeados (`nomes_renomeados`: o índice e a FK); os 4 `RENAME COLUMN` estão no texto pinado (`alter_antigas`) e no runbook.

**Nada é apagado e nenhum valor muda.** Resumo: **4 colunas, 1 índice e 1 FK renomeados; 0 colunas, 0 índices, 0 FKs e 0 tabelas apagados.**

### Janela de compatibilidade (API `/lotes`)

| Onde | O que o servidor faz |
|---|---|
| Corpo de `POST /lotes` e `PATCH /lotes/:id` | aceita `motivo_entrada` e `area_entrada_id` (nomes antigos) e os troca por `tipo` e `area_destino_id` ANTES da validação (`comNomesNovos`, em `preValidation` e também no serviço). Os dois nomes com o mesmo valor: aceito; com valores diferentes: 400 `REQUEST_VALIDATION_FAILED` (`reason: nome_antigo_e_novo_divergentes`) e nada gravado |
| `campos` de `POST /lotes/:id/correcao-entrada` | o mesmo (`campos.motivo_entrada`, `campos.area_entrada_id`). A impressão digital da idempotência usa as chaves antigas, na mesma ordem: a correção gravada antes da release e repetida depois (resposta perdida) continua sendo a MESMA operação |
| Respostas da entrada (criação, edição, correção, leitura por id, lista, `/lotes/mudancas`) | trazem os nomes novos e, logo depois de cada um, o nome antigo com o mesmo valor (`comEspelhoDosNomesAntigos`): `numero_lote`, `motivo_entrada`, `area_entrada_id`, `area_entrada_nome` |
| Elegibilidade da correção | a lista `campos` traz os nomes novos e os antigos |
| `numero_lote` / `area_entrada_nome` no corpo | nunca foram aceitos (o servidor numera; o nome vem da área) e continuam não sendo — nada muda para o app antigo |

**Como a janela termina:** quando a missão do modo sem internet subir a versão mínima do app (`nativoMinimo` em `app-version.json`) acima da primeira versão que já usa os nomes novos, o app antigo é bloqueado e a fila dele deixa de chegar. Nessa missão (ou numa própria, com decisão) saem `backend/src/modules/lotes/nomesDaEntrada.js` (a troca e o espelho), as pontes do aparelho em `src/domain/rebanho/nomesDaEntrada.js` e a regra do espelho do gate (`P415-NOMES-DA-ENTRADA`). Nada no banco muda nesse dia.

### Documentos guardados

Documentos JSON já gravados que citam os nomes antigos **não são migrados**: a auditoria da entrada (`AuditLog`, entidade `Lote`), os eventos e os documentos de outros módulos. Quem os lê aceita os dois nomes: o retrato antigo da auditoria na exclusão (`noEstadoDeEntrada` lê `area_entrada_id`), a auditoria do livro pecuário (`auditarLedgerPecuarioLib.mjs`: `area_destino_id` ou `area_entrada_id`). A auditoria gravada a partir de agora tem os dois nomes (ela grava a forma pública, com o espelho).

### Código

| Onde | O quê |
|---|---|
| `backend/prisma/schema.prisma` | `EntradaAnimais` com `numero_entrada`, `tipo`, `area_destino_id/nome`, a unique `[cliente_id, numero_entrada]` e a relação `areaDestino` (`AreaPastagem.entradasDestino`) |
| `backend/src/modules/lotes/nomesDaEntrada.js` (novo) | a troca do corpo, o espelho da resposta e as chaves antigas da impressão digital — a janela inteira num arquivo só |
| `loteRoutes.js`, `loteService.js`, `loteCorrecaoEntradaService.js`, `loteRepository.js`, `entradaDasLinhas.js`, `compraDaEntrada.js`, `contaAPagarDaEntrada.js`, `loteExclusaoService.js` | os nomes novos; a troca antes da validação (`preValidation`) e no serviço; o espelho em `comoLotePublico` |
| `rebanhoLedgerLeituraModeloNovo.js`, `rebanhoLedgerPastoCategoria.js`, `rebanhoLedgerIdentificador.js`, `rebanhoLedgerOrigem.js`, `rebanhoLedgerOrigemNascimento.js`, `rebanhoLedgerRetratos.js` | as leituras do rebanho que juntam a entrada usam as colunas novas (as origens dos grupos já devolviam `numero_entrada` e `tipo`) |
| `ledgerPecuarioRepositorioPg.js`, `ledgerPecuarioContrato.js`, `propagationRules.js` | `area_destino_id` (o nome da área se propaga para `area_destino_nome`) |
| Fica | `numero_lote` dos GRUPOS (posições, sempre nulo) e a política de baixa `numero_lote_crescente_depois_id`: são do contrato do grupo, não da entrada |
| App: `FormularioLote.jsx`, `CadastroLotes.jsx`, `campoEngine.js`, `loteCadastroService.js`, `correcaoEntrada.js`, `compraDaEntrada.js`, `deleteRules.js`, `loteNativePort.js` | os nomes novos (o formulário, a lista, a busca, o rótulo, a correção, a regra de exclusão e o corpo enviado) |
| App: `src/domain/rebanho/nomesDaEntrada.js` (novo), `lotesApi.js`, `loteNativePort.js`, `FormularioLote.jsx` | pontes do aparelho para o que foi guardado antes desta versão: a lista vinda da cópia do aparelho ganha os nomes novos; o item que já estava na fila sem internet sai com os nomes novos no corpo; a configuração de tela salva no aparelho passa a citar os ids novos |
| App: `historicoMovimentacoes.js`, `movimentacaoLote.js`, `LayoutConfiguratorDialog.jsx` | leem o nome novo e, se faltar, o antigo |
| `scripts/deploy/premergeMigrateLib.mjs` | a entrada CONTRACT D-PROD-415 e o manifesto |
| `scripts/gates/gate-rebanho-ssot.mjs` | regra nova `P415-NOMES-DA-ENTRADA` (o model não volta aos nomes antigos, tem a unique nova, e a resposta leva o espelho até a janela acabar); a regra do nascimento procura `tipo: 'NASCIMENTO'` |
| `scripts/gates/gate-lote-native.mjs` | exige a unique `[cliente_id, numero_entrada]` |
| `scripts/ops/seed-demo-*.mjs`, `scripts/dev/e2e-*.mjs`, `config/modelobase1-pecuario.json` | os nomes novos |

## Conferência da GARANTIA

- **Nada apagado, nenhum valor muda:** o retrato de cada entrada pelas 4 colunas (lidas pelo nome de antes e de depois), as linhas, os grupos, as partidas, os pesos, os eventos e o total de cabeças é idêntico antes e depois (prova REN-05; 73 cabeças). O `updatedAt` das entradas também não muda.
- **A unique continua valendo:** o mesmo número na mesma conta é recusado pelo banco depois da migration (REN-05 e N3D-6); em outra conta, aceito; cada entrada nova ganha um número novo.
- **A FK continua valendo:** área inexistente é recusada (REN-05).
- **Falha fechada:** função que cita a tabela, coluna de nome novo já existente, índice com outro nome → recusa e o banco fica idêntico (REN-02 a REN-04).
- **App antigo e fila do aparelho:** corpo antigo aceito (formato de hoje e o de antes das linhas), resposta com os dois nomes (N3D-1 a N3D-5).

## Como o peão usa

Nada muda nas telas. A "Entrada de animais" mostra o mesmo "Nº da entrada", o mesmo tipo e o mesmo pasto; o mapa mostra os mesmos grupos. Quem ainda está com o app antigo no celular continua lançando entradas normalmente até a atualização obrigatória da missão do modo sem internet.

## Sem internet

Nada muda: os comandos do rebanho continuam só online (D-PROD-389). A entrada criada sem internet por um app antigo (com `motivo_entrada`, `area_entrada_id`) é aceita pelo servidor; a do app novo vai com os nomes novos. A fila não foi mexida além da troca de nomes no momento do envio.

## Testes novos e resultado do verify:all

Testes novos ou mudados nesta etapa:

- `backend/tests/rebanhoCadanimaisRenomesContractMigration.test.mjs` (PostgreSQL real, banco próprio): REN-01 partida (90 migrations); REN-02 função que cita a tabela → recusa; REN-03 coluna de nome novo já existente → recusa; REN-04 índice com outro nome → recusa; REN-05 GREEN (as 4 colunas, o índice e a FK com os nomes novos e os mesmos valores; nada apagado; unique e FK valem; RLS; `migrate diff` vazio); REN-06 2ª execução sem mudança.
- `backend/tests/rebanhoEtapa3dNomesDaEntrada.test.mjs` (HTTP autenticado): corpo novo aceito; corpo antigo aceito (também o de antes das linhas); resposta com os dois nomes em criação, leitura, lista e `/lotes/mudancas`; os dois nomes juntos (iguais/diferentes); PATCH e correção com os dois nomes (a repetição com o outro nome é a mesma operação); unique; retrato antigo da auditoria legível.
- `tests/smoke/rebanhoEtapa3dNomesDaEntrada.test.js`: as pontes do aparelho (lista guardada, item da fila, configuração de tela) e o rótulo.
- `scripts/tests/deploy/premerge-migrate.test.mjs` (B56a–c): o contrato pinado, as recusas fora do contrato e a ordem de produção (90 concluídas → a única pendente é esta); os testes anteriores contam 91 pastas.
- `scripts/tests/deploy/migrations.test.mjs` (B35): só passa pelo runner com a própria decisão e nunca junto de outra CONTRACT; os cenários anteriores a recebem como concluída.
- `scripts/tests/gates/rebanho-ssot.test.mjs`: provas da regra `P415-NOMES-DA-ENTRADA`.
- Ajustados aos nomes novos: os testes de backend que gravam ou leem a entrada direto no banco ou mandam o corpo (o corpo antigo fica provado no teste próprio), o teste da CONTRACT da etapa 3C (o `migrate diff` passa a ser do teste da 3D), os ensaios das migrations antigas (a 3D também é posterior) e os testes do app da entrada.

`npm run verify:all` (com `FRONTEND_ORIGINS=http://localhost:5173`, PostgreSQL 16 local), rodado em partes:

| Parte | Resultado |
|---|---|
| todas as etapas menos `test:backend` e `test:smoke` (gates, testes dos gates, tipos, lint, build, build do admin), depois do merge da `main` (PR #507) | **PASS** ("TODAS AS ETAPAS PASSARAM") |
| `test:backend`, em 8 partes (`TEST_BACKEND_SHARD=1/8` … `8/8`, 207 arquivos) | **PASS** — 2.501 testes, 0 falhas (ver a observação) |
| `test:smoke`, depois do merge da `main` | **PASS** — 422 arquivos, 4.913 testes |

Observação: na primeira rodada, a parte 5 teve 1 falha em `estoqueP0ReconciliacaoR2` (RX1, orçamento de leitura do `AuditLog`: 1.361 linhas lidas para um teto de 250), num banco local reaproveitado por muitas rodadas — a mesma falha anotada na etapa 3C (o plano do PostgreSQL muda com as estatísticas acumuladas). Num banco novo, a parte 5 passa inteira (280 testes, 0 falhas). O teste não toca o que esta etapa mudou. Depois do merge da `main`, os testes de backend dos arquivos que a PR #507 mudou e os desta etapa rodaram de novo: 106 testes, 0 falhas.

## Pendências

- ~~Aplicar a migration em produção pelo runbook, com o GO escrito do proprietário, logo antes do merge.~~ Feito em 2026-12-02; números de antes e depois no "Registro" do runbook: **4.329 = 4.329** cabeças, 84 entradas com 84 números.
- Fim da janela de compatibilidade (seção acima), junto com a missão do modo sem internet.
- A janela de risco da release é maior que a da 3C: entre a aplicação e o servidor novo no ar, também a leitura dos grupos do mapa falha (ela junta a origem de cada grupo pelos nomes antigos). Ver o runbook §2.
