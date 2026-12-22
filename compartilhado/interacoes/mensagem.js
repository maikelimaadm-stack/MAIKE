/**
 * Interações — a mensagem única que todo canal entrega ao motor (D-PROD-753).
 *
 * O canal (WhatsApp, chat, o que vier) traduz o que recebeu para este formato e mais nada: não decide, não confere
 * permissão e não conhece módulo. O que não couber no formato vira `nao_suportada`, para a pessoa receber uma resposta
 * em vez de silêncio.
 */
import { ErroPlataforma } from '../plataforma/erros.js';

export const TIPOS_DE_MENSAGEM = Object.freeze(['texto', 'escolha', 'midia', 'local', 'nao_suportada']);
export const TEXTO_MAXIMO = 8000;
const ID_DE_CANAL = /^[a-z][a-z0-9_]{1,30}$/;
const MIME = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/;

/** @typedef {{ id: string, mime: string, tamanho: number|null, sha256: string|null, nome: string|null }} Midia */
/** @typedef {{ latitude: number, longitude: number, nome: string|null }} Local */
/**
 * @typedef {object} Mensagem
 * @property {string} id único no sistema inteiro: canal, conta e id do canal
 * @property {string} canal
 * @property {string} conta a ponta que recebeu (no WhatsApp, o número da empresa que opera o sistema)
 * @property {string} id_externo
 * @property {readonly string[]} remetente todas as identidades que o canal deu, da mais estável para a menos
 * @property {string} tipo
 * @property {string|null} texto
 * @property {string|null} escolha o código do botão tocado
 * @property {string|null} responde_a id externo da mensagem respondida
 * @property {Midia|null} midia
 * @property {Local|null} local
 * @property {string} enviada_em
 */

const texto = (/** @type {unknown} */ v, max = 512) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const invalida = (/** @type {string} */ m, /** @type {string} */ onde) => new ErroPlataforma('MENSAGEM_INVALIDA', m, onde);
const entre = (/** @type {unknown} */ v, /** @type {number} */ limite) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limite;

/** @param {any} m @returns {Readonly<Mensagem>} */
export const normalizarMensagem = (m) => {
  if (typeof m?.canal !== 'string' || !ID_DE_CANAL.test(m.canal)) throw invalida('canal inválido', 'canal');
  const conta = texto(m.conta, 128);
  const externo = texto(m.id_externo, 256);
  if (!conta) throw invalida('mensagem sem a conta que recebeu', 'conta');
  if (!externo) throw invalida('mensagem sem id do canal', 'id_externo');
  const remetente = [...new Set((Array.isArray(m.remetente) ? m.remetente : []).map((/** @type {unknown} */ r) => texto(r, 200)).filter(Boolean))];
  if (!remetente.length) throw invalida('mensagem sem remetente', 'remetente');
  const quando = Date.parse(m.enviada_em);
  if (Number.isNaN(quando)) throw invalida('mensagem sem hora de envio', 'enviada_em');

  const mime = texto(m.midia?.mime, 100)?.split(';')[0].trim().toLowerCase() ?? null;
  const midia = texto(m.midia?.id) && mime && MIME.test(mime)
    ? Object.freeze({ id: /** @type {string} */ (texto(m.midia.id)), mime, tamanho: Number.isSafeInteger(m.midia.tamanho) ? m.midia.tamanho : null, sha256: texto(m.midia.sha256, 100), nome: texto(m.midia.nome, 200) })
    : null;
  const local = entre(m.local?.latitude, 90) && entre(m.local?.longitude, 180) ? Object.freeze({ latitude: m.local.latitude, longitude: m.local.longitude, nome: texto(m.local.nome, 200) }) : null;
  const escrito = texto(m.texto, TEXTO_MAXIMO);
  const escolha = texto(m.escolha, 256);
  const tipo = escolha ? 'escolha' : midia ? 'midia' : local ? 'local' : escrito ? 'texto' : 'nao_suportada';
  return Object.freeze({
    id: `${m.canal}:${conta}:${externo}`, canal: m.canal, conta, id_externo: externo, remetente: Object.freeze(/** @type {string[]} */ (remetente)), tipo,
    texto: escrito, escolha, responde_a: texto(m.responde_a, 256), midia, local, enviada_em: new Date(quando).toISOString(),
  });
};
