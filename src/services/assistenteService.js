/**
 * D-PROD-230 — Assistente só de leitura: o que a UI usa (a UI importa service, nunca a API).
 */
import { perguntarAoAssistente, perguntarAoAssistenteAoVivo, confirmarLancamentoDoAssistente, cancelarLancamentoDoAssistente, listarAvisosDoAssistente, vozNaturalDoAssistente, carregarConversaDoAssistente, novaConversaDoAssistente, estadoConversaAoVivo, abrirConversaAoVivo, encerrarConversaAoVivo } from '@/apis/assistente';
import { montarContextoDaTela } from '@/domain/assistente/contextoDaTela';
import { conversaDaTela, valeDaTela } from '@/domain/assistente/conversaDaTela';
import { t } from '@/lib/i18n';

/** Fuso do aparelho (IANA), ou nada. */
const fusoDoAparelho = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
};

/**
 * D-PROD-604: a pergunta leva o que a tela mostrava (pista, nunca gravada). Quem chamou pode mandar o próprio.
 * @param {any} dados
 */
const comContexto = (dados) =>
  dados?.contexto
    ? dados
    : {
        ...dados,
        contexto: montarContextoDaTela({ empresaId: dados?.empresa_id, tela: dados?.tela, search: globalThis.location?.search ?? '', fuso: fusoDoAparelho() }) ?? undefined,
      };

/** @param {Parameters<typeof perguntarAoAssistente>[0]} dados */
export const perguntarAssistente = (dados) => perguntarAoAssistente(comContexto(dados));

/**
 * Resposta aparecendo enquanto é escrita. Se o fluxo falhar ANTES de chegar qualquer
 * coisa (rede, proxy que não deixa passar), repete pela rota sem fluxo. Cancelado por
 * quem chamou, não repete.
 * D-PROD-743: a tela aberta responde primeiro, quando a frase é dela (MAK Studio).
 * @param {Parameters<typeof perguntarAoAssistente>[0]} dadosDaTela
 * @param {{ aoTexto?: (t: string) => void, aoFerramenta?: (nome: string) => void, aoAcao?: (acao: any) => void, signal?: AbortSignal }} [opcoes]
 */
export const perguntarAssistenteAoVivo = async (dadosDaTela, opcoes = {}) => {
  const daTela = conversaDaTela()?.dizer(String(dadosDaTela?.pergunta ?? ''));
  if (daTela) return daTela;
  const dados = comContexto(dadosDaTela);
  try {
    return await perguntarAoAssistenteAoVivo(dados, opcoes);
  } catch (erro) {
    if (opcoes.signal?.aborted || /** @type {any} */ (erro)?.recebeuAlgo) throw erro;
    const resultado = await perguntarAoAssistente(dados, { signal: opcoes.signal });
    // Parar durante a repetição: nada de resposta "concluída" depois do cancelamento.
    if (opcoes.signal?.aborted) throw Object.assign(new Error('requisição cancelada'), { name: 'AbortError' });
    return resultado;
  }
};

/**
 * D-PROD-596 — grava o lançamento que a pessoa conferiu no cartão. @param {string} vale
 * @returns {Promise<{ lancado?: boolean, mensagem?: string, registro?: { numero?: any }, no_studio?: import('@/domain/assistente/noStudio').NoStudio }>}
 */
export const confirmarLancamento = (vale) => {
  if (!valeDaTela(vale)) return confirmarLancamentoDoAssistente({ vale });
  const tela = conversaDaTela();
  return tela ? tela.confirmar() : Promise.resolve({ lancado: false, mensagem: t("studio.abraDeNovoOMakStudio", "Abra de novo o MAK Studio e peça outra vez. Nada foi gravado.") });
};

/** D-PROD-628 — cancelar o cartão também no servidor (outra aba não confirma mais). Nunca lança erro. @param {string} vale */
export const cancelarLancamento = (vale) => {
  if (!valeDaTela(vale)) return cancelarNoServidor(vale);
  conversaDaTela()?.cancelar();
  return Promise.resolve({ cancelado: true });
};
const cancelarNoServidor = (/** @type {string} */ vale) => (vale ? cancelarLancamentoDoAssistente({ vale }).catch(() => ({ cancelado: false })) : Promise.resolve({ cancelado: false }));

/** D-PROD-599 — os avisos das automações da fazenda (mais novos primeiro). @param {string} empresaId */
export const listarAvisos = (empresaId) => listarAvisosDoAssistente({ empresa_id: empresaId, limite: 20 });

/**
 * D-PROD-605 — o texto da resposta em voz natural (MP3 em base64). Quem chama cai na voz do aparelho se falhar.
 * @param {string} texto @param {{ signal?: AbortSignal }} [opcoes]
 */
export const vozNaturalDaResposta = (texto, opcoes = {}) => vozNaturalDoAssistente({ texto }, opcoes);

/** D-PROD-623 — a conversa guardada no servidor desta pessoa na fazenda (falas e cartões que ainda valem). @param {string} empresaId */
export const carregarConversa = (empresaId) => carregarConversaDoAssistente({ empresa_id: empresaId });

/** D-PROD-623 — começa uma conversa nova (apaga a guardada nesta fazenda). @param {string} empresaId */
export const novaConversa = (empresaId) => novaConversaDoAssistente({ empresa_id: empresaId });

/** D-PROD-639: conversa ao vivo (piloto). */
export const conversaAoVivoDisponivel = () => estadoConversaAoVivo();
/** @param {string} empresaId @param {string} sdp */
export const abrirConversaAoVivoNaFazenda = (empresaId, sdp) => abrirConversaAoVivo({ empresa_id: empresaId, sdp });
/** @param {string} id @param {string} [motivo] */
export const encerrarConversaAoVivoNoServidor = (id, motivo) => encerrarConversaAoVivo(id, motivo).catch(() => ({ encerrada: false }));
