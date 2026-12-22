/**
 * O depósito PRIVADO dos documentos da conversa (D-PROD-755). Não existe endereço público: só o servidor lê, com a chave
 * dele, depois de conferir de quem é. O caminho leva o cliente e um id sorteado; o nome que a pessoa deu fica só no banco.
 * Sem as credenciais, guarda na memória (testes); em produção, sem elas, recusa.
 */
import { env } from '../../../config/env.js';
import { AppError } from '../../../shared/errors/AppError.js';

export const DEPOSITO = 'maike-documentos';
const indisponivel = () => new AppError('ASSISTENTE_INDISPONIVEL', 'não consegui guardar o arquivo agora; tente de novo em instantes');
/** @typedef {{ aoVivo: boolean, gravar: (caminho: string, bytes: Buffer, mime: string) => Promise<void>, ler: (caminho: string) => Promise<Buffer>, remover: (caminho: string) => Promise<void> }} Deposito */

/** @returns {Deposito} */
export const depositoEmMemoria = () => {
  /** @type {Map<string, Buffer>} */
  const guardados = new Map();
  return {
    aoVivo: false,
    gravar: async (caminho, bytes) => { guardados.set(caminho, Buffer.from(bytes)); },
    ler: async (caminho) => { const b = guardados.get(caminho); if (!b) throw indisponivel(); return b; },
    remover: async (caminho) => { guardados.delete(caminho); },
  };
};

/** @param {{ base: string, chave: string, buscar?: typeof fetch }} p @returns {Deposito} */
export const depositoSupabase = ({ base, chave, buscar = fetch }) => {
  const url = (/** @type {string} */ caminho) => `${base.replace(/\/+$/, '')}/storage/v1/object/${DEPOSITO}/${caminho.split('/').map(encodeURIComponent).join('/')}`;
  const pedir = async (/** @type {string} */ metodo, /** @type {string} */ caminho, /** @type {any} */ extra = {}, aceita404 = false) => {
    let r;
    try {
      r = await buscar(url(caminho), { method: metodo, signal: AbortSignal.timeout(15_000), ...extra, headers: { Authorization: `Bearer ${chave}`, apikey: chave, ...extra.headers } });
    } catch { throw indisponivel(); }
    if (!r.ok && !(aceita404 && r.status === 404)) throw indisponivel();
    return r;
  };
  return {
    aoVivo: true,
    gravar: async (caminho, bytes, mime) => { await pedir('POST', caminho, { headers: { 'Content-Type': mime, 'x-upsert': 'false' }, body: bytes }); },
    ler: async (caminho) => Buffer.from(await (await pedir('GET', caminho)).arrayBuffer()),
    remover: async (caminho) => { await pedir('DELETE', caminho, {}, true); },
  };
};

/** @type {Deposito|null} */
let atual = null;
/** Só testes: troca o depósito. `null` volta ao de verdade. @param {Deposito|null} d */
export const definirDeposito = (d) => { atual = d; };
/** @returns {Deposito} */
export const deposito = () => {
  if (!atual) atual = env.supabaseUrl && env.supabaseServiceRoleKey ? depositoSupabase({ base: env.supabaseUrl, chave: env.supabaseServiceRoleKey }) : depositoEmMemoria();
  if (process.env.NODE_ENV === 'production' && !atual.aoVivo) throw indisponivel();
  return atual;
};
