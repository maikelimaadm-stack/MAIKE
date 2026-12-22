import React from "react";
import { useMenuSuspenso } from "@/components/common/MenuSuspenso";

/**
 * D-PROD-722 — o menu suspenso de um botão do topo ou do menu lateral (empresa, conta, módulo recolhido): no app do
 * iPhone e do iPad abre o menu do sistema, com as mesmas opções na mesma ordem; no site, no Android e se o sistema não
 * abrir, abre o `DropdownMenu` da página, como sempre. Quem usa passa `aberto` e `aoMudar` ao `DropdownMenu` e `ref`
 * ao botão.
 *
 * @typedef {import("@/lib/nativo/topoNativoIos").ItemDeMenu} ItemDeMenu
 * @param {{ itens: any[], titulo: string, aoEscolher: (id: string) => void }} p
 * @returns {{ ref: React.RefObject<HTMLButtonElement | null>, aberto: boolean, aoMudar: (aberto: boolean) => void }}
 */
export function useMenuDoBotao({ itens, titulo, aoEscolher }) {
  const ref = React.useRef(/** @type {HTMLButtonElement | null} */ (null));
  const [aberto, setAberto] = React.useState(false);
  const naPagina = useMenuSuspenso({ aberto, ancora: () => ref.current, titulo, itens, aoFechar: () => setAberto(false), aoEscolher });
  return { ref, aberto: naPagina, aoMudar: setAberto };
}
