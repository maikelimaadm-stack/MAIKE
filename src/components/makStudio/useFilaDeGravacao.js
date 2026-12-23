import { useCallback, useRef, useState } from "react";

/**
 * Uma gravação por vez, na ordem em que a pessoa pediu. Sem isto, a segunda mudança parte da versão que a primeira está
 * trocando: some da tela ou é recusada como se outra pessoa tivesse mexido.
 */
export function useFilaDeGravacao() {
  const ultima = useRef(/** @type {Promise<unknown>} */ (Promise.resolve()));
  const [esperando, setEsperando] = useState(0);
  const naVez = useCallback(/** @template T @param {() => Promise<T>} fazer @returns {Promise<T>} */ (fazer) => {
    setEsperando((n) => n + 1);
    const esta = ultima.current.then(fazer).finally(() => setEsperando((n) => n - 1));
    ultima.current = esta.catch(() => {});
    return esta;
  }, []);
  return { naVez, guardando: esperando > 0 };
}
