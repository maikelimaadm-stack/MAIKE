/**
 * D-PROD-604 — o que a tela mostrava quando a pessoa perguntou. Puro.
 *
 * Vai junto da pergunta como PISTA (o servidor descarta se for de outra fazenda ou antigo, e nunca grava): a
 * tela, os filtros que o assistente aplicou (`?af=`), o fuso do aparelho e o instante. Registro aberto e seleção
 * entram quando a tela publicar (`publicarContextoDaTela`); nenhuma tela publica ainda.
 */

import { PARAMETRO_FILTRO } from './filtroTela';

const PADRAO_TELA = /^[A-Za-z0-9_-]{1,80}$/;
const PADRAO_TIPO = /^[a-z][a-z0-9_]{0,59}$/;
const PADRAO_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_SELECAO = 50;

/** @type {{ tela: string, registro?: { tipo: string, id: string }, selecao?: { tipo: string, ids: string[] } } | null} */
let publicado = null;

/**
 * Uma tela diz qual registro está aberto e o que está selecionado. Só vale para ESSA tela; trocar de tela
 * esquece. `null` limpa.
 * @param {{ tela: string, registro?: { tipo: string, id: string } | null, selecao?: { tipo: string, ids: string[] } | null } | null} dados
 */
export const publicarContextoDaTela = (dados) => {
  if (!dados || !PADRAO_TELA.test(String(dados.tela ?? ''))) {
    publicado = null;
    return;
  }
  /** @type {any} */
  const p = { tela: dados.tela };
  if (dados.registro && PADRAO_TIPO.test(String(dados.registro.tipo)) && PADRAO_ID.test(String(dados.registro.id))) {
    p.registro = { tipo: dados.registro.tipo, id: dados.registro.id };
  }
  if (dados.selecao && PADRAO_TIPO.test(String(dados.selecao.tipo)) && Array.isArray(dados.selecao.ids)) {
    const ids = [...new Set(dados.selecao.ids.filter((id) => PADRAO_ID.test(String(id))))].slice(0, MAX_SELECAO);
    if (ids.length) p.selecao = { tipo: dados.selecao.tipo, ids };
  }
  publicado = p;
};

/** Filtros do assistente na URL, sem validar por tela (o servidor limpa). @param {string} search */
const filtrosDaUrl = (search) => {
  try {
    const bruto = new URLSearchParams(search || '').get(PARAMETRO_FILTRO);
    if (!bruto) return null;
    const v = JSON.parse(bruto);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};

/**
 * @param {{ empresaId: string, tela?: string|null, search?: string, fuso?: string|null, agora?: Date }} dados
 * @returns {Record<string, any> | null} `null` sem empresa (sem fazenda, nada de contexto)
 */
export const montarContextoDaTela = ({ empresaId, tela, search = '', fuso = null, agora = new Date() }) => {
  if (!empresaId) return null;
  /** @type {Record<string, any>} */
  const c = { empresa_id: String(empresaId), capturado_em: agora.toISOString() };
  if (tela && PADRAO_TELA.test(tela)) c.tela = tela;
  if (fuso) c.fuso = fuso;
  const filtros = filtrosDaUrl(search);
  if (filtros) c.filtros = filtros;
  if (publicado && publicado.tela === c.tela) {
    if (publicado.registro) c.registro = publicado.registro;
    if (publicado.selecao) c.selecao = publicado.selecao;
  }
  return c;
};
