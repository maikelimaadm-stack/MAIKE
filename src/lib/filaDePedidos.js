/**
 * Poucos pedidos por vez (D-PROD-857): uma página com muitos relatórios não toma sozinha as conexões do banco. Puro.
 * @param {number} limite @returns {<T>(fazer: () => Promise<T>) => Promise<T>} na ordem em que chegaram
 */
export const criarFila = (limite) => {
  /** @type {Array<() => void>} */
  const espera = [];
  let andando = 0;
  const seguir = () => { if (andando < limite && espera.length) { andando += 1; /** @type {() => void} */ (espera.shift())(); } };
  return (fazer) => new Promise((/** @type {(v: any) => void} */ resolver, recusar) => {
    espera.push(() => { void Promise.resolve().then(fazer).then(resolver, recusar).finally(() => { andando -= 1; seguir(); }); });
    seguir();
  });
};
