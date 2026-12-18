/**
 * MAK IA — caminho de texto pela OpenAI (Responses API), D-PROD-624 (P1).
 *
 * Só conversa: nenhuma ferramenta é enviada, e qualquer pedido de função que chegue é bloqueado (nunca roda).
 * `store: false`: o histórico é do MAIKE, não fica guardado no provedor.
 * Host fixo (`baseURL` explícito): a variável OPENAI_BASE_URL do ambiente nunca troca o destino.
 * Sem novas tentativas automáticas do SDK (`maxRetries: 0`) e sem cair para o legado: um provedor por pergunta.
 * Exatamente UM desfecho por chamada: o primeiro evento final vence; fluxo que acaba sem evento final é falha.
 */

import OpenAI from 'openai';
import { AppError } from '../../../shared/errors/AppError.js';

export const HOST_OPENAI = 'https://api.openai.com/v1';
/** Teto da resposta de texto (tokens de saída). */
export const MAX_SAIDA_TEXTO = 1200;

/** @type {(() => any) | null} */
let fabricaDeTeste = null;

/** Só testes: troca o cliente da OpenAI por um falso. `null` volta ao real. */
export const definirFabricaClienteOpenAI = (fabrica) => {
  fabricaDeTeste = fabrica;
};

const naoConfigurado = () => new AppError('ASSISTENTE_NAO_CONFIGURADO', 'o assistente não está configurado neste servidor');
const indisponivel = (causa) =>
  new AppError('ASSISTENTE_INDISPONIVEL', 'o assistente não respondeu agora; tente de novo em instantes', causa ? { cause: causa } : undefined);

/**
 * @param {{ timeoutMs: number }} op
 */
export const criarClienteOpenAI = ({ timeoutMs }) => {
  if (fabricaDeTeste) return fabricaDeTeste();
  const apiKey = String(process.env.OPENAI_API_KEY ?? '').trim();
  if (!apiKey) throw naoConfigurado();
  return new OpenAI({ apiKey, baseURL: HOST_OPENAI, maxRetries: 0, timeout: timeoutMs });
};

/** Estimativa conservadora de tokens de um texto (3 caracteres por token, para cima). */
export const estimarTokens = (texto) => Math.ceil(String(texto ?? '').length / 3);

/**
 * @typedef {{ status: 'concluida' | 'recusada' | 'incompleta', texto: string, recusa: string, motivo: string | null, resposta: { model?: string, usage?: any } | null, funcoesBloqueadas: number }} Desfecho
 */

/**
 * Pede uma resposta de texto, em fluxo. `aoTexto` recebe só texto de resposta (nunca a recusa nem argumentos de função).
 * @param {any} cliente
 * @param {{ modelo: string, instrucoes: string, entrada: Array<{role: 'user'|'assistant', content: string}>, maxSaida?: number }} pedido
 * @param {{ aoTexto?: (t: string) => void, sinal?: AbortSignal, timeoutMs: number }} op
 * @returns {Promise<Desfecho>}
 */
export const responderTexto = async (cliente, pedido, op) => {
  const params = {
    model: pedido.modelo,
    instructions: pedido.instrucoes,
    input: pedido.entrada,
    stream: true,
    store: false,
    max_output_tokens: pedido.maxSaida ?? MAX_SAIDA_TEXTO,
  };
  let fluxo;
  try {
    fluxo = await cliente.responses.create(params, { timeout: op.timeoutMs, maxRetries: 0, ...(op.sinal ? { signal: op.sinal } : {}) });
  } catch (erro) {
    throw traduzirErro(erro);
  }

  let texto = '';
  let recusa = '';
  let funcoesBloqueadas = 0;
  /** @type {Desfecho | null} */
  let fim = null;
  try {
    for await (const evento of fluxo) {
      if (fim) continue; // depois do primeiro evento final, nada mais conta
      switch (evento?.type) {
        case 'response.output_text.delta':
          if (typeof evento.delta === 'string' && evento.delta) {
            texto += evento.delta;
            op.aoTexto?.(evento.delta);
          }
          break;
        case 'response.refusal.delta':
          if (typeof evento.delta === 'string') recusa += evento.delta;
          break;
        case 'response.output_item.added':
          // Pedido de função/ferramenta (function_call, custom_tool_call, …): P1 não executa nenhum.
          if (/_call$/.test(String(evento.item?.type ?? ''))) funcoesBloqueadas += 1;
          break;
        case 'response.completed':
          fim = { status: recusa ? 'recusada' : 'concluida', texto, recusa, motivo: null, resposta: evento.response ?? null, funcoesBloqueadas };
          break;
        case 'response.incomplete':
          fim = { status: 'incompleta', texto, recusa, motivo: evento.response?.incomplete_details?.reason ?? 'incompleta', resposta: evento.response ?? null, funcoesBloqueadas };
          break;
        case 'response.failed': {
          const e = indisponivel();
          /** @type {any} */ (e).resposta = evento.response ?? null;
          throw e;
        }
        case 'error':
          throw indisponivel();
        default:
          break;
      }
    }
  } catch (erro) {
    if (erro instanceof AppError) throw erro;
    throw traduzirErro(erro);
  }
  if (!fim) {
    // Fluxo que acabou sem evento final (conexão caiu, cancelado): falha, nunca resposta parcial como se fosse inteira.
    if (op.sinal?.aborted) throw indisponivel();
    const e = indisponivel();
    /** @type {any} */ (e).interrompido = true;
    throw e;
  }
  return fim;
};

/** @param {any} erro */
const traduzirErro = (erro) => {
  if (erro instanceof AppError) return erro;
  const status = Number(erro?.status);
  if (status === 401) return naoConfigurado();
  return indisponivel(erro);
};
