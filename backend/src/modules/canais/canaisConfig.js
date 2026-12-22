/**
 * D-PROD-756 — as chaves do canal WhatsApp. Desligado por padrão.
 *
 * `MAK_IA_WHATSAPP_MODO`: `simulado` (nada sai para a rede), `teste` (número de teste da Meta) ou `producao`. Fora do
 * simulado, faltando qualquer credencial o canal inteiro fica desligado: nunca meio ligado. Só quem está em
 * `MAK_IA_WHATSAPP_PILOTO` liga o número e conversa.
 * `MAK_IA_WHATSAPP_MODELO_AVISO` (`nome:idioma`, como `avisos_do_sistema:pt_BR`) é o modelo aprovado pela Meta para avisar quem
 * não conversa há 24 h; sem ele, esses avisos ficam só no sistema.
 * `MAK_IA_WHATSAPP_NUMERO` é o número do MAK IA como a pessoa o vê (para onde ela manda o código); não é segredo.
 */
import { randomBytes } from 'node:crypto';

export const CANAL = 'whatsapp';
export const MODOS = Object.freeze(['simulado', 'teste', 'producao']);
/** No simulado o segredo nasce com o processo: ninguém de fora consegue assinar um aviso. */
const SEGREDO_DO_SIMULADO = randomBytes(32).toString('hex');
const lido = (/** @type {any} */ env, /** @type {string} */ nome) => String(env[nome] ?? '').trim();

/** @typedef {{ modo: 'simulado'|'teste'|'producao', piloto: ReadonlySet<string>, conta: string, segredo: string, senhaDoDesafio: string, chave: string, versao: string, endereco: string, modeloDeAviso: { nome: string, idioma: string }|null, numero: string }} ConfigDoCanal */

/** `null` = desligado. @param {any} [env] @returns {ConfigDoCanal|null} */
export const configDoCanal = (env = process.env) => {
  const modo = lido(env, 'MAK_IA_WHATSAPP_MODO').toLowerCase();
  if (!MODOS.includes(modo)) return null;
  const piloto = new Set(lido(env, 'MAK_IA_WHATSAPP_PILOTO').split(',').map((x) => x.trim()).filter(Boolean));
  const endereco = /^https:\/\/[a-z0-9.-]+(\/[a-z0-9/_-]*)?$/i.test(lido(env, 'MAK_IA_WHATSAPP_ENDERECO')) ? lido(env, 'MAK_IA_WHATSAPP_ENDERECO').replace(/\/+$/, '') : '';
  const m = /^([a-z0-9_]{1,512}):([a-z]{2,3}(?:_[A-Z]{2})?)$/.exec(lido(env, 'MAK_IA_WHATSAPP_MODELO_AVISO'));
  const modeloDeAviso = m ? { nome: m[1], idioma: m[2] } : null;
  const numero = /^\+?[\d ()-]{8,30}$/.test(lido(env, 'MAK_IA_WHATSAPP_NUMERO')) ? lido(env, 'MAK_IA_WHATSAPP_NUMERO') : '';
  if (modo === 'simulado') return { modo, piloto, modeloDeAviso, numero, conta: 'simulado', segredo: SEGREDO_DO_SIMULADO, senhaDoDesafio: '', chave: '', versao: '', endereco: '' };
  const c = { modo: /** @type {'teste'|'producao'} */ (modo), piloto, modeloDeAviso, numero, conta: lido(env, 'WHATSAPP_PHONE_NUMBER_ID'), segredo: lido(env, 'WHATSAPP_APP_SECRET'), senhaDoDesafio: lido(env, 'WHATSAPP_VERIFY_TOKEN'), chave: lido(env, 'WHATSAPP_ACCESS_TOKEN'), versao: lido(env, 'WHATSAPP_GRAPH_VERSION'), endereco };
  return /^\d{5,30}$/.test(c.conta) && c.segredo && c.senhaDoDesafio && c.chave && /^v\d{1,3}\.\d$/.test(c.versao) ? c : null;
};

export const noPiloto = (/** @type {ConfigDoCanal|null} */ config, /** @type {string|undefined} */ usuarioId) => Boolean(config && usuarioId && config.piloto.has(String(usuarioId)));
