import { chavePodeMudar } from "@/lib/designSystem/contratos";
import React from "react";
import { cn } from "@/lib/utils";
import ChaveDoSistema from "@/components/common/ChaveDoSistema";
import { chaveDoSistemaDisponivel } from "@/lib/nativo/comportamentoNativoIos";

/**
 * Sim/Não estilo central de vendas (`ChaveSimNao` — CONTROLE-DE-ESTOQUE).
 *
 * @param {object} props
 * @param {boolean} props.checked
 * @param {(v: boolean) => void} [props.onChange]
 * @param {boolean} [props.disabled]
 * @param {string} [props.id]
 * @param {string} [props.className]
 * @param {string} [props.ariaLabel]
 * @param {boolean} [props.showText] exibe "Sim"/"Não" ao lado (padrão false: a chave já diz — D-PROD-95)
 * @param {string} [props.testId] `data-testid` do controle
 */
export default function B1Switch({
  checked,
  onChange,
  disabled = false,
  id,
  className,
  ariaLabel,
  showText = false,
  testId = undefined,
}) {
  const readOnly = !onChange;
  // iPhone (app): a chave é a desenhada pelo aparelho (D-PROD-486). O valor e a troca são os mesmos.
  if (chaveDoSistemaDisponivel()) {
    return (
      <span className={cn("b1-switch-wrap", className)}>
        <ChaveDoSistema id={id} checked={checked} disabled={disabled} onChange={onChange} ariaLabel={ariaLabel} testId={testId} />
        {showText ? (
          <span className="b1-switch__text" data-parte="valor">{checked ? "Sim" : "Não"}</span>
        ) : null}
      </span>
    );
  }
  return (
    <span className={cn("b1-switch-wrap", className)}>
      <button
        id={id}
        type="button"
        role="switch"
        data-ds-interaction="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        aria-readonly={readOnly || undefined}
        disabled={disabled}
        className="b1-switch"
        data-testid={testId}
        onClick={() => {
          if (chavePodeMudar(disabled, onChange)) onChange(!checked);
        }}
      >
        <span className="b1-switch__thumb" aria-hidden />
      </button>
      {showText ? (
        <span className="b1-switch__text" data-parte="valor">{checked ? "Sim" : "Não"}</span>
      ) : null}
    </span>
  );
}
