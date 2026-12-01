/**
 * D-PROD-398 (Fatia 3) — ações, comentários e anexos da tarefa para as telas.
 *
 * A tela não fala com a API de dados direto (gate:api-boundary: UI → service → API do módulo). Aqui só passa
 * adiante o que o módulo Tarefas publica; quem decide fila, cópia no aparelho e envio é a API (`src/apis/tarefas`).
 *
 *  - `executarAcaoTarefa(tarefa, { acao, motivo?, observacao?, fotos_adicionar? })` → `{ estado: 'enviado'|'aguardando', tarefa }`
 *  - `listarComentariosTarefa(tarefaId)` → comentários (os da fila com `_aguardando: true`)
 *  - `comentarTarefa(tarefa, { texto?, anexos? })` → `{ estado, comentario }`
 *  - `excluirAnexoTarefa(tarefaId, anexoId)` (só com internet)
 *  - `acoesAguardandoDaTarefa(tarefaId)` → ações na fila, para o histórico mostrar "Aguardando envio"
 *  - `mensagemDoErroDaTarefa(erro)` → o texto da recusa (do servidor ou da conferência no aparelho) para a pessoa
 */

export {
  executarAcaoTarefa,
  listarComentariosTarefa,
  comentarTarefa,
  excluirAnexoTarefa,
  acoesAguardandoDaTarefa,
  mensagemDoErroDaTarefa,
} from '@/apis/tarefas';
