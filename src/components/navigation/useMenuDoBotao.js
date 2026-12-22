import React from "react";
import { useMenuSuspenso } from "@/components/common/MenuSuspenso";

/**
 * D-PROD-722 — o menu suspenso de um botão do topo ou do menu lateral (empresa, conta, módulo recolhido): no app do
 * iPhone e do iPad abre o menu do sistema, com as mesmas opções na mesma ordem; no site, no Android e se o sistema não
 * abrir, abre o `DropdownMenu` da página, como sempre. Quem usa passa `aberto` e `aoMudar` ao `DropdownMenu` e `ref`
 * ao botão.
 *
 * Uma opção com `suspenso` (Trocar empresa, Tema) abre as opções dela num segundo menu do sistema, no mesmo botão.
 *
 * @typedef {import("@/lib/nativo/topoNativoIos").ItemDeMenu} ItemDeMenu
 * @param {{ itens: any[], titulo: string, aoEscolher: (id: string) => void }} p
 * @returns {{ ref: React.RefObject<HTMLButtonElement | null>, aberto: boolean, aoMudar: (aberto: boolean) => void }}
 */
export function useMenuDoBotao({ itens, titulo, aoEscolher }) {
  const ref = React.useRef(/** @type {HTMLButtonElement | null} */ (null));
  const [aberto, setAberto] = React.useState(false);
  const [dentro, setDentro] = React.useState(/** @type {any} */ (null));
  const ancora = () => ref.current;
  const fechar = () => {
    setAberto(false);
    setDentro(null);
  };

  const naPagina = useMenuSuspenso({
    aberto,
    ancora,
    titulo,
    itens,
    aoFechar: () => setAberto(false),
    aoEscolher: (id) => {
      const item = itens.flatMap((i) => i.filhos ?? [i]).find((i) => i.id === id);
      if (item?.suspenso) setDentro(item);
      else aoEscolher(id);
    },
  });
  const dentroNaPagina = useMenuSuspenso({
    aberto: Boolean(dentro),
    ancora,
    titulo: dentro?.suspenso?.titulo ?? "",
    // Um grupo só: solta, cada opção viraria um grupo separado no menu.
    itens: [{ id: "opcoes", titulo: "", filhos: (dentro?.suspenso?.opcoes ?? []).map((/** @type {any} */ o) => ({ id: o.id, titulo: o.rotulo, marcado: o.id === dentro?.suspenso?.marcado })) }],
    aoFechar: () => setDentro(null),
    aoEscolher,
  });

  return { ref, aberto: naPagina || dentroNaPagina, aoMudar: (abrir) => (abrir ? setAberto(true) : fechar()) };
}
