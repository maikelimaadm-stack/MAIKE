/** A chave do MAK Studio, sozinha num arquivo porque o catálogo do sistema também a lê. */
const lista = (/** @type {Record<string, string|undefined>} */ env) => String(env.MAK_STUDIO_LIGADO_PARA ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Alguém usa o Studio neste servidor? */
export const studioLigado = (env = process.env) => lista(env).length > 0;
/** @param {string} usuarioId */
export const studioLigadoPara = (usuarioId, env = process.env) => lista(env).some((x) => x === '*' || x === usuarioId);
