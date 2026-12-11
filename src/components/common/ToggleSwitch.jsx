import React from "react";
import ChaveDoSistema from "@/components/common/ChaveDoSistema";

/**
 * Chave liga/desliga (D-PROD-95). Desde a D-PROD-536 é o interruptor único do sistema (`ChaveDoSistema`):
 * a mesma peça, o mesmo visual e o mesmo movimento em toda tela. As props continuam as de antes.
 */
export default function ToggleSwitch({ checked, disabled = false, onChange, className = "", ariaLabel = undefined }) {
  return <ChaveDoSistema checked={checked} disabled={disabled} onChange={onChange} ariaLabel={ariaLabel} className={className} />;
}
