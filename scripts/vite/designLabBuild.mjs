/** Decide se o Design Lab entra no bundle. Nunca em produção (VERCEL_ENV=production), qualquer que seja o resto.
 * Preview: branch técnica fixa OU MAIKE_DESIGN_LAB=1 explícito (escopo Preview da Vercel). Dev local: MAIKE_DESIGN_LAB=1.
 * @param {Record<string, string|undefined>} env */
export function designLabNoBuild(env) {
  if (env.VERCEL_ENV === 'production') return false;
  if (env.VERCEL_ENV === 'preview') {
    return env.VERCEL_GIT_COMMIT_REF === 'codex/maike-ds-g4-01-preview' || env.MAIKE_DESIGN_LAB === '1';
  }
  return env.NODE_ENV !== 'production' && env.MAIKE_DESIGN_LAB === '1';
}
