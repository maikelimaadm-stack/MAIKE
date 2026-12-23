/**
 * A baixa do depósito de um lançamento de cocho que o servidor recusou volta ao estoque quando a pessoa exclui o registro
 * da fila. Só acontece com o que o app antigo mandou em dois pedidos (a baixa e, depois, o lançamento): hoje os dois vão
 * numa gravação só e a recusa não deixa baixa (`suplementacaoService.executarLancamentoDoCocho`).
 */
import { devolverBaixaDoCocho } from '@/apis/suplementacao-eventos';
import { classificarFalhaDeEnvio, registroNaFila } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { TIPO_LANCAMENTO_COCHO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { getApiErrorMessage } from '@/apis/_core/ApiError';

/** O servidor não tem o que devolver: a baixa não existe, já voltou, ou é de um lançamento que entrou. */
const NADA_A_DEVOLVER = new Set(['sem_baixa', 'lancamento_gravado', 'movimento_estornado']);

/**
 * Devolve a baixa do registro, se o servidor a gravou sem o lançamento. Sem internet (ou servidor fora), o erro da rede
 * sobe como veio: o registro continua na fila para tentar depois.
 * @param {string} operationId
 * @returns {Promise<boolean>} true = os kg voltaram agora; false = nada a devolver
 * @throws {Error & { code: 'BAIXA_NAO_DEVOLVIDA', quantidade: number }} o servidor recusou (há registro depois no depósito…)
 */
export const devolverBaixaDoRegistro = async (operationId) => {
  const registro = await registroNaFila(operationId);
  const baixa = registro?.tipo === TIPO_LANCAMENTO_COCHO ? registro.progresso?.saida_feita : null;
  if (!baixa) return false;
  const payload = /** @type {any} */ (registro?.payload);
  try {
    await devolverBaixaDoCocho({ empresa_id: payload?.saida?.empresa_id ?? payload?.evento?.empresa_id, operation_id: operationId });
  } catch (erro) {
    if (classificarFalhaDeEnvio(erro) !== 'recusado') throw erro;
    const e = /** @type {any} */ (erro);
    if (e?.cause?.code === 'SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO' && NADA_A_DEVOLVER.has(String(e?.details?.reason))) return false;
    // Só aqui, com o servidor já respondendo: as mensagens da gestão pesariam na abertura do app (gate:tamanho-do-app).
    const { mensagemRecalculoDaExclusao } = await import('@/lib/gestaoErros');
    throw Object.assign(new Error(mensagemRecalculoDaExclusao(e?.cause?.code, e?.details?.reason, e?.details ?? {}) ?? getApiErrorMessage(erro)), {
      code: 'BAIXA_NAO_DEVOLVIDA',
      quantidade: Number(baixa.quantidade),
    });
  }
  // O depósito e o histórico relidos: os kg voltaram.
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('atualizar-mapa', { detail: { cacheKeys: ['movimentacaoEstoque', 'estoqueLotes'] } }));
  return true;
};
