import React from "react";
import { ANIMAIS_SVG } from "@/assets/icones/lotes/animais";

/**
 * D-PROD-565 — o ícone do gado (Manejo): o mesmo boi do mapa (o desenho do proprietário, `macho-37-mais`), em
 * `currentColor`, do tamanho de um ícone do Lucide. O Lucide e os símbolos do iPhone não têm boi; a pegada era de
 * cachorro e gato ("o ícone tem que condizer com o que realmente é").
 */
const FONTE = ANIMAIS_SVG["macho-37-mais"];
const VIEWBOX = /viewBox="([^"]+)"/.exec(FONTE)?.[1] ?? "0 0 1000 1000";
const CAMINHOS = [...FONTE.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);

/** @typedef {{ size?: number | string, className?: string, title?: string } & React.SVGProps<SVGSVGElement>} PropsDoIconeGado */

/**
 * @param {PropsDoIconeGado} props
 * @param {React.ForwardedRef<SVGSVGElement>} ref
 */
function DesenhoDoGado({ size = 24, className = "", title, ...resto }, ref) {
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={VIEWBOX}
      width={size}
      height={size}
      fill="currentColor"
      className={`lucide lucide-gado ${className}`.trim()}
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      {...resto}
    >
      {title ? <title>{title}</title> : null}
      {CAMINHOS.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

const IconeGado = React.forwardRef(DesenhoDoGado);
IconeGado.displayName = "IconeGado";

export default IconeGado;
