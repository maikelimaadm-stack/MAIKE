/** MAK Studio (D-PROD-785) — as outras formas de ver o que foi lançado: o quadro por etapa ou lista, e o calendário. */
import { hojeNoFuso } from '@/lib/diaCivil';
import { t } from '@/lib/i18n';
import { semAUnidade, valorNoRegistro } from './usoNaTela';
import { decimal } from '../../../compartilhado/plataforma/index.js';
import { MODOS_DA_LISTA, campoDe, camposVivos, etapasDe } from '../../../compartilhado/makStudio/definicao.js';
import { etapaDoRegistro } from '../../../compartilhado/makStudio/etapas.js';
import { motorDe } from '../../../compartilhado/makStudio/motor.js';
import { tipoDe, vazio } from '../../../compartilhado/makStudio/tipos.js';

/** @typedef {{ visao?: string, quadro_por?: string, calendario_por?: string }} VisaoGuardada */

const chaveDaVisao = (/** @type {string} */ moduloId) => `visao_modulo_${moduloId}`;
/** Como a pessoa deixou este módulo neste aparelho. @param {string} moduloId @returns {VisaoGuardada} */
export const lerVisao = (moduloId) => {
  try {
    const v = JSON.parse(window.localStorage.getItem(chaveDaVisao(moduloId)) ?? '{}');
    return v && [...MODOS_DA_LISTA, 'painel'].includes(v.visao) ? v : {};
  } catch { return {}; }
};
/** @param {string} moduloId @param {VisaoGuardada} visao */
export const guardarVisao = (moduloId, visao) => { try { window.localStorage.setItem(chaveDaVisao(moduloId), JSON.stringify(visao)); } catch { /* sem armazenamento, vale até sair da tela */ } };

/** A soma de um campo; o que foi cancelado não conta. @param {Record<string, any>} def @param {string} id @param {any[]} linhas */
export const somaDoCampo = (def, id, linhas) => {
  const campo = campoDe(def, id);
  const valores = linhas.filter((r) => r.situacao !== 'cancelado').map((r) => r.valores?.[id]).filter((v) => !vazio(v));
  const soma = decimal.escreverDecimal(valores.reduce((x, v) => decimal.somar(x, decimal.lerDecimal(String(v))), decimal.lerDecimal('0')));
  return { id, rotulo: semAUnidade(campo?.rotulo), texto: valorNoRegistro(campo, soma, { comUnidade: true }) };
};

/** A coluna de quem está sem preencher. */
export const SEM_VALOR = '#sem';
/** Em que coluna o registro está. @param {Record<string, any>} def @param {string} campoId @param {any} r */
export const colunaDoRegistro = (def, campoId, r) => (etapasDe(def)?.campo === campoId ? etapaDoRegistro(def, r.valores) : r.valores?.[campoId]) ?? SEM_VALOR;
/** O campo aparece neste registro? Escondido por uma condição, o que se pusesse nele não seria gravado. @param {Record<string, any>} def @param {Record<string, any>} campo @param {any} r @param {string} hoje */
export const apareceNoRegistro = (def, campo, r, hoje) => campo.visivel_se === undefined || motorDe(camposVivos(def), { hoje }).vale(campo.visivel_se, r.valores ?? {});
/**
 * As colunas do quadro, na ordem das opções. A opção desligada só aparece com registro dentro.
 * @param {Record<string, any>} def @param {string} campoId @param {any[]} linhas @param {readonly string[]} totais campos que o módulo soma @param {Record<string, string>} [movidos] registro → coluna em que acabou de ser solto
 * @returns {Array<{ id: string, rotulo: string, cor?: string, registros: any[], somas: ReturnType<typeof somaDoCampo>[] }>}
 */
export const colunasDoQuadro = (def, campoId, linhas, totais, movidos = {}) => {
  const campo = /** @type {Record<string, any>} */ (campoDe(def, campoId));
  /** @type {Map<string, any[]>} */ const por = new Map();
  for (const r of linhas) { const c = movidos[r.id] ?? colunaDoRegistro(def, campoId, r); const l = por.get(c); if (l) l.push(r); else por.set(c, [r]); }
  const opcoes = [...(campo.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true || por.has(o.id)), ...(por.has(SEM_VALOR) ? [{ id: SEM_VALOR, rotulo: t('studio.semPreencherCurto', 'Sem preencher') }] : [])];
  return opcoes.map((o) => { const registros = por.get(o.id) ?? []; return { id: o.id, rotulo: String(o.rotulo), cor: o.cor, registros, somas: totais.map((id) => somaDoCampo(def, id, registros)) }; });
};

/** O dia do registro no campo escolhido; data com hora vira o dia da fazenda. @param {Record<string, any>|undefined} campo @param {any} v @param {string|null} [fuso] */
const diaDe = (campo, v, fuso) => (vazio(v) ? '' : tipoDe(campo?.tipo)?.base === 'data' ? String(v) : hojeNoFuso(fuso, new Date(v)));
/**
 * Os registros de cada dia; os sem data ficam no dia vazio. @param {Record<string, any>} def @param {string} campoId @param {any[]} linhas @param {string|null} [fuso]
 * @returns {Map<string, any[]>}
 */
export const registrosPorDia = (def, campoId, linhas, fuso) => {
  const campo = campoDe(def, campoId);
  /** @type {Map<string, any[]>} */ const por = new Map();
  for (const r of linhas) { const dia = diaDe(campo, r.valores?.[campoId], fuso); const l = por.get(dia); if (l) l.push(r); else por.set(dia, [r]); }
  return por;
};
/** "3 registros". @param {number} count */
export const quantosRegistros = (count) => t('studio.quantosRegistros', { one: '{{count}} registro', other: '{{count}} registros' }, { count });
