# ETAPA 5 — Os outros módulos leem e gravam no rebanho novo · branch claude/rebanho-etapa5-modulos · PR (número no título)

Decisão: **D-PROD-412**. Base: [`REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md`](./REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md) (D-PROD-389), seção 3 (linhas da etapa 5), seção 8 ("Etapa 5") e seção 2 (o proporcional). Etapas anteriores: [`REBANHO-ETAPA4-REPORT.md`](./REBANHO-ETAPA4-REPORT.md), [`REBANHO-ETAPA3B1-REPORT.md`](./REBANHO-ETAPA3B1-REPORT.md), [`REBANHO-ETAPA3B2-REPORT.md`](./REBANHO-ETAPA3B2-REPORT.md).

**Sem migration.** O `schema.prisma` não muda.

## O que mudou

| Onde | O quê |
|---|---|
| `backend/src/shared/lotes/loteVivo.js` | `exigirLotesDosDocumentos(tx, cliente, docs, { origens: true })`: o documento que cita um grupo do pasto grava `posicao_id`, `lote_id = null` e `origens: [{origem_id, cabecas}]`, o saldo por entrada de animais do grupo no fim do dia do documento. As origens passam pela trava `FOR SHARE` e pela recusa de entrada excluída |
| `backend/src/modules/rebanhoLedger/rebanhoLedgerRetratos.js` (novo) | `origensDasPosicoesNaData` (o retrato) e `cabecasNoPeriodo` (`GET /rebanho/periodo`), só leitura, dentro do motor |
| `rebanhoLedgerRoutes.js` | rota `GET /rebanho/periodo?empresa_id&de&ate&posicao_ids` |
| `aplicacaoMedicamentoService.js`, `eventoSanitarioService.js`, `manejoTecnicoRebanhoService.js`, `suplementacaoLoteService.js`, `suplementacaoEventoComandoService.js` | passam `{ origens: true }` (criar, criar em lote, editar, comando do lançamento do cocho) |
| `lancamentoTarefaService.js`, `lancamentoTarefaRoutes.js`, `lancamentoTarefaRepository.js`, `tarefaComum.js` | a tarefa fica só no grupo (`posicao_id`); `lote_id` do app antigo vira `posicao_id`; `lote_id` vazio do app antigo não tira o grupo; id que não é grupo → 404 `LOTE_NOT_FOUND`; não grava nem lê `lote_id`/`lote_nome`; a resposta traz `posicao_nome` (e `lote_nome` com o nome do grupo, para o app antigo) |
| `src/components/mapa/TarefasMapaPanel.jsx`, `FormularioTarefaMapa.jsx`, `src/apis/tarefas/lancamentoTarefaNativePort.js` | o painel do grupo filtra por `posicao_id` (antes comparava a entrada com o grupo); o formulário grava `posicao_id` |
| `src/services/suplementacaoService.js`, `src/components/utils/consumoUtils.jsx`, `src/components/suplementacao/timeWeightedAllocation.jsx`, `src/apis/lotes`, `src/apis/movimentacoes-mapa` | o fechamento do consumo reparte pelas cabeças × dias do rebanho do pasto (`alocacoesPeloRebanhoDoPasto`); a linha sem peso usa o peso do grupo; a alocação é achada pelo `posicao_id` da linha |
| `src/components/suplementacao/FormularioLancamentoSuplementacao.jsx` | cada linha grava `posicao_id` (o `lote_id` continua indo, para o servidor antigo e a fila) |
| `src/components/bebedouros/DetalhesBebedouro.jsx`, `src/services/bebedouroRebanhoService.js` (novo) | "Animais consumindo água" vem dos grupos do pasto (mesma fonte do mapa), não de `Lote.area_atual_id` |
| `src/domain/lotes/historicoMovimentacoes.js`, `src/components/lotes/HistoricoMovimentacoes.jsx` | os registros de nutrição, medicamento, sanidade e manejo técnico casam com o grupo por `posicao_id` (e, nos antigos, por `lote_id`) |

## Conferência da GARANTIA

- **Totais de cabeças idênticos:** nenhum código desta etapa escreve partida, peso, posição ou entrada. O retrato e as cabeças-dia são só leitura. Prova **E5-12**: depois de registrar sanidade, manejo técnico, suplementação, tarefa e de ler o período, as partidas (id, grupo, origem, delta, ativa) e o total de cabeças ficam iguais, e a verificação do rebanho segue íntegra.
- **Nada de dado de produção alterado:** sem migration e sem script. Os documentos já gravados não são reescritos; o retrato entra só quando um documento é criado ou editado.
- **Documento antigo:** o que cita um grupo que já não existe ou uma entrada em `lote_id` continua gravável e legível (prova **E5-05**).
- **Corpo antigo aceito:** a tarefa aceita `lote_id` (prova **E5-08**); o lançamento do cocho continua mandando `lote_id`; a fila do aparelho não muda de versão.

## Como o peão usa

