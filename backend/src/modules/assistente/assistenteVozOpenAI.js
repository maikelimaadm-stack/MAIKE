/**
 * MAK IA P7 (D-PROD-630) — voz e áudio curto pela OpenAI, desligados por padrão.
 *
 * - Fala (TTS): com `MAK_IA_VOZ_PROVEDOR=openai` e `MAK_IA_OPENAI_ENABLED=true`, a rota `/assistente/voz` devolve o MP3
 *   da OpenAI (`gpt-4o-mini-tts`), no MESMO formato de antes (`{ audio, tipo: 'audio/mpeg', voz }`). Não precisa de
 *   `GOOGLE_TTS_API_KEY`. Com `MAK_IA_VOZ_PROVEDOR=aparelho`, a rota responde 503 e o cliente fala com a voz do aparelho.
 * - Transcrição avulsa: com `MAK_IA_TRANSCRICAO=openai` e a OpenAI ligada, `/assistente/transcrever` recebe um áudio curto
 *   (base64, até `MAX_AUDIO_BYTES`) e devolve só o texto (`gpt-4o-mini-transcribe`, pt). O texto volta ao cliente, que o
 *   manda como uma pergunta normal. Sem WebRTC.
 * - Cota: antes de cada chamada paga, os mesmos limites do chat (`conferirLimites`); depois, o custo estimado entra no
 *   teto de 30 dias (`registrarUso`, desfecho `voz`/`transcricao`, que não conta como pergunta).
 * - Nada de áudio nem texto vai para o log ou para o banco: só números (custo, tamanho).
 * - Nunca chama dois provedores em paralelo: a fala usa um só provedor por vez.
 */

import { AppError } from '../../shared/errors/AppError.js';
import { registrarUso, conferirLimites, usoVazio } from './assistenteCusto.js';
import { criarClienteOpenAI, estimarTokens } from './provedores/openaiResponses.js';
import { pilotoOpenAI } from './provedores/registro.js';
import { vozIndisponivel, vozNaoConfigurada, MAX_TEXTO_VOZ } from './assistenteVozNatural.js';

export const MODELO_FALA_OPENAI = 'gpt-4o-mini-tts';
export const MODELO_TRANSCRICAO_OPENAI = 'gpt-4o-mini-transcribe';
export const VOZES_OPENAI = Object.freeze(['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse']);
export const VOZ_OPENAI_PADRAO = 'sage';
export const INSTRUCAO_FALA =
  'Fale em português do Brasil, com voz calma e segura, ritmo tranquilo e pausas naturais. Números e nomes de pastos com clareza.';
export const PRAZO_FALA_OPENAI_MS = 10_000;
export const PRAZO_TRANSCRICAO_MS = 15_000;
/** Áudio curto: até ~1 MB (cerca de 1 minuto em webm/m4a). */
export const MAX_AUDIO_BYTES = 1024 * 1024;
export const TIPOS_AUDIO = Object.freeze({
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
});
/** Preço estimado (US$): fala ~US$0,015/min (~900 caracteres/min); transcrição ~US$0,003/min (~1 MB/min, conservador). */
export const CUSTO_FALA_POR_CARACTERE = 0.015 / 900;
export const CUSTO_TRANSCRICAO_POR_BYTE = 0.003 / (512 * 1024);

const openaiLigada = () => String(process.env.MAK_IA_OPENAI_ENABLED ?? '').trim() === 'true';

/** `google` (padrão, D-PROD-605), `openai` ou `aparelho`. */
export const provedorDeVoz = (usuarioId = undefined) => {
  const v = String(process.env.MAK_IA_VOZ_PROVEDOR ?? '').trim().toLowerCase();
  if (v === 'openai') {
    if (!openaiLigada()) return 'aparelho';
    // D-PROD-635: com piloto (MAK_IA_OPENAI_PILOTO), só essas pessoas ouvem a voz da OpenAI; as outras seguem com a
    // voz do aparelho, como antes.
    const piloto = pilotoOpenAI();
    if (piloto.size && usuarioId !== undefined && !piloto.has(String(usuarioId))) return 'aparelho';
    return 'openai';
  }
  if (v === 'aparelho') return 'aparelho';
  return 'google';
};

export const transcricaoLigada = () => String(process.env.MAK_IA_TRANSCRICAO ?? '').trim().toLowerCase() === 'openai' && openaiLigada();

export const vozOpenAIEmUso = () => {
  const v = String(process.env.MAK_IA_VOZ_OPENAI ?? '').trim().toLowerCase();
  return VOZES_OPENAI.includes(v) ? v : VOZ_OPENAI_PADRAO;
};

export const transcricaoDesligada = () => new AppError('ASSISTENTE_TRANSCRICAO_DESLIGADA', 'a transcrição de áudio não está ligada neste servidor');

