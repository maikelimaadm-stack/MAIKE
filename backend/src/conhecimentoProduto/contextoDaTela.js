/**
 * Contexto da tela (D-PROD-604): o que a pessoa está vendo quando pergunta — tela, registro aberto, seleção,
 * filtros, fuso e o instante em que isso foi capturado. Puro.
 *
 * Regras:
 *  - o contexto é uma PISTA para entender a pergunta, nunca um fato: não vai para o banco, não vira lançamento sem
 *    a confirmação da pessoa, e o bloco do chat diz isso;
 *  - contexto de outra empresa é descartado (a pessoa trocou de fazenda), e o capturado há muito tempo (ou no
 *    futuro) também;
 *  - só passa o que o formato aceita: textos curtos, ids no formato de id, no máximo 50 itens selecionados.
 */

import { normalizarFusoIana } from '../modules/rebanhoLedger/rebanhoLedgerTempo.js';

export const VALIDADE_MS = 30 * 60 * 1000;
export const TOLERANCIA_FUTURO_MS = 2 * 60 * 1000;
export const MAX_SELECAO = 50;
export const MAX_FILTROS = 20;
const PADRAO_TELA = /^[A-Za-z0-9_-]{1,80}$/;
const PADRAO_TIPO = /^[a-z][a-z0-9_]{0,59}$/;
const PADRAO_ID = /^[A-Za-z0-9_-]{1,64}$/;
const PADRAO_CHAVE = /^[A-Za-z][A-Za-z0-9_]{0,59}$/;
const TEXTO_MAX = 120;

/** Schema do corpo (o Fastify valida a forma; `validarContexto` decide a validade). */
export const CONTEXTO_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['capturado_em', 'empresa_id'],
  properties: {
    empresa_id: { type: 'string', minLength: 1, maxLength: 64 },
    capturado_em: { type: 'string', minLength: 10, maxLength: 40 },
    tela: { type: 'string', pattern: PADRAO_TELA.source },
    fuso: { type: 'string', maxLength: 64 },
    registro: {
      type: 'object',
      additionalProperties: false,
      required: ['tipo', 'id'],
      properties: { tipo: { type: 'string', pattern: PADRAO_TIPO.source }, id: { type: 'string', pattern: PADRAO_ID.source } },
    },
    selecao: {
      type: 'object',
      additionalProperties: false,
      required: ['tipo', 'ids'],
      properties: {
        tipo: { type: 'string', pattern: PADRAO_TIPO.source },
        ids: { type: 'array', maxItems: MAX_SELECAO, items: { type: 'string', pattern: PADRAO_ID.source } },
      },
    },
    filtros: { type: 'object', maxProperties: MAX_FILTROS },
  },
});

/** Texto sem quebra de linha nem marcação, cortado. */
const limpar = (v) =>
  [...String(v)]
    .map((ch) => (ch.charCodeAt(0) < 32 || ch === '<' || ch === '>' || ch === '`' ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, TEXTO_MAX);

const valorDeFiltro = (v) => {
  if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return v;
  if (typeof v === 'string') return limpar(v);
  if (Array.isArray(v)) {
    const itens = v.slice(0, MAX_FILTROS).map(valorDeFiltro).filter((x) => x !== undefined && !Array.isArray(x));
    return itens.length ? itens : undefined;
  }
  return undefined;
};

/**
 * @param {unknown} contexto o que o navegador mandou
 * @param {{ empresaId: string, agora?: Date }} sessao a empresa da sessão (nunca a do corpo)
 * @returns {{ valido: true, contexto: any } | { valido: false, motivo: 'ausente'|'outra_empresa'|'instante_invalido'|'expirado'|'no_futuro' }}
 */
export const validarContexto = (contexto, { empresaId, agora = new Date() }) => {
  if (!contexto || typeof contexto !== 'object') return { valido: false, motivo: 'ausente' };
  const c = /** @type {any} */ (contexto);
  if (String(c.empresa_id ?? '') !== String(empresaId ?? '')) return { valido: false, motivo: 'outra_empresa' };
  const instante = Date.parse(String(c.capturado_em ?? ''));
  if (!Number.isFinite(instante)) return { valido: false, motivo: 'instante_invalido' };
  const idade = agora.getTime() - instante;
  if (idade > VALIDADE_MS) return { valido: false, motivo: 'expirado' };
  if (idade < -TOLERANCIA_FUTURO_MS) return { valido: false, motivo: 'no_futuro' };

  /** @type {any} */
  const limpo = { capturado_em: new Date(instante).toISOString() };
  if (typeof c.tela === 'string' && PADRAO_TELA.test(c.tela)) limpo.tela = c.tela;
  const fuso = normalizarFusoIana(c.fuso);
  if (fuso) limpo.fuso = fuso;
  if (c.registro && PADRAO_TIPO.test(String(c.registro.tipo)) && PADRAO_ID.test(String(c.registro.id))) {
    limpo.registro = { tipo: c.registro.tipo, id: c.registro.id };
  }
  if (c.selecao && PADRAO_TIPO.test(String(c.selecao.tipo)) && Array.isArray(c.selecao.ids)) {
    const ids = [...new Set(c.selecao.ids.filter((id) => PADRAO_ID.test(String(id))))].slice(0, MAX_SELECAO);
    if (ids.length) limpo.selecao = { tipo: c.selecao.tipo, ids };
  }
  if (c.filtros && typeof c.filtros === 'object' && !Array.isArray(c.filtros)) {
    /** @type {Record<string, any>} */
    const filtros = {};
    for (const [k, v] of Object.entries(c.filtros).slice(0, MAX_FILTROS)) {
      if (!PADRAO_CHAVE.test(k)) continue;
      const val = valorDeFiltro(v);
      if (val !== undefined && val !== '') filtros[k] = val;
    }
    if (Object.keys(filtros).length) limpo.filtros = filtros;
  }
  return { valido: true, contexto: limpo };
};

/** Bloco para a mensagem do chat. Diz com todas as letras que é pista, não fato. */
export const blocoDeContexto = (contexto) =>
  contexto
    ? `<contexto_da_tela confirmado="nao">\n${JSON.stringify(contexto)}\n</contexto_da_tela>\n` +
      'Isto é o que a tela mostrava quando a pessoa perguntou. Use para entender a pergunta; não trate como fato ' +
      'gravado: confira com uma consulta antes de afirmar e só lance com a confirmação da pessoa.\n\n'
    : '';
