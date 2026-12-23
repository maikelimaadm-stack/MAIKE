/** A chave do MAK Studio, sozinha num arquivo porque o catálogo do sistema também a lê. */
const lista = (/** @type {Record<string, string|undefined>} */ env, chave = 'MAK_STUDIO_LIGADO_PARA') => String(env[chave] ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Alguém usa o Studio neste servidor? */
export const studioLigado = (env = process.env) => lista(env).length > 0;
/** @param {string} usuarioId */
export const studioLigadoPara = (usuarioId, env = process.env) => lista(env).some((x) => x === '*' || x === usuarioId);
/**
 * `MAK_STUDIO_EFEITOS_LIGADOS`: em que outros módulos um registro do Studio pode deixar um lançamento pronto para alguém
 * confirmar (ex.: `estoque.saida`). Vazia (o normal), tudo é simulado. @param {string} tipo
 */
export const efeitoLigado = (tipo, env = process.env) => lista(env, 'MAK_STUDIO_EFEITOS_LIGADOS').includes(tipo);
