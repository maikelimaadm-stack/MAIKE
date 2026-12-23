import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * Ir de um registro para outro que ele liga, ou para um lançamento novo já ligado, e voltar. O registro a abrir vai no endereço (`&r=<id>`), que sai
 * dele logo que abre; o que é só desta ida (de onde veio, o que já vai preenchido) vai no estado da navegação, fora do endereço.
 * O Voltar do navegador e do aparelho traz de volta o registro de onde se saiu.
 * @typedef {{ nome: string }} Origem
 */
export function useIdaEVolta() {
  const { search, state } = useLocation();
  const navegar = useNavigate();
  return useMemo(() => {
    const desta = /** @type {{ de?: Origem, entrada?: Record<string, any> }} */ (/** @type {any} */ (state)?.studio ?? {});
    /** O mesmo endereço, com outro módulo ou registro. @param {Record<string, string|null>} muda */
    const endereco = (muda) => {
      const p = new URLSearchParams(search);
      for (const k of ["r", "lancar"]) p.delete(k);
      for (const [k, v] of Object.entries(muda)) if (v) p.set(k, v);
      return `?${p}`;
    };
    return {
      abrir: new URLSearchParams(search).get("r"),
      de: desta.de ?? null,
      entrada: desta.entrada ?? null,
      /** O registro já abriu: o endereço volta a ser o da lista. */
      abriu: () => navegar(endereco({}), { replace: true, state }),
      /** @param {string} moduloId @param {{ registro?: string, entrada?: Record<string, any> }} para @param {{ id: string, nome: string }} daqui */
      ir: (moduloId, { registro, entrada }, daqui) => {
        navegar(endereco({ r: daqui.id }), { replace: true, state });
        navegar(endereco({ m: moduloId, ...(registro ? { r: registro } : { lancar: "1" }) }), { state: { studio: { de: { nome: daqui.nome }, entrada } } });
      },
      voltar: () => navegar(-1),
    };
  }, [search, state, navegar]);
}
