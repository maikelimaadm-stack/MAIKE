import React from "react";
import { useTextoDecimal } from "@/hooks/useTextoDecimal";

/**
 * `<input>` de número digitado: mostra o texto como a pessoa escreveu e devolve o valor sem milhar, no formato do campo
 * (ver `useTextoDecimal`). O resto das propriedades vai para o `<input>`.
 *
 * @param {Omit<React.InputHTMLAttributes<HTMLInputElement>, "value"|"onChange"> & { valor: unknown, onMudar: (v: string) => void } & Record<string, any>} props
 */
export default function EntradaDecimal({ valor, onMudar, ...props }) {
  const { texto, digitar } = useTextoDecimal(valor, onMudar);
  return <input type="text" inputMode="decimal" autoComplete="off" {...props} value={texto} onChange={(e) => digitar(e.target.value)} />;
}
