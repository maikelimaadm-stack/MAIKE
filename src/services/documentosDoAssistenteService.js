/**
 * D-PROD-759 — os arquivos da conversa do MAK IA: enviar, ler e, sem internet, guardar neste aparelho.
 *
 * Sem internet o arquivo fica no MESMO cofre das fotos de tarefa do pilar offline (`pending_tarefa_images`: SQLite e
 * arquivos no app, IndexedDB no navegador), com uma chave da pessoa e da fazenda: outra pessoa no mesmo aparelho não vê.
 * Ele NÃO sobe sozinho: ler é pago e gera um lançamento para conferir, então quem manda é a pessoa, ao voltar a internet.
 */
import { enviarDocumentoAoAssistente, estadoDosDocumentos, lerDocumentosNoAssistente, removerDocumentoDoAssistente } from '@/apis/assistente';
import { deleteTarefaImageOffline, getTarefaImagesOffline, saveTarefaImageOffline } from '@/components/offline/IndexedDBManager';
import { emBase64, formaDoArquivo } from '@/domain/assistente/anexos';
import { classificarFalhaDeEnvio, sessaoDaFila } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { sessaoNativaGuardada } from '@/services/sessionService';

const PREFIXO = 'mak-ia:';
/** A última resposta do servidor sobre o piloto, para o clipe existir também sem internet. */
const CHAVE_DO_PILOTO = 'mk-mak-ia-anexos';

// A guardada só existe com "Manter conectado"; sem ele, vale a sessão aberta, que é a mesma da fila de envio.
const pessoa = () => {
  const s = sessaoDaFila() ?? sessaoNativaGuardada();
  return s?.usuario_id ? `${s.cliente_id}:${s.usuario_id}` : null;
};
const chaveDe = (/** @type {string} */ empresaId) => { const p = pessoa(); return p ? `${PREFIXO}${p}:${empresaId}` : null; };

/** Esta pessoa pode anexar? Sem resposta do servidor vale a última dele, só para ela. */
export const podeAnexar = async () => {
  try {
    const { disponivel } = await estadoDosDocumentos();
    const p = pessoa();
    try { if (disponivel && p) localStorage.setItem(CHAVE_DO_PILOTO, p); else localStorage.removeItem(CHAVE_DO_PILOTO); } catch { /* sem storage: só com internet */ }
    return disponivel === true;
  } catch (erro) {
    if (classificarFalhaDeEnvio(erro) !== 'rede') return false;
    const p = pessoa();
    try { return Boolean(p) && localStorage.getItem(CHAVE_DO_PILOTO) === p; } catch { return false; }
  }
};

/** @param {string} empresaId @param {File|Blob} arquivo @param {string} nome */
export const enviarArquivoDaConversa = async (empresaId, arquivo, nome) => enviarDocumentoAoAssistente({ empresa_id: empresaId, nome, conteudo: await emBase64(arquivo) });
/** Lê os arquivos como um documento só. @param {string} empresaId @param {string[]} documentos @param {{ signal?: AbortSignal }} [opcoes] */
export const lerArquivosDaConversa = (empresaId, documentos, opcoes) => lerDocumentosNoAssistente({ empresa_id: empresaId, documentos }, opcoes);
/** Tira do servidor o que a pessoa desistiu de mandar. Nunca lança: o prazo de guarda apaga o que ficar. @param {string} empresaId @param {string} id */
export const removerArquivoDaConversa = (empresaId, id) => removerDocumentoDoAssistente({ empresa_id: empresaId, id }).catch(() => ({ removido: false }));
/** A rede não respondeu (e não uma recusa do servidor)? @param {unknown} erro */
export const foiFaltaDeRede = (erro) => classificarFalhaDeEnvio(erro) === 'rede';

/** @param {string} empresaId @param {File|Blob} arquivo @param {string} nome @returns {Promise<number|string|null>} `null` = não coube ou sem sessão */
export const guardarNoAparelho = async (empresaId, arquivo, nome) => {
  const chave = chaveDe(empresaId);
  if (!chave) return null;
  try {
    return /** @type {any} */ (await saveTarefaImageOffline(chave, new File([arquivo], nome, { type: arquivo.type }))) ?? null;
  } catch {
    return null;
  }
};

/** @param {string} empresaId @returns {Promise<Array<{ guardado: number|string, nome: string, forma: import('@/domain/assistente/anexos').FormaDoArquivo, arquivo: File }>>} */
export const guardadosNoAparelho = async (empresaId) => {
  const chave = chaveDe(empresaId);
  if (!chave) return [];
  try {
    return (await getTarefaImagesOffline(chave)).map((/** @type {any} */ g) => {
      const arquivo = new File([g.buffer], g.name || 'arquivo', { type: g.type || '' });
      return { guardado: g._imgId, nome: arquivo.name, forma: formaDoArquivo(arquivo) ?? 'imagem', arquivo };
    });
  } catch {
    return [];
  }
};

/** @param {number|string} guardado */
export const apagarDoAparelho = async (guardado) => { try { await deleteTarefaImageOffline(guardado); } catch { /* fica para a próxima */ } };
