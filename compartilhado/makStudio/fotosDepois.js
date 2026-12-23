/**
 * MAK Studio — "fotos só no Wi-Fi": o registro sobe e as fotos dele vão depois, num envio próprio.
 *
 * O documento (D-PROD-818) segue a mesma regra da foto.
 *
 * O comando diz que fotos ainda vêm (`arquivos_depois`). O servidor grava o registro sem elas e o deixa para revisar no campo da
 * foto: enquanto ela não chega, ninguém confirma o registro. A assinatura é pequena e nunca se separa.
 */

import { iguais } from './constantes.js';
import { camposVivos } from './definicao.js';
import { ehDocumento, vazio } from './tipos.js';

/** @param {any} v @returns {any[]} */
const fotos = (v) => (Array.isArray(v) ? v : []);
/** As fotos de `a`, mais as de `b` que faltam nela. @param {any} a @param {any} b @returns {any[]} */
export const juntarFotos = (a, b) => [...fotos(a), ...fotos(b).filter((x) => !fotos(a).some((y) => y?.arquivo_id === x?.arquivo_id))];
/** Os campos cujo arquivo pode ir depois: fotos e documentos. @param {Record<string, any>} def */
export const camposDeFoto = (def) => camposVivos(def).filter((c) => c.tipo === 'foto' || ehDocumento(c));

/**
 * O registro sem as fotos que ainda vêm, e a definição que não as cobra.
 * @param {Record<string, any>} def @param {Record<string, any>} valores @param {ReadonlySet<string>} depois ids de arquivo
 * @returns {{ def: Record<string, any>, valores: Record<string, any>, campos: string[] }} `campos`: onde falta foto
 */
export const semAsQueVem = (def, valores, depois) => {
  const faltam = camposDeFoto(def).filter((c) => fotos(valores[c.id]).some((f) => depois.has(f?.arquivo_id))).map((c) => c.id);
  if (!faltam.length) return { def, valores, campos: [] };
  const sem = Object.fromEntries(faltam.map((id) => { const ficam = valores[id].filter((/** @type {any} */ f) => !depois.has(f?.arquivo_id)); return [id, ficam.length ? ficam : null]; }));
  const campos = def.campos.map((/** @type {any} */ c) => {
    if (!faltam.includes(c.id)) return c;
    const { obrigatorio: _o, obrigatorio_se: _s, ...resto } = c;
    return resto;
  });
  return { def: { ...def, campos }, valores: { ...valores, ...sem }, campos: faltam };
};

/** Só as fotos de `ids`, por campo. @param {Record<string, any>} def @param {Record<string, any>} valores @param {ReadonlySet<string>} ids */
export const soEstasFotos = (def, valores, ids) => Object.fromEntries(camposDeFoto(def).map((c) => [c.id, fotos(valores[c.id]).filter((f) => ids.has(f?.arquivo_id))]).filter(([, v]) => v.length));

/**
 * O que falta mandar das fotos guardadas, por cima do que o servidor tem agora. Nulo: já chegaram todas.
 * @param {Record<string, any>} atuais os valores do registro no servidor @param {Record<string, any>} guardadas
 */
export const fotosQueFaltam = (atuais, guardadas) => {
  const juntas = Object.entries(guardadas).map(([id, v]) => /** @type {[string, any[]]} */ ([id, juntarFotos(atuais?.[id], v)])).filter(([id, v]) => vazio(atuais?.[id]) || !iguais(v, atuais[id]));
  return juntas.length ? Object.fromEntries(juntas) : null;
};
