/**
 * D-PROD-419 — apagar a tarefa explicando o motivo quando não dá.
 *
 * Em produção (2026-12-01) o "Excluir" da tarefa devolveu:
 *  - 409 `TAREFA_COM_EXECUCAO`: a tarefa já teve execução (Início, Pausa, Retomada, Conclusão, Reabertura ou
 *    Cancelamento). O servidor não deixa apagar, só cancelar (D-PROD-392). A tela dizia "Não foi possível concluir
 *    a operação." e a pessoa tentava de novo;
 *  - 404 (`ATTACHMENT_OWNER_INVALID`): a tarefa não estava no servidor (só na cópia do celular). A tela dizia
 *    "O registro deste anexo não foi encontrado.".
 *
 * Aqui:
 *  - `tarefaTeveExecucao` — o mesmo teste do servidor, pelos eventos que a tela já tem (o histórico e as ações ainda
 *    no celular): com execução, a tela nem chama o servidor e explica;
 *  - `apagarTarefa` — chama a exclusão de sempre e traduz a recusa:
 *      `excluida`           apagada;
 *      `com_execucao`       o servidor recusou (a tela tinha dados velhos): explica e oferece "Cancelar tarefa";
 *      `so_no_celular`      o servidor não conhece e a criação dela está na fila do celular (inclusive a recusada):
 *                           sai da fila pelo mesmo "Excluir" da janela de sincronização (fotos guardadas junto);
 *      `ja_apagada`         o servidor não conhece e não há criação na fila: sai da cópia do celular.
 *    Qualquer outro erro sobe como antes.
 * Nenhuma regra do servidor muda; nenhuma fila nova.
 */

import { excluirTarefa } from '@/services/tarefasMapaService';
import { descartarRegistroNaoEnviado } from '@/services/sincronizacaoService';
import { listarItensDaFilaDeEntidades, registroJaNaoExiste, removerRegistroDosCachesOffline } from '@/lib/offline/offlineEntityRuntime';

const ENTIDADE = 'LancamentoTarefa';

/** Os eventos que contam como execução (os mesmos do servidor: `tarefaRegras.js`, `EVENTOS_DE_EXECUCAO`). */
export const EVENTOS_DE_EXECUCAO = Object.freeze(['Início', 'Pausa', 'Retomada', 'Conclusão', 'Reabertura', 'Cancelamento']);

export const MENSAGEM_TAREFA_COM_EXECUCAO = 'Essa tarefa já foi feita (tem execução). Ela não pode ser apagada, só cancelada.';
export const MENSAGEM_TAREFA_JA_CANCELADA = 'Essa tarefa já foi feita (tem execução). Ela não pode ser apagada. Ela já está cancelada.';
export const MENSAGEM_TAREFA_SO_NO_CELULAR = 'Essa tarefa ainda não tinha sido enviada. Ela foi apagada do celular.';
export const MENSAGEM_TAREFA_JA_APAGADA = 'Essa tarefa já tinha sido apagada.';

/**
 * A tarefa já teve execução? (pelos eventos do histórico e pelas ações ainda no celular)
 * @param {Array<{ evento?: unknown }>|null|undefined} eventos
 */
export const tarefaTeveExecucao = (eventos) =>
  (Array.isArray(eventos) ? eventos : []).some((e) => EVENTOS_DE_EXECUCAO.includes(String(e?.evento ?? '').trim()));

/** O servidor recusou porque a tarefa tem execução? @param {unknown} erro */
export const recusaPorExecucao = (erro) => /** @type {any} */ (erro)?.cause?.code === 'TAREFA_COM_EXECUCAO';

/**
 * O servidor diz que a tarefa não existe? (o DELETE devolve 404 `ATTACHMENT_OWNER_INVALID`; o cliente HTTP guarda o
 * código do servidor em `cause.code`)
 * @param {unknown} erro
 */
export const tarefaNaoEstaNoServidor = (erro) => {
  const e = /** @type {any} */ (erro);
  return e?.cause?.code === 'ATTACHMENT_OWNER_INVALID' || e?.code === 'ATTACHMENT_OWNER_INVALID' || registroJaNaoExiste(erro);
};

/**
 * Apaga a tarefa e diz o que aconteceu.
 * @param {string} id
 * @returns {Promise<'excluida'|'com_execucao'|'so_no_celular'|'ja_apagada'>}
 */
export const apagarTarefa = async (id) => {
  try {
    await excluirTarefa(id);
    return 'excluida';
  } catch (erro) {
    if (recusaPorExecucao(erro)) return 'com_execucao';
    if (!tarefaNaoEstaNoServidor(erro)) throw erro;

    const fila = await listarItensDaFilaDeEntidades().catch(() => []);
    const criacao = fila.find((i) => i.entidade === ENTIDADE && i.operacao === 'create' && i.registroId === String(id));
    if (criacao) {
      await descartarRegistroNaoEnviado(`cadastro:${criacao.id}`);
      return 'so_no_celular';
    }
    await removerRegistroDosCachesOffline(ENTIDADE, id).catch(() => 0);
    return 'ja_apagada';
  }
};
