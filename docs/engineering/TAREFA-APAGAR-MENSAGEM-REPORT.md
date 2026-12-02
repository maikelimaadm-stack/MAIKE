# Tarefas — apagar a tarefa explica o motivo quando não pode (D-PROD-419)

**Data:** 2026-12-02 · **Decisão:** [D-PROD-419](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** nada muda

## Origem

Logs de produção de 2026-12-01 ([`REBANHO-ETAPA5-REPORT.md`](./REBANHO-ETAPA5-REPORT.md)): o DELETE `/lancamentos-tarefa/:id` devolveu 409 `TAREFA_COM_EXECUCAO` (5 vezes numa tarefa, 1 em outra) e 404 numa tarefa que só existia no celular. A tela mostrava "Não foi possível concluir a operação." (409) e "O registro deste anexo não foi encontrado." (404), e a pessoa tentava de novo.

## O que mudou

| Arquivo | Mudança |
|---|---|
| `src/services/exclusaoDeTarefaService.js` (novo) | `tarefaTeveExecucao` (mesma lista de eventos do servidor) e `apagarTarefa`, que traduz a recusa: `excluida`, `com_execucao`, `so_no_celular`, `ja_apagada` |
| `src/components/mapa/DetalhesTarefaMapa.jsx` | "Excluir" usa `apagarTarefa`; com execução conhecida não chama o servidor e explica; avisos em português simples |
| `src/components/mapa/AcoesTarefa.jsx` | prop `pedidoDeCancelar`: o botão "Cancelar tarefa" do aviso abre a janela do motivo |

## Casos

| Caso | O que a pessoa vê |
|---|---|
| Tarefa com execução no histórico (ou ação no celular) | sem chamada ao servidor: "Essa tarefa já foi feita (tem execução). Ela não pode ser apagada, só cancelada." + botão "Cancelar tarefa" |
| Servidor responde 409 | o mesmo aviso; o toque seguinte não chama de novo |
| Tarefa já cancelada | "Essa tarefa já foi feita (tem execução). Ela não pode ser apagada. Ela já está cancelada." |
| 404 e a criação está na fila do celular | sai da fila (mesmo "Excluir" da sincronização, com as fotos guardadas): "Essa tarefa ainda não tinha sido enviada. Ela foi apagada do celular." |
| 404 sem criação na fila | sai da cópia do celular e da lista: "Essa tarefa já tinha sido apagada." |

## Testes

- `tests/smoke/tarefaApagarMensagemD419.test.jsx` (8): TA-01..06.
- Os testes da tela da tarefa (`telaTarefaD398`, `detalhesV12Tarefa`, `historicoTarefaExcluirPermissao`, `versaoNaTarefaD358`) seguem verdes.
- `npm run verify:all`: ver a PR.

## Pendências

- `delete` que entrou na fila sem internet e recebe 409 ao subir: continua em "precisa de atenção" (missão do modo sem internet).
