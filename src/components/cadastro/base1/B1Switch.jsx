import React from "react";
import { cn } from "@/lib/utils";
import ChaveDoSistema from "@/components/common/ChaveDoSistema";
import { t } from "@/lib/i18n";

/**
 * Sim/Não estilo central de vendas (`ChaveSimNao` — CONTROLE-DE-ESTOQUE).
 * Desde a D-PROD-536 a chave é o interruptor único do sistema (`ChaveDoSistema`); aqui só fica o texto opcional.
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
  return (
    <span className={cn("b1-switch-wrap", className)}>
      <ChaveDoSistema id={id} checked={checked} disabled={disabled} onChange={onChange} ariaLabel={ariaLabel} testId={testId} />
      {showText ? (
        <span className="b1-switch__text" data-parte="valor">{checked ? t("common.sim", "Sim") : t("common.nao", "Não")}</span>
      ) : null}
    </span>
  );
}
