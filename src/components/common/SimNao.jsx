import React from "react";
import B1Switch from "@/components/cadastro/base1/B1Switch";
import { useCelular } from "@/components/common/MobileSheet";

/**
 * D-PROD-494 — o sim/não de um formulário ou de uma janela de confirmação.
 *
 * No computador e no tablet é a caixa de marcar de sempre. No celular é a chave liga/desliga: a do aparelho no app
 * do iPhone (D-PROD-486) e a da página no resto. O valor e a troca são os mesmos nos três.
 *
 * Não serve para lista de marcar vários, seleção de linhas nem permissões: essas continuam caixas.
 * O rótulo que envolve o controle leva a classe `mk-simnao`: no celular o texto fica à esquerda e a chave à direita.
 *
 * @param {{
 *   checked: boolean,
 *   onChange: (valor: boolean) => void,
 *   disabled?: boolean,
 *   id?: string,
 *   className?: string,
 *   style?: React.CSSProperties,
 *   ariaLabel?: string,
 *   testId?: string,
 *   caixa?: React.ReactNode,
 * }} props `className` e `style` são da caixa de marcar; `caixa` troca a caixa do computador por outra peça
 */
export default function SimNao({
  checked,
  onChange,
  disabled = false,
  id = undefined,
  className = undefined,
  style = undefined,
  ariaLabel = undefined,
  testId = undefined,
  caixa = undefined,
}) {
  const celular = useCelular();
  if (celular) {
    return <B1Switch id={id} checked={Boolean(checked)} onChange={onChange} disabled={disabled} ariaLabel={ariaLabel} testId={testId} />;
  }
  if (caixa !== undefined) return caixa;
  return (
    <input
      id={id}
      type="checkbox"
      className={className}
      style={style}
      checked={Boolean(checked)}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      aria-label={ariaLabel}
      data-testid={testId}
    />
  );
}
