import { useEffect, useRef } from "react";

/**
 * Fecha o registro aberto quando a empresa muda (D-PROD-647), venha a troca do topo ou de outra aba: a ficha da
 * empresa anterior não fica na tela para ser editada. Sem empresa (cadastro da organização inteira), não faz nada.
 *
 * @param {string | null | undefined} empresaId
 * @param {() => void} fechar
 */
export function useFecharNaTrocaDeEmpresa(empresaId, fechar) {
  const anterior = useRef(empresaId);
  const fecharRef = useRef(fechar);
  fecharRef.current = fechar;
  useEffect(() => {
    if (anterior.current === empresaId) return;
    const havia = anterior.current;
    anterior.current = empresaId;
    if (havia) fecharRef.current();
  }, [empresaId]);
}
