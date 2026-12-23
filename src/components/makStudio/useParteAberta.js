import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * O que está aberto dentro de uma parte do MAK Studio (D-PROD-737, D-PROD-738). O endereço diz (`&<chave>=<id>`, ou `&nova=1` para o
 * que ainda não foi guardado), então o Voltar e o link funcionam. Com mudança por salvar, sair pergunta antes, também quando é o
 * Voltar do aparelho, que muda o endereço antes de a tela saber.
 * @param {{ chave: string, querSair: () => Promise<boolean> }} p
 */
export function useParteAberta({ chave, querSair }) {
  const navegar = useNavigate();
  const { search } = useLocation();
  const parametros = new URLSearchParams(search);
  const id = parametros.get(chave);
  const [nova, setNova] = useState(/** @type {any} */ (null));
  const criando = parametros.has("nova") && nova !== null;
  const naLista = !id && !criando;
  const pendente = useRef(false);

  const irPara = useCallback((/** @type {Record<string, string>} */ o, replace = false) => {
    const p = new URLSearchParams(window.location.search || search);
    p.delete(chave); p.delete("nova");
    for (const [k, v] of Object.entries(o)) p.set(k, v);
    navegar(`?${p.toString()}`, { replace });
  }, [navegar, search, chave]);

  const aberta = useRef(/** @type {{ search: string, id: string|null }|null} */ (null));
  if (!naLista) aberta.current = { search, id };
  const saindo = naLista && aberta.current !== null && pendente.current;
  const [, redesenhar] = useState(0);
  const sair = useRef(async () => {});
  sair.current = async () => {
    const antes = aberta.current;
    if (saindo && antes && !(await querSair())) { navegar(antes.search); return; }
    aberta.current = null;
    pendente.current = false;
    setNova(null);
    redesenhar((n) => n + 1);
  };
  useEffect(() => { if (naLista && aberta.current) void sair.current(); }, [naLista]);

  const paraALista = () => { aberta.current = null; pendente.current = false; setNova(null); irPara({}, true); };
  return {
    naLista: naLista && !saindo,
    /** O que mostrar enquanto a pergunta de sair espera. */
    id: saindo ? aberta.current?.id ?? null : id,
    nova, pendente, paraALista,
    abrir: (/** @type {string} */ qual) => irPara({ [chave]: qual }),
    /** Guardou: o endereço passa a ser o dele. @param {string} qual */
    guardou: (qual) => irPara({ [chave]: qual }, true),
    comecarCom: (/** @type {any} */ documento) => { setNova(documento); irPara({ nova: "1" }); },
    /** `descartar`: a pessoa já disse que sim, na troca de fazenda. @param {{ descartar?: boolean }} [o] */
    voltar: async (o) => { if (o?.descartar === true || !pendente.current || (await querSair())) paraALista(); },
  };
}
