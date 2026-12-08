import React from "react";
import ChaveDoSistema from "@/components/common/ChaveDoSistema";
import { chaveDoSistemaDisponivel } from "@/lib/nativo/comportamentoNativoIos";

/** Chave liga/desliga no estilo do iOS (trilho arredondado, bolinha com sombra) — D-PROD-95. */
export default function ToggleSwitch({ checked, disabled = false, onChange, className = "", ariaLabel = undefined }) {
  const readOnly = !onChange;
  // iPhone (app): a chave é a desenhada pelo aparelho (D-PROD-486). O valor e a troca são os mesmos.
  if (chaveDoSistemaDisponivel()) {
    return <ChaveDoSistema checked={checked} disabled={disabled} onChange={onChange} ariaLabel={ariaLabel} className={className} />;
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-readonly={readOnly || undefined}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && !readOnly && onChange?.(!checked)}
      className={`mk-ios-switch ${checked ? "is-on" : ""} ${disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer"} ${className}`}
      >
      <span className="mk-ios-switch__thumb" aria-hidden />
    </button>);

}
