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

## Complemento (2026-12-02) — apagar volta a funcionar quando o histórico de execução some

**Origem:** revisão da PR #511. Depois do 409, a tela guardava a recusa do servidor ("tem execução"). Se um
administrador apagava os eventos de execução pelo painel do histórico, a recusa guardada continuava e o "Excluir"
ficava travado até fechar e abrir o detalhe de novo, embora o servidor já deixasse apagar.

**Ajuste pequeno, dentro da D-PROD-419** (sem decisão nova, sem migration, nada muda no servidor):

| Arquivo | Mudança |
|---|---|
| `src/components/mapa/HistoricoTarefaPanel.jsx` | prop `onEventoExcluido`: chamada depois que o servidor confirma a exclusão de um evento |
| `src/components/mapa/DetalhesTarefaMapa.jsx` | `aposExcluirEvento`: se o evento apagado é de execução, a recusa guardada sai; o "Excluir" volta a seguir o histórico (se ainda sobra execução nele, continua explicando; se não sobra, pergunta ao servidor) |

Por que pelo aviso do painel e não por "o histórico mudou": depois do 409 a tela relê o histórico, e uma cópia velha
(sem a execução) pode chegar depois da nova; olhar só a lista poderia soltar a recusa por engano. O aviso do painel só
vem quando o servidor confirmou que apagou.

Limite: se os eventos forem apagados em outro aparelho, esta tela só solta a recusa ao abrir o detalhe de novo (como
antes). O servidor continua sendo quem decide.

Testes: `tests/smoke/tarefaApagarAposHistoricoD419.test.jsx` (3):

- TH-01 409 → recusa mostrada → o evento "Início" sai pelo histórico → "Excluir" volta a chamar o servidor e a tarefa sai (falha sem o ajuste).
- TH-02 sobra outro evento de execução: continua explicando, sem chamar o servidor.
- TH-03 o evento apagado não é de execução: a recusa guardada continua.

## Pendências

- `delete` que entrou na fila sem internet e recebe 409 ao subir: continua em "precisa de atenção" (missão do modo sem internet).
