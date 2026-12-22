import { Fragment, useSyncExternalStore } from "react";
import { useIdioma } from "@/lib/i18n";
import { acompanharFormato, formatoAtual } from "@/lib/regional/formato";

/**
 * D-PROD-710 — redesenha o que está dentro quando o idioma muda. É a `key` que faz `t()` valer em qualquer função
 * chamada durante o desenho, sem cada tela precisar assinar o idioma. A sessão, os dados lidos e o endereço ficam fora
 * daqui e não se perdem.
 *
 * D-PROD-711: o mesmo vale para a moeda e o formato da empresa. Entre empresas do mesmo país nada se redesenha.
 * @param {{ children: import("react").ReactNode }} p
 */
export default function RaizDoIdioma({ children }) {
  const { idioma } = useIdioma();
  const { pais, moeda, locale } = useSyncExternalStore(acompanharFormato, formatoAtual, formatoAtual);
  return <Fragment key={`${idioma}|${pais}|${moeda}|${locale}`}>{children}</Fragment>;
}
