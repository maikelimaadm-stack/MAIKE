# Rebanho — código morto que sobrou das etapas 3C, 3D e 5 · branch claude/rebanho-codigo-morto · PR (número no título)

Decisão: **D-PROD-420**. Base: o "O que ficou" de [`REBANHO-SOBRAS-REPORT.md`](./REBANHO-SOBRAS-REPORT.md) (D-PROD-416) e as pendências de [`REBANHO-ETAPA3C-REPORT.md`](./REBANHO-ETAPA3C-REPORT.md), [`REBANHO-ETAPA3D-REPORT.md`](./REBANHO-ETAPA3D-REPORT.md) e [`REBANHO-ETAPA5-REPORT.md`](./REBANHO-ETAPA5-REPORT.md).

**Sem migration.** O `schema.prisma` não muda. Só sai código sem chamador (conferido com busca no app, no servidor, nos scripts, nos gates e nos testes) e dois comentários ficam certos.

## O que saiu

| Onde | O quê | Por que é morto |
|---|---|---|
| `src/services/loteManejoService.js` | `criarMovimentacao`; `validarOrdemTemporalLote`, `validarOrdemTemporalLotes`, `validarSemRegistrosPosteriores` (e o carregamento que elas faziam); `listarLotesDaEmpresa`, `listarTodosLotes`, `listarMovimentacoes`, `buscarLoteDoHistorico`, `consultarCancelamentoMovimentacao`, `erroOperacaoParcial` | Nenhuma tela chama. O manejo é comando do servidor (D-PROD-389); a validação temporal do navegador e a operação composta eram do manejo antigo, que gravava no cabeçalho da entrada |
| `src/apis/lotes/lotesApi.js` e `index.js` | `createMovimentacao`, `filterLotes`, `filterMovimentacoes`, `filterSuplementacaoLotes`, `consultarElegibilidadeCancelamento`, `buscarLotePorIdServidor` | Só o service acima as usava |
| `src/apis/movimentacoes-mapa/*`, `src/apis/suplementacao-lotes/suplementacaoLotesApi.js`, `src/apis/lotes/loteNativePort.js` | Os invólucros `createMovimentacaoMapaNativa`, `filterMovimentacoesMapaNativas`, `elegibilidadeCancelamentoMovimentacaoMapa(Nativa)`, `filterSuplementacaoLotesNativos` e `buscarPorId` | Só as funções acima os usavam. O `create`/`filter` da porta do movimento **ficam** dentro do adaptador offline (a fila não foi tocada) |
| `src/domain/lotes/ordemTemporal.js` | Arquivo inteiro | Só a validação temporal acima o usava |
| `src/domain/lotes/movimentacaoLote.js` | `encontrarLoteDestinoCompativel`, `modoDaMovimentacao`, `saldoEStatusDaOrigem`, `quantidadeAplicavel`, `categoriaDoFilhote`, `encontrarLoteFilhote`, `pesoAplicavel`, `ganhoDePeso` | Decisões do manejo pelo saldo (`quantidade_cabecas`/`status`/`area_atual_id`) do cabeçalho da entrada, que não existe desde a etapa 3C. Só o teste as chamava |
| `src/domain/lotes/linhasDaEntrada.js`, `src/domain/lotes/manejoRebanho.js` | `cabecasDasLinhas`, `TIPOS_MANEJO_REBANHO` | Nunca tiveram chamador |
| `backend/src/modules/rebanhoLedger/rebanhoLedgerGrupo.js` | `partesDaChaveDoGrupo` | Nunca teve chamador (nasceu na etapa 3A) |
| `scripts/ci/backend-test-pesos.json` | Pesos de `r2eR5CutoverSemLegado` e `r2eR6CutoverAtomicoVinculos` | Os arquivos de teste do cutover saíram na 3C; o peso só servia para dividir a CI |

## O que ficou certo (comentários)

- `backend/src/modules/referencias/propagationRules.js`: o comentário não cita mais `CAMPOS_DE_AREA` (saiu na D-PROD-416); diz que os documentos do mapa (os antigos também) recebem o nome novo da área e que na entrada a área é `area_destino_*` desde a 3D. A regra não mudou.
- `backend/src/modules/rebanhoLedger/rebanhoLedgerOrigemNascimento.js`: o contrato comentado diz `area_destino_*` (era `area_entrada_*`), como o código já grava.
- `src/services/loteManejoService.js`: o comentário dos comandos cita `REBANHO_LEDGER_INATIVO` (o `REBANHO_CUTOVER_PENDENTE` saiu na 3C); o cabeçalho não fala mais de junção nem de validação no navegador.

## Conferência da GARANTIA

