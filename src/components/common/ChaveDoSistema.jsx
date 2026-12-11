import { chavePodeMudar } from "@/lib/designSystem/contratos";
import React from "react";

/**
 * D-PROD-486 — a chave liga/desliga desenhada pelo aparelho: o controle de chave do motor da página
 * (`<input type="checkbox" switch>`). Quem decide usá-la é `chaveDoSistemaDisponivel()`; aqui só há o controle.
 * Mesma regra das chaves da página: sem `onChange` ela só mostra o valor; desativada não responde.
 *
 * @param {{ id?: string, checked: boolean, disabled?: boolean, onChange?: (v: boolean) => void, ariaLabel?: string,
 *   className?: string, testId?: string }} props
 */
export default function ChaveDoSistema({ id = undefined, checked, disabled = false, onChange = undefined, ariaLabel = undefined, className = "", testId = undefined }) {
  const soLeitura = !onChange;
  return (
    <input
      id={id}
      type="checkbox"
      role="switch"
      data-ds-interaction="switch"
      {...{ switch: "" }}
      className={`mk-chave-sistema ${className}`.trim()}
      checked={Boolean(checked)}
      aria-checked={Boolean(checked)}
      aria-label={ariaLabel}
      aria-readonly={soLeitura || undefined}
      tabIndex={soLeitura ? -1 : undefined}
      disabled={disabled}
      data-testid={testId}
      onChange={(e) => {
        if (chavePodeMudar(disabled, onChange)) onChange(e.target.checked);
      }}
    />
  );
}
