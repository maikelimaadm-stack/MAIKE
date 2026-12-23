import { useState } from "react";
import { soDecimal } from "@/lib/regional/formato";

/**
 * O campo de número que guarda o valor sem dúvida e mostra o que a pessoa digitou. Quem digita "1.250" continua vendo
 * "1.250", e a tela recebe "1250" (`soDecimal`): no estado nunca fica um texto que possa ser milhar ou decimal.
 * Quando o valor muda por fora (outra unidade, preenchimento automático), o campo mostra o valor novo.
 *
 * @param {unknown} valor o texto do estado, no formato do campo @param {(v: string) => void} onMudar recebe o texto sem milhar
 * @returns {{ texto: string, digitar: (v: string) => void }}
 */
export const useTextoDecimal = (valor, onMudar) => {
  const [digitado, setDigitado] = useState(/** @type {string|null} */ (null));
  const atual = String(valor ?? "");
  const digitar = (/** @type {string} */ v) => {
    const limpo = String(v ?? "").replace(/[^\d.,]/g, "");
    setDigitado(limpo);
    onMudar(soDecimal(limpo));
  };
  return { texto: digitado !== null && soDecimal(digitado) === atual ? digitado : atual, digitar };
};
