/**
 * O módulo (MAK Studio, com as automações por regra) nasce desligado: só entra quem está em `MAK_STUDIO_LIGADO_PARA`, com os
 * ids das pessoas separados por vírgula (`*` = todos). Vazia, ninguém.
 * @param {string|undefined} usuarioId @param {Record<string, string|undefined>} [env]
 */
export const studioLigado = (usuarioId, env = process.env) => {
  const ids = String(env.MAK_STUDIO_LIGADO_PARA ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  return Boolean(usuarioId) && (ids.includes('*') || ids.includes(String(usuarioId)));
};