/** @param {any} contexto @param {string|null} empresaId @param {'voz'|'transcricao'} desfecho @param {string} modelo @param {number} custo @param {number} entrada */
const anotarUso = async (contexto, empresaId, desfecho, modelo, custo, entrada) => {
  if (!contexto) return;
  const uso = { ...usoVazio(), chamadas: 1, entrada, custo_usd: custo, modelos: [modelo], incerta: true };
  try {
    await registrarUso(contexto, uso, { empresa_id: /** @type {any} */ (empresaId), desfecho, provedor: 'openai' });
  } catch {
    // A conta de uso não derruba a resposta; o áudio já foi gerado.
  }
};

/**
 * Fala pela OpenAI. Mesmo retorno da voz Google.
 * @param {string} texto
 * @param {{ contexto?: any, empresaId?: string|null, prazoMs?: number }} [opcoes]
 * @returns {Promise<{ audio: string, tipo: 'audio/mpeg', voz: string }>}
 */
export const sintetizarFalaOpenAI = async (texto, opcoes = {}) => {
  const t = String(texto ?? '').trim().slice(0, MAX_TEXTO_VOZ);
  if (!t) throw new AppError('REQUEST_VALIDATION_FAILED', 'texto vazio');
  if (opcoes.contexto) await conferirLimites(opcoes.contexto);
  let cliente;
  try {
    cliente = await criarClienteOpenAI({ timeoutMs: opcoes.prazoMs ?? PRAZO_FALA_OPENAI_MS });
  } catch (erro) {
    throw vozNaoConfigurada({ erro: /** @type {any} */ (erro)?.code ?? 'Error' });
  }
  const voz = vozOpenAIEmUso();
  let bytes;
  try {
    const resposta = await cliente.audio.speech.create({ model: MODELO_FALA_OPENAI, voice: voz, input: t, instructions: INSTRUCAO_FALA, response_format: 'mp3' });
    bytes = Buffer.from(await resposta.arrayBuffer());
  } catch (erro) {
    const status = /** @type {any} */ (erro)?.status;
    if (status === 401 || status === 403) throw vozNaoConfigurada({ status });
    throw vozIndisponivel({ erro: /** @type {any} */ (erro)?.name ?? 'Error', ...(status ? { status } : {}) });
  }
  if (!bytes.length) throw vozIndisponivel({ motivo: 'audio vazio' });
  await anotarUso(opcoes.contexto, opcoes.empresaId ?? null, 'voz', MODELO_FALA_OPENAI, t.length * CUSTO_FALA_POR_CARACTERE, estimarTokens(t));
  return { audio: bytes.toString('base64'), tipo: 'audio/mpeg', voz: `openai/${voz}` };
};

/**
 * Transcreve um áudio curto. Devolve só o texto.
 * @param {{ audio: string, tipo: string }} entrada base64 + tipo MIME (já validados pela rota)
 * @param {{ contexto?: any, empresaId?: string|null, prazoMs?: number }} [opcoes]
 * @returns {Promise<{ texto: string }>}
 */
export const transcreverAudio = async (entrada, opcoes = {}) => {
  if (!transcricaoLigada()) throw transcricaoDesligada();
  const tipo = String(entrada?.tipo ?? '').toLowerCase().split(';')[0].trim();
  const extensao = /** @type {Record<string,string>} */ (TIPOS_AUDIO)[tipo];
  if (!extensao) throw new AppError('REQUEST_VALIDATION_FAILED', 'tipo de áudio não aceito');
  const bytes = Buffer.from(String(entrada?.audio ?? ''), 'base64');
  if (!bytes.length) throw new AppError('REQUEST_VALIDATION_FAILED', 'áudio vazio');
  if (bytes.length > MAX_AUDIO_BYTES) throw new AppError('REQUEST_VALIDATION_FAILED', 'áudio longo demais; grave um trecho mais curto');
  if (opcoes.contexto) await conferirLimites(opcoes.contexto);
  let cliente;
  try {
    cliente = await criarClienteOpenAI({ timeoutMs: opcoes.prazoMs ?? PRAZO_TRANSCRICAO_MS });
  } catch {
    throw transcricaoDesligada();
  }
  let texto;
  try {
    const { toFile } = await import('openai');
    const arquivo = await toFile(bytes, `audio.${extensao}`, { type: tipo });
    const r = await cliente.audio.transcriptions.create({ file: arquivo, model: MODELO_TRANSCRICAO_OPENAI, language: 'pt', response_format: 'json' });
    texto = String(/** @type {any} */ (r)?.text ?? '').replace(/\s+/g, ' ').trim();
  } catch (erro) {
    const status = /** @type {any} */ (erro)?.status;
    if (status === 401 || status === 403) throw transcricaoDesligada();
    throw new AppError('ASSISTENTE_INDISPONIVEL', 'não consegui entender o áudio agora; tente de novo ou digite', {
      cause: { erro: /** @type {any} */ (erro)?.name ?? 'Error', ...(status ? { status } : {}) },
    });
  }
  await anotarUso(opcoes.contexto, opcoes.empresaId ?? null, 'transcricao', MODELO_TRANSCRICAO_OPENAI, bytes.length * CUSTO_TRANSCRICAO_POR_BYTE, 0);
  return { texto: texto.slice(0, 2000) };
};