- **Totais de cabeças idênticos:** nenhum comando, posição, partida, peso, entrada ou leitura do rebanho foi tocado. O que saiu não roda em lugar nenhum.
- **Nada muda para o usuário:** nenhuma tela usava o que saiu; nenhuma rota, resposta ou erro mudou.
- **Sem internet:** a fila do aparelho e o adaptador offline não foram tocados.
- **Nada de dado alterado:** sem migration e sem script.

## Testes

- `tests/smoke/loteManejo.test.js`: saem os testes que só testavam o que saiu (validação temporal, decisões do manejo antigo, `criarMovimentacao`, falha parcial). Entram 3 provas de que essas funções não existem mais no service, na API de lotes e no domínio, e de que `ordemTemporal.js` sumiu.
- Mocks sem as funções que não existem mais (`criarMovimentacao`, `atualizarLote`, `buscarLoteDoHistorico`, `consultarCancelamentoMovimentacao`, `listarTodosLotes`) em `rebanhoEtapa4Identificador`, `exclusaoMovimentacao`, `editarInformacaoPosicao`, `cartaoHistoricoIgualManejo`, `historicoMovimentacoes`, `detalhesLoteHistoricoAreas`, `abaHistoricoPasto`, `abaHistoricoExcluirMovimento(Real)`, `dProd123HistoricoOcorrencia`, `dProd123HistoricoR2`, `movimentacaoSemLancarSuplementacao` e no stub do E2E. As asserções "não foi chamada" sobre função que não existe saíram junto (eram sempre verdadeiras).
- **`npm run verify:all`**: ver "Resultado" abaixo.

## O que ficou (e por quê)

- **Janela de compatibilidade dos nomes antigos da entrada** (`nomesDaEntrada.js` no servidor e no app, o espelho `comEspelhoDosNomesAntigos`, o corpo antigo aceito em `loteRoutes`/`loteService`): só sai com a missão do modo sem internet. Inclui `proximoNumeroLote` (sem chamador no app, mas lê o `numero_lote` antigo).
- **Fila offline:** não tocada (o `create`/`filter` da porta do movimento são do adaptador offline).
- **Leitura de documentos antigos:** `lote_id`/`lote_nome` gravados, a junção antiga (`[JUNCAO_LOTES]`, `ehJuncaoLegada`), o retrato antigo da exclusão de entrada (`loteExclusaoService`): são dado gravado, não código morto.
- **Tarefa** (`lancamentosTarefa`, tela de tarefas): outra missão em paralelo.
- **Gate do rebanho** (`gate-rebanho-ssot.mjs`): os nomes `ativarLedger`, `rebanhoLedgerModeloNovo`, `cutover`, `/comandos/juncao-lotes` aparecem nele como **proibição** (impedem a volta); não é código morto.
- **`quantidade_cabecas`/`area_atual_id`/`status` no app:** vivos — são os campos do grupo como o servidor o entrega (`rebanhoLedgerNucleo`), não do cabeçalho da entrada.
- **Fora do rebanho, sem chamador, não tocados** (candidatos para outra missão): `buscarLotePorId` em `loteCadastroService.js`, `categoriaManejoParaMudanca` em `categoriaOficialDerivada.js`, `nativeApiPathPrefix.js` no servidor.

## Resultado

`npm run verify:all` local (PostgreSQL 16, banco de teste próprio, em partes):

| Parte | Resultado |
|---|---|
| todas as etapas menos `test:backend` e `test:smoke` (gates, testes dos gates, tipos, lint, build, build do admin), com o relatório e a decisão já na branch | **PASS** ("TODAS AS ETAPAS PASSARAM") |
| `test:smoke` | **PASS** — 422 arquivos, 4.893 testes, 0 falha |
| `test:backend` 1/4 | **PASS** — 674 pass + 6 todo, 0 falha (banco recriado) |
| `test:backend` 2/4 | **PASS** — 478 pass, 0 falha |
| `test:backend` 3/4 | **PASS** — 666 pass, 0 falha |
| `test:backend` 4/4 | **PASS** — 681 pass, 0 falha |

Depois do merge da `main` (PRs #510, #511 e #512; a decisão passou de D-PROD-418 a D-PROD-420): todas as etapas menos `test:backend` e `test:smoke` **PASS**; `test:smoke` **PASS** — 423 arquivos, 4.905 testes; `estoqueConsulta` e `referenciasSincronizarIntegrada` (backend que a `main` mudou e a regra de propagação cujo comentário mudou): 45 pass, 0 falha.

Observações de ambiente (nada a ver com esta missão): na primeira rodada a cópia de trabalho não tinha `node_modules` próprio; os testes que abrem `node_modules/prisma` e os remendos do mapa nativo falharam por isso e passaram com o `node_modules` disponível. Numa rodada do shard 1, `estoqueP0ReconciliacaoR2` (RX1, orçamento de leitura do `AuditLog`) falhou no banco reaproveitado, a mesma falha anotada na 3C, na 3D e nas sobras; com o banco recriado, passa.
