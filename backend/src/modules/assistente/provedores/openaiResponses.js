/**
 * MAK IA — caminho pela OpenAI (Responses API), D-PROD-624 (P1, texto) e D-PROD-625 (P2, leitura).
 *
 * P1: só conversa, nenhuma ferramenta é enviada e qualquer pedido de função que chegue é bloqueado (nunca roda).
 * P2: com `ferramentas`, a rodada devolve as chamadas de função da resposta CONCLUÍDA (nunca executa nada aqui;
 * quem valida e executa é o serviço). Chamada de outro tipo (custom_tool_call, web_search_call…) segue bloqueada.
 * `store: false`: o histórico é do MAIKE, não fica guardado no provedor.
 * Host fixo (`baseURL` explícito): a variável OPENAI_BASE_URL do ambiente nunca troca o destino.
 * Sem novas tentativas automáticas do SDK (`maxRetries: 0`) e sem cair para o legado: um provedor por pergunta.
 * Exatamente UM desfecho por chamada: o primeiro evento final vence; fluxo que acaba sem evento final é falha.
 */

import { AppError } from '../../../shared/errors/AppError.js';

export const HOST_OPENAI = 'https://api.openai.com/v1';
/** Teto da resposta de texto (tokens de saída). */
export const MAX_SAIDA_TEXTO = 1200;
/** Teto por rodada com ferramentas de leitura (texto + argumentos + margem de raciocínio). */
export const MAX_SAIDA_LEITURA = 3000;
/** D-PROD-762: um módulo inteiro (vinte campos com opções e regras) não cabe no teto da leitura, e resposta cortada não roda nada. */
export const MAX_SAIDA_CONSTRUCAO = 8000;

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
 * O SDK só é carregado aqui, na primeira pergunta: a partida do servidor não paga por ele.
 * @param {{ timeoutMs: number }} op
 * @returns {Promise<any>}
 */
export const criarClienteOpenAI = async ({ timeoutMs }) => {
  if (fabricaDeTeste) return fabricaDeTeste();
  const apiKey = String(process.env.OPENAI_API_KEY ?? '').trim();
  if (!apiKey) throw naoConfigurado();
  const { default: OpenAI } = await import('openai');
  return new OpenAI({ apiKey, baseURL: HOST_OPENAI, maxRetries: 0, timeout: timeoutMs });
};

/** Estimativa conservadora de tokens de um texto (3 caracteres por token, para cima). */
export const estimarTokens = (texto) => Math.ceil(String(texto ?? '').length / 3);

/**
 * @typedef {{ call_id: string, name: string, arguments: string, status: string | null }} ChamadaDeFuncao
 * @typedef {{ status: 'concluida' | 'recusada' | 'incompleta', texto: string, recusa: string, motivo: string | null, resposta: { model?: string, usage?: any, output?: any[] } | null, funcoesBloqueadas: number, chamadas: ChamadaDeFuncao[] }} Desfecho
 */

/**
 * Chamadas de função da resposta final (só `function_call`; a ordem é a de `output`).
 * Nada é executado aqui. Resposta não concluída não tem chamadas válidas.
 * @param {any} resposta
 * @returns {ChamadaDeFuncao[]}
 */
export const chamadasDaResposta = (resposta) =>
  (Array.isArray(resposta?.output) ? resposta.output : [])
    .filter((item) => item?.type === 'function_call')
    .map((item) => ({
      call_id: typeof item.call_id === 'string' ? item.call_id : '',
      name: typeof item.name === 'string' ? item.name : '',
      arguments: typeof item.arguments === 'string' ? item.arguments : '',
      status: typeof item.status === 'string' ? item.status : null,
    }));

/**
 * Pede uma rodada, em fluxo. `aoTexto` recebe só texto de resposta (nunca a recusa nem argumentos de função).
 * @param {any} cliente
 * @param {{ modelo: string, instrucoes: string, entrada: any[], maxSaida?: number, ferramentas?: any[], incluirRaciocinio?: boolean }} pedido
 * @param {{ aoTexto?: (t: string) => void, sinal?: AbortSignal, timeoutMs: number }} op
 * @returns {Promise<Desfecho>}
 */
export const responderTexto = async (cliente, pedido, op) => {
  const comFerramentas = Array.isArray(pedido.ferramentas) && pedido.ferramentas.length > 0;
  /** @type {Record<string, any>} */
  const params = {
    model: pedido.modelo,
    instructions: pedido.instrucoes,
    input: pedido.entrada,
    stream: true,
    store: false,
    max_output_tokens: pedido.maxSaida ?? MAX_SAIDA_TEXTO,
  };
  if (comFerramentas) {
    params.tools = pedido.ferramentas;
    params.tool_choice = 'auto';
    params.parallel_tool_calls = true;
  }
  // Sem guardar no provedor, o raciocínio só volta para a próxima rodada cifrado (quando o modelo usa).
  if (pedido.incluirRaciocinio) params.include = ['reasoning.encrypted_content'];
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
        case 'response.output_item.added': {
          // Pedido de função/ferramenta: sem ferramentas (P1) nenhum roda; com ferramentas (P2) só function_call
          // segue para o serviço validar. Os argumentos que chegam em pedaços nunca são lidos aqui.
          const tipo = String(evento.item?.type ?? '');
          if (/_call$/.test(tipo) && !(comFerramentas && tipo === 'function_call')) funcoesBloqueadas += 1;
          break;
        }
        case 'response.completed':
          fim = {
            status: recusa ? 'recusada' : 'concluida',
            texto,
            recusa,
            motivo: null,
            resposta: evento.response ?? null,
            funcoesBloqueadas,
            chamadas: comFerramentas && !recusa ? chamadasDaResposta(evento.response) : [],
          };
          break;
        case 'response.incomplete':
          // Incompleta continua incompleta, mesmo com argumentos que pareçam JSON válido: nenhuma chamada sai daqui.
          fim = { status: 'incompleta', texto, recusa, motivo: evento.response?.incomplete_details?.reason ?? 'incompleta', resposta: evento.response ?? null, funcoesBloqueadas, chamadas: [] };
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
