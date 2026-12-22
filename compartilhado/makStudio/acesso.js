/**
 * MAK Studio — acesso por campo.
 *
 * Um campo com `grupo_acesso` só aparece para quem tem o grupo. `grupos` é o que a permissão da pessoa concede neste
 * módulo: `null` = tudo (administrador); senão um mapa grupo → 'ver' | 'editar'. O servidor aplica; a tela só acompanha.
 */

/** @typedef {Record<string, 'ver'|'editar'>|null} GruposDaPessoa */

/** @param {Record<string, any>} campo @param {GruposDaPessoa} grupos */
export const podeVerCampo = (campo, grupos) => !campo?.grupo_acesso || grupos === null || ['ver', 'editar'].includes(String(grupos[campo.grupo_acesso]));
/** @param {Record<string, any>} campo @param {GruposDaPessoa} grupos */
export const podeEditarCampo = (campo, grupos) => !campo?.grupo_acesso || grupos === null || grupos[campo.grupo_acesso] === 'editar';

/**
 * Os valores que a pessoa pode ver. Chave sem campo na definição não sai (nada vaza por estar "sobrando").
 * @param {Record<string, any>} def @param {Record<string, any>} valores @param {GruposDaPessoa} grupos
 */
export const valoresVisiveis = (def, valores, grupos) => Object.fromEntries(
  (def?.campos ?? []).filter((/** @type {any} */ c) => Object.hasOwn(valores ?? {}, c.id) && podeVerCampo(c, grupos)).map((/** @type {any} */ c) => [c.id, valores[c.id]]),
);

/** A definição sem os campos que a pessoa não vê, com o aviso de que existem. @param {Record<string, any>} def @param {GruposDaPessoa} grupos */
export const definicaoVisivel = (def, grupos) => {
  if (grupos === null || !Array.isArray(def?.campos)) return def;
  const ocultos = new Set(def.campos.filter((/** @type {any} */ c) => !podeVerCampo(c, grupos)).map((/** @type {any} */ c) => c.id));
  if (!ocultos.size) return def;
  return { ...def, campos: def.campos.map((/** @type {any} */ c) => (ocultos.has(c.id) ? { id: c.id, tipo: c.tipo, rotulo: c.rotulo, grupo_acesso: c.grupo_acesso, oculto: true } : c)) };
};
