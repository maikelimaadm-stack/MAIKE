/**
 * MAK IA — voz natural (D-PROD-605).
 *
 * O chat lia a resposta com a voz do aparelho (Android) ou do navegador, que soa robótica. Agora o servidor
 * transforma o texto da resposta em áudio MP3 com uma voz neural em português do Brasil (Text-to-Speech do Google
 * Cloud, vozes Chirp 3: HD) e o cliente toca o áudio. Sem a chave no servidor, a rota responde
 * `ASSISTENTE_VOZ_NAO_CONFIGURADA` e o cliente segue com a voz do aparelho, calado.
 *
 * - Chave só no servidor: `GOOGLE_TTS_API_KEY`, mandada no cabeçalho `X-Goog-Api-Key` (nunca na URL nem no log).
 * - Voz: `MAK_IA_VOZ` (formato `pt-BR-<modelo>-<voz>`), senão `VOZ_PADRAO`. Valor fora do formato é ignorado.
 * - Prazo de `PRAZO_VOZ_MS` por síntese; acima disso o cliente fala com a voz do aparelho.
 * - Cache pequeno em memória (por instância do servidor): a mesma frase com a mesma voz não é sintetizada de novo.
 *   A chave do cache é um hash; o texto não fica guardado.
 * - Nada é gravado no banco e o texto nunca vai para o log (só o status HTTP da falha).
 */

import { createHash } from 'node:crypto';

import { AppError } from '../../shared/errors/AppError.js';

export const VOZ_PADRAO = 'pt-BR-Chirp3-HD-Algieba';
export const MAX_TEXTO_VOZ = 1200;
export const PRAZO_VOZ_MS = 10_000;
export const URL_SINTESE = 'https://texttospeech.googleapis.com/v1/text:synthesize';
/** Quantas falas o cache guarda (as mais recentes). */
export const CACHE_VOZ_MAX = 40;

const FORMATO_VOZ = /^pt-BR-[A-Za-z0-9-]+$/;

/** Voz em uso: `MAK_IA_VOZ` no ambiente, se tiver o formato `pt-BR-…`; senão a padrão. */
export const vozEmUso = () => {
  const v = String(process.env.MAK_IA_VOZ ?? '').trim();
  return v.length <= 64 && FORMATO_VOZ.test(v) ? v : VOZ_PADRAO;
};

/** @param {unknown} [causa] */
export const vozNaoConfigurada = (causa) =>
  new AppError('ASSISTENTE_VOZ_NAO_CONFIGURADA', 'a voz natural não está configurada neste servidor', causa === undefined ? {} : { cause: causa });

/** @param {unknown} [causa] */
export const vozIndisponivel = (causa) =>
  new AppError('ASSISTENTE_VOZ_INDISPONIVEL', 'a voz natural não respondeu agora', causa === undefined ? {} : { cause: causa });

/** @type {Map<string, string>} hash(voz + texto) → MP3 em base64 */
const cache = new Map();

/** Só testes: esvazia o cache. */
export const limparCacheDeVoz = () => cache.clear();

/** @param {string} voz @param {string} texto */
const chaveDoCache = (voz, texto) => createHash('sha256').update(`${voz}\n${texto}`).digest('hex');

/** @param {string} chave @param {string} audio */
const guardar = (chave, audio) => {
  cache.delete(chave);
  cache.set(chave, audio);
  while (cache.size > CACHE_VOZ_MAX) cache.delete(/** @type {string} */ (cache.keys().next().value));
};

/** @param {unknown} valor */
const ehBase64 = (valor) => typeof valor === 'string' && valor.length > 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(valor);

/** D-PROD-606: modelos Gemini-TTS aceitos (seguem uma instrução de estilo). */
export const MODELOS_GEMINI = Object.freeze(['gemini-2.5-flash-tts', 'gemini-2.5-pro-tts']);
/** D-PROD-606: o estilo padrão da fala quando o modelo Gemini está ligado. */
export const ESTILO_PADRAO =
  'Fale em português do Brasil, com voz calma, suave e segura, como um assistente pessoal atencioso. ' +
  'Ritmo tranquilo, sem pressa, com pausas naturais entre as frases. Tom acolhedor e confiante, nunca robótico nem animado demais. ' +
  'Números e nomes de pastos falados com clareza.';
export const MAX_ESTILO = 1000;
/** Prazo do Gemini; acima disso a mesma fala sai pela voz Chirp 3: HD. */
export const PRAZO_GEMINI_MS = 8_000;
/** Depois de a chave ser recusada para o Gemini, ele fica de lado por este tempo (a Chirp segue). */
export const PAUSA_GEMINI_MS = 10 * 60_000;

let geminiDeLadoAte = 0;

/** Só testes: volta o Gemini a ser tentado. */
export const reativarGemini = () => {
  geminiDeLadoAte = 0;
};

/**
 * D-PROD-606: o modelo com estilo, se ligado. `MAK_IA_VOZ_MODELO` = `gemini` (o mesmo que `gemini-2.5-flash-tts`) ou um de
 * `MODELOS_GEMINI`; vazio ou outro valor = só a Chirp 3: HD (sem custo extra dentro da franquia grátis).
 * @returns {string|null}
 */
export const modeloComEstilo = () => {
  const v = String(process.env.MAK_IA_VOZ_MODELO ?? '').trim().toLowerCase();
  if (v === 'gemini') return MODELOS_GEMINI[0];
  return MODELOS_GEMINI.includes(v) ? v : null;
};

