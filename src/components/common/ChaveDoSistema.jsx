import { chavePodeMudar } from "@/lib/designSystem/contratos";
import React from "react";
import { cn } from "@/lib/utils";

/**
 * D-PROD-536 — o interruptor único do sistema. Toda chave liga/desliga (`ToggleSwitch`, `B1Switch`, `B1ChaveRow`,
 * `SimNao` no celular) desenha esta peça, com o mesmo visual e o mesmo movimento na web, no iOS e no Android:
 * trilho em pílula 51×31, bolinha branca com sombra suave que estica na horizontal enquanto está pressionada,
 * desliza com mola e ganha um brilho de vidro durante o toque; o trilho troca de cor com transição.
 * O desenho e o movimento são só CSS (`mk-toggles.css`) e param com `prefers-reduced-motion`.
 *
 * Acessível: `role="switch"` com `aria-checked`; Espaço e Enter trocam (é um `<button>`); foco visível.
 * Sem `onChange` ela só mostra o valor (o toque passa para a linha que a contém); desativada não responde.
 *
 * @param {{ id?: string, checked: boolean, disabled?: boolean, onChange?: (v: boolean) => void, ariaLabel?: string,
 *   className?: string, testId?: string }} props
 */
export default function ChaveDoSistema({ id = undefined, checked, disabled = false, onChange = undefined, ariaLabel = undefined, className = "", testId = undefined }) {
  const soLeitura = !onChange;
  const ligada = Boolean(checked);
  return (
    <button
      id={id}
      type="button"
      role="switch"
      data-ds-interaction="switch"
      className={cn("mk-chave", className)}
      aria-checked={ligada}
      aria-label={ariaLabel}
      aria-readonly={soLeitura || undefined}
      tabIndex={soLeitura ? -1 : undefined}
      disabled={disabled}
      data-testid={testId}
      onClick={() => {
        if (chavePodeMudar(disabled, onChange)) onChange(!ligada);
      }}
    >
      <span className="mk-chave__bola" aria-hidden />
    </button>
  );
}