- **Nada muda na tela.** Lança remédio, vacina, manejo, cocho e tarefa no grupo do pasto, como antes.
- **Tarefa do grupo:** ao abrir as tarefas de um grupo no mapa, aparecem as tarefas daquele grupo (antes a lista vinha vazia). Ao editar uma tarefa, ela continua no grupo.
- **Cocho:** o consumo do período é repartido pelos dias em que cada grupo ficou no pasto (quem saiu no meio conta menos).
- **Bebedouro:** "Animais consumindo água" mostra as cabeças que estão hoje nos pastos do bebedouro.
- **Rastreio:** cada registro de sanidade guarda de quais entradas (compras, nascimentos) eram os animais do grupo naquele dia.

## Sem internet

- **Bebedouro:** usa a cópia do rebanho guardada no aparelho (a mesma do mapa).
- **Cocho:** sem internet, o fechamento usa o rateio simples pelas cabeças do lançamento (o de sempre); a fila `cocho.lancamento` não mudou. O retrato das origens é feito pelo servidor quando o lançamento sobe.
- **Tarefas:** a fila antiga (com `lote_id`) é aceita pelo servidor.
- O offline dos comandos do rebanho segue para a missão própria (D-PROD-389).

## DELETE `/lancamentos-tarefa/:id` em produção (404 e 409 em 2026-12-01)

Logs de produção (19:58–19:59 UTC):

| Tarefa | Respostas | Causa |
|---|---|---|
| `7dea0a6d…` | 409 em 5 tentativas | `TAREFA_COM_EXECUCAO`: a única saída 409 do DELETE. A tarefa já teve início, pausa ou conclusão; não se exclui, se cancela |
| `300c1833…` | 409 em 1 tentativa | o mesmo |
| `caa4b466…` | 404 em 2 tentativas | `ATTACHMENT_OWNER_INVALID`: a tarefa não estava no servidor. O `GET …/comentarios` dela também deu 404 antes do DELETE (só existia na cópia do aparelho) |

**Não é do rebanho novo.** Fica como sugestão para outra missão: na tela, esconder "Excluir" da tarefa que já teve execução (e oferecer "Cancelar"), e tirar da cópia do aparelho a tarefa que o servidor diz que não existe.

**Achado ligado ao rebanho, corrigido aqui:** desde a 3B-2 a tarefa lida vinha com `lote_id` nulo, e o formulário mandava esse nulo em toda edição. O servidor tirava a tarefa do grupo. Agora o formulário manda `posicao_id`, e o `lote_id` vazio do app antigo é ignorado (prova **E5-10**).

## Testes

- **Backend:** `backend/tests/rebanhoEtapa5Modulos.test.mjs` (12): E5-01..05 (retrato e documento antigo), E5-06..07 (`/rebanho/periodo`, validação e isolamento por cliente), E5-08..11 (tarefa no grupo, recusa, edição do app antigo, exclusão), E5-12 (GARANTIA).
- **App:** `tests/smoke/rebanhoEtapa5Modulos.test.jsx` (10): painel de tarefas do grupo, envio de `posicao_id`, alocação pelo rebanho, fechamento pela `posicao_id`, chamada do serviço com o período certo, sem internet, formulário do cocho, bebedouro e histórico. Os testes do bebedouro (`detalhesV12Bebedouro`, `bebedouroHistoricoCarregando`, `bebedouroHistoricoPorData`) passam a simular `bebedouroRebanhoService`.
- **`npm run verify:all` (local, PostgreSQL 16):** todas as etapas PASS, menos `test:backend`, com 4 falhas de ambiente fora desta missão: 3 de CORS em `transporteNativo` (a máquina não tinha `FRONTEND_ORIGINS`, que a CI define) e 1 trava em `inicializarTenantMaikeCli` (`could not obtain lock on relation "public.Cliente"`, tempo de espera da trava). Os dois arquivos, rodados de novo com `FRONTEND_ORIGINS=http://localhost:5173`: **31 pass, 0 fail**. `test:smoke`: 418 arquivos (rodada completa antes da última mudança) e os arquivos tocados de novo, todos verdes. `test:gates` 1.147 pass, 0 fail.

## Pendências

- **CONTRACT das colunas `LancamentoTarefa.lote_id`/`lote_nome`** (missão própria): tirar junto as leituras que ainda citam a coluna no cadastro de entradas (`backend/src/modules/lotes/loteExclusaoService.js`, `loteRepository.js`, que outra missão está mexendo), a regra de propagação do nome (`backend/src/modules/referencias/propagationRules.js`, com o teste `referenciasSincronizarIntegrada`) e a regra de exclusão do app (`src/domain/deleteRules.js`). Produção: 0 tarefas com `lote_id`.
- **Documentos que citam grupos antigos** (posições que saíram na 3B-2): continuam no banco e nas listas, mas não aparecem no histórico dos grupos de hoje; o rastreio da troca saiu na 3B-2.
- **Offline:** a fila `cocho.lancamento` vai para `versao: 2` na missão do offline.
- **Tarefa: 404/409 no DELETE** — melhoria de tela sugerida acima (fora do rebanho).
