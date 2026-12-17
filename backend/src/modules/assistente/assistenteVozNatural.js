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

/**
 * Transforma o texto em MP3 (base64) com a voz natural.
 * @param {string} texto já validado pela rota (1..MAX_TEXTO_VOZ caracteres)
 * @param {{ fetch?: typeof fetch, prazoMs?: number }} [opcoes] `fetch` e `prazoMs` só para testes
 * @returns {Promise<{ audio: string, tipo: 'audio/mpeg', voz: string }>}
 */
export const sintetizarFala = async (texto, opcoes = {}) => {
  const chaveApi = String(process.env.GOOGLE_TTS_API_KEY ?? '').trim();
  if (!chaveApi) throw vozNaoConfigurada();
  const t = String(texto ?? '').trim().slice(0, MAX_TEXTO_VOZ);
  if (!t) throw new AppError('REQUEST_VALIDATION_FAILED', 'texto vazio');
  const voz = vozEmUso();
  const chave = chaveDoCache(voz, t);
  const guardado = cache.get(chave);
  if (guardado) {
    guardar(chave, guardado);
    return { audio: guardado, tipo: 'audio/mpeg', voz };
  }

  const buscar = opcoes.fetch ?? globalThis.fetch;
  const cancelar = new AbortController();
  const relogio = setTimeout(() => cancelar.abort(), opcoes.prazoMs ?? PRAZO_VOZ_MS);
  /** @type {any} */
  let corpo;
  try {
    const resposta = await buscar(URL_SINTESE, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', 'x-goog-api-key': chaveApi },
      body: JSON.stringify({ input: { text: t }, voice: { languageCode: 'pt-BR', name: voz }, audioConfig: { audioEncoding: 'MP3' } }),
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
  guardar(chave, audio);
  return { audio, tipo: 'audio/mpeg', voz };
};
