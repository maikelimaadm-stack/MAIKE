/**
 * D-PROD-756 — a única porta para a rede da Meta: mandar mensagem e baixar a mídia que a pessoa enviou. No simulado, nada
 * sai: o que seria enviado fica em memória, para o simulador mostrar.
 */
import { createHash, randomUUID } from 'node:crypto';

const PRAZO_MS = 10_000;
const PRAZO_DA_MIDIA_MS = 20_000;
export const TAMANHO_DA_MIDIA = 3 * 1024 * 1024;
/** De onde a Meta entrega a mídia. O endereço vem na resposta dela; ainda assim, a chave só vai para estes nomes. */
const CASAS_DA_MIDIA = Object.freeze(['lookaside.fbsbx.com', 'graph.facebook.com']);

/** `quando`: `depois` (tentar de novo), `nunca` (recusado) ou `incerta` (pode ter saído). */
export class ErroDaRede extends Error {
  /** @param {'depois'|'nunca'|'incerta'} quando @param {string} codigo */
  constructor(quando, codigo) { super(`whatsapp: ${codigo}`); this.quando = quando; this.codigo = codigo; }
}
/** A mídia não pode ser usada; a mensagem é para a pessoa ler. */
export class MidiaRecusada extends Error {}

/** @typedef {{ enviar: (corpo: any) => Promise<{ id: string }>, baixar: (m: import('../../../../compartilhado/interacoes/mensagem.js').Midia) => Promise<Buffer> }} Rede */

/** @param {import('./canaisConfig.js').ConfigDoCanal} config @param {typeof fetch} [buscar] @returns {Rede} */
export const redeDaMeta = (config, buscar = fetch) => {
  const base = `https://graph.facebook.com/${config.versao}`;
  const cabecalhos = { Authorization: `Bearer ${config.chave}` };
  return {
    enviar: async (corpo) => {
      let r;
      try {
        r = await buscar(`${base}/${config.conta}/messages`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(PRAZO_MS), headers: { ...cabecalhos, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
      } catch { throw new ErroDaRede('incerta', 'sem_resposta'); }
      const lido = /** @type {any} */ (await r.json().catch(() => null));
      if (r.ok) {
        const id = lido?.messages?.[0]?.id;
        if (typeof id !== 'string') throw new ErroDaRede('incerta', 'resposta_sem_id');
        return { id };
      }
      const codigo = String(lido?.error?.code ?? r.status).slice(0, 40);
      // 5xx: a Meta pode ter aceitado antes de cair. Só o "devagar" (429) é certeza de que não saiu.
      throw new ErroDaRede(r.status === 429 ? 'depois' : r.status >= 500 ? 'incerta' : 'nunca', codigo);
    },
    baixar: async (m) => {
      if (!/^[\w.-]{1,256}$/.test(m.id)) throw new MidiaRecusada('Não consegui abrir esse arquivo. Envie de novo.');
      const pedir = async (/** @type {string} */ url) => {
        const r = await buscar(url, { redirect: 'error', signal: AbortSignal.timeout(PRAZO_DA_MIDIA_MS), headers: cabecalhos });
        if (!r.ok) throw new ErroDaRede('depois', `midia_${r.status}`);
        return r;
      };
      const ficha = /** @type {any} */ (await (await pedir(`${base}/${m.id}?phone_number_id=${config.conta}`)).json());
      if (Number(ficha?.file_size) > TAMANHO_DA_MIDIA) throw new MidiaRecusada('O arquivo passa de 3 MB. Envie um menor.');
      const casa = URL.canParse(ficha?.url) ? new URL(ficha.url) : null;
      if (casa?.protocol !== 'https:' || !CASAS_DA_MIDIA.includes(casa.hostname)) throw new ErroDaRede('nunca', 'midia_fora_da_meta');
      const bytes = Buffer.from(await (await pedir(casa.href)).arrayBuffer());
      if (bytes.length > TAMANHO_DA_MIDIA) throw new MidiaRecusada('O arquivo passa de 3 MB. Envie um menor.');
      const conferido = createHash('sha256').update(bytes).digest('hex');
      if (typeof ficha.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(ficha.sha256) && ficha.sha256.toLowerCase() !== conferido) throw new ErroDaRede('depois', 'midia_incompleta');
      return bytes;
    },
  };
};

/** O simulado: guarda o que sairia e entrega a mídia que o simulador deixou. */
export const criarRedeSimulada = () => {
  /** @type {any[]} */ const saidas = [];
  /** @type {Map<string, Buffer>} */ const midias = new Map();
  return {
    saidas, midias,
    enviar: async (/** @type {any} */ corpo) => {
      const id = `wamid.simulado-${randomUUID()}`;
      saidas.push({ id, corpo });
      if (saidas.length > 200) saidas.shift();
      return { id };
    },
    baixar: async (/** @type {any} */ m) => {
      const b = midias.get(m.id);
      if (!b) throw new MidiaRecusada('Não consegui abrir esse arquivo. Envie de novo.');
      if (b.length > TAMANHO_DA_MIDIA) throw new MidiaRecusada('O arquivo passa de 3 MB. Envie um menor.');
      return b;
    },
  };
};
export const redeSimulada = criarRedeSimulada();

/** @type {Rede|null} */
let trocada = null;
/** Só testes. @param {Rede|null} r */
export const definirRede = (r) => { trocada = r; };
/** @param {import('./canaisConfig.js').ConfigDoCanal} config @returns {Rede} */
export const redeDoCanal = (config) => trocada ?? (config.modo === 'simulado' ? redeSimulada : redeDaMeta(config));
