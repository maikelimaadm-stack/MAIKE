/**
 * D-PROD-756 — continuar depois de responder. Na Vercel a função pode parar assim que a resposta sai; o contexto da
 * requisição dela sabe esperar (`waitUntil`, o mesmo que o pacote `@vercel/functions` usa por dentro). Fora de lá, o
 * processo segue vivo e basta soltar a promessa. Falhar aqui não perde nada: a fila está no banco.
 * @param {Promise<unknown>} trabalho @param {any} log
 */
export const continuarDepois = (trabalho, log) => {
  const seguro = trabalho.catch((err) => { log.error({ err }, 'trabalho em segundo plano falhou'); });
  const contexto = /** @type {any} */ (globalThis)[Symbol.for('@vercel/request-context')]?.get?.();
  if (typeof contexto?.waitUntil === 'function') contexto.waitUntil(seguro);
  ultimo = seguro;
};
/** @type {Promise<unknown>} */
let ultimo = Promise.resolve();
/** Só testes: espera o que foi solto. */
export const esperarSegundoPlano = () => ultimo;