/** D-PROD-606: a instrução de estilo (`MAK_IA_VOZ_ESTILO`), senão a padrão. */
export const estiloEmUso = () => {
  const v = String(process.env.MAK_IA_VOZ_ESTILO ?? '').replace(/\s+/g, ' ').trim();
  return v && v.length <= MAX_ESTILO ? v : ESTILO_PADRAO;
};

/** `pt-BR-Chirp3-HD-Algieba` → `Algieba` (o Gemini usa só o nome da voz). */
const nomeCurto = (voz) => voz.split('-').at(-1) || 'Algieba';

/**
 * Um pedido ao Text-to-Speech. Devolve o MP3 em base64 ou lança AppError (NAO_CONFIGURADA em 401/403).
 * @param {typeof fetch} buscar @param {string} chaveApi @param {object} corpoPedido @param {number} prazoMs
 */
const pedirAudio = async (buscar, chaveApi, corpoPedido, prazoMs) => {
  const cancelar = new AbortController();
  const relogio = setTimeout(() => cancelar.abort(), prazoMs);
  /** @type {any} */
  let corpo;
  try {
    const resposta = await buscar(URL_SINTESE, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', 'x-goog-api-key': chaveApi },
      body: JSON.stringify(corpoPedido),
      signal: cancelar.signal,
    });
    if (resposta.status === 401 || resposta.status === 403) {
      // Chave recusada, API desligada no projeto ou chave restrita a outra API: é configuração.
      throw vozNaoConfigurada({ status: resposta.status });
    }
    if (!resposta.ok) throw vozIndisponivel({ status: resposta.status });
    corpo = await resposta.json();
  } catch (erro) {
    if (erro instanceof AppError) throw erro;
    // Rede, prazo (AbortError) ou corpo que não é JSON. Só o nome do erro vai para a causa (sem texto nem chave).
    throw vozIndisponivel({ erro: /** @type {any} */ (erro)?.name ?? 'Error' });
  } finally {
    clearTimeout(relogio);
  }
  const audio = corpo?.audioContent;
  if (!ehBase64(audio)) throw vozIndisponivel({ motivo: 'sem audioContent' });
  return audio;
};

/**
 * Transforma o texto em MP3 (base64) com a voz natural.
 * D-PROD-606: com `MAK_IA_VOZ_MODELO=gemini`, tenta primeiro o Gemini-TTS com a instrução de estilo e a mesma voz; se ele
 * falhar ou passar do prazo, a mesma fala sai pela Chirp 3: HD. Sem a variável, só a Chirp (como na D-PROD-605).
 * @param {string} texto já validado pela rota (1..MAX_TEXTO_VOZ caracteres)
 * @param {{ fetch?: typeof fetch, prazoMs?: number, prazoGeminiMs?: number }} [opcoes] só para testes
 * @returns {Promise<{ audio: string, tipo: 'audio/mpeg', voz: string }>}
 */
export const sintetizarFala = async (texto, opcoes = {}) => {
  const chaveApi = String(process.env.GOOGLE_TTS_API_KEY ?? '').trim();
  if (!chaveApi) throw vozNaoConfigurada();
  const t = String(texto ?? '').trim().slice(0, MAX_TEXTO_VOZ);
  if (!t) throw new AppError('REQUEST_VALIDATION_FAILED', 'texto vazio');
  const voz = vozEmUso();
  const buscar = opcoes.fetch ?? globalThis.fetch;

  const modelo = modeloComEstilo();
  if (modelo && Date.now() >= geminiDeLadoAte) {
    const estilo = estiloEmUso();
    const vozGemini = `${modelo}/${nomeCurto(voz)}`;
    const chaveG = chaveDoCache(vozGemini, `${estilo}\n${t}`);
    const guardadoG = cache.get(chaveG);
    if (guardadoG) {
      guardar(chaveG, guardadoG);
      return { audio: guardadoG, tipo: 'audio/mpeg', voz: vozGemini };
    }
    try {
      const audio = await pedirAudio(
        buscar,
        chaveApi,
        {
          input: { prompt: estilo, text: t },
          voice: { languageCode: 'pt-BR', name: nomeCurto(voz), modelName: modelo },
          audioConfig: { audioEncoding: 'MP3' },
        },
        opcoes.prazoGeminiMs ?? PRAZO_GEMINI_MS,
      );
      guardar(chaveG, audio);
      return { audio, tipo: 'audio/mpeg', voz: vozGemini };
    } catch (erro) {
      // Chave sem acesso ao Gemini: deixa-o de lado por um tempo; qualquer falha cai na Chirp abaixo.
      if (erro instanceof AppError && erro.code === 'ASSISTENTE_VOZ_NAO_CONFIGURADA') geminiDeLadoAte = Date.now() + PAUSA_GEMINI_MS;
    }
  }

  const chave = chaveDoCache(voz, t);
  const guardado = cache.get(chave);
  if (guardado) {
    guardar(chave, guardado);
    return { audio: guardado, tipo: 'audio/mpeg', voz };
  }
  const audio = await pedirAudio(
    buscar,
    chaveApi,
    { input: { text: t }, voice: { languageCode: 'pt-BR', name: voz }, audioConfig: { audioEncoding: 'MP3' } },
    opcoes.prazoMs ?? PRAZO_VOZ_MS,
  );
  guardar(chave, audio);
  return { audio, tipo: 'audio/mpeg', voz };
};
