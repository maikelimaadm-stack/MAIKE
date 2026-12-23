/** O que relatório e automação do MAK Studio têm em comum no documento (D-PROD-778). Puro. */
import { datasDoPeriodo } from '../../../compartilhado/plataforma/leitura.js';
import { t } from '@/lib/i18n';

/** @param {any} v @returns {any} */
const emOrdem = (v) => (Array.isArray(v) ? v.map(emOrdem) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => [k, emOrdem(v[k])])) : v);
/** O mesmo documento? O banco devolve as chaves em outra ordem. @param {any} a @param {any} b */
export const mesmoDocumento = (a, b) => a === b || JSON.stringify(emOrdem(a)) === JSON.stringify(emOrdem(b));

/**
 * O período com a data por onde ele vale. A de outra lista sai. No módulo criado no Studio ela vai sempre escrita: se um dia a data
 * principal dele mudar, quem já está montado continua olhando a mesma. @param {any} fonte @param {any} periodo @returns {any}
 */
export const comData = (fonte, periodo) => {
  if (!periodo || !fonte) return periodo ?? null;
  const { campo, ...resto } = periodo;
  const datas = datasDoPeriodo(fonte);
  if (campo && datas.includes(campo)) return periodo;
  if (!datas.length) return resto;
  return fonte.periodo_livre || !fonte.data ? { ...resto, campo: datas.includes(fonte.data) ? fonte.data : datas[0] } : resto;
};
/** Uma automação ou um relatório para começar outro parecido. A cópia não toma o lugar do original no painel. @param {any} doc */
export const copiaDoDocumento = ({ painel: _painel, ...doc }) => ({ ...doc, nome: t('common.nomeDaCopia', '{{nome}} (cópia)', { nome: String(doc.nome ?? '').slice(0, 100) }) });
/** @param {string} m */
export const frase = (m) => `${m.charAt(0).toUpperCase()}${m.slice(1)}`;
