import { Fragment } from "react";
import { useIdioma } from "@/lib/i18n";

/**
 * D-PROD-710 — redesenha o que está dentro quando o idioma muda. É a `key` que faz `t()` valer em qualquer função
 * chamada durante o desenho, sem cada tela precisar assinar o idioma. A sessão, os dados lidos e o endereço ficam fora
 * daqui e não se perdem.
 * @param {{ children: import("react").ReactNode }} p
 */
export default function RaizDoIdioma({ children }) {
  const { idioma } = useIdioma();
  return <Fragment key={idioma}>{children}</Fragment>;
}
