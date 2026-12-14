import React from "react";
import ChaveDoSistema from "@/components/common/ChaveDoSistema";
import { cn } from "@/lib/utils";
import "@/styles/mk-chave.css";

/**
 * D-PROD-564 — chave liga/desliga com o nome ao lado, para as linhas de "mostrar no mapa" (e qualquer linha
 * "nome · chave"). A peça que liga e desliga é o interruptor único do sistema (`ChaveDoSistema`, D-PROD-536): trilho
 * em pílula, bolinha branca com sombra suave que desliza com um pulinho de mola e estica na horizontal enquanto está
 * pressionada; verde (`--ds-acento`) ligada e cinza (`--ds-trilho`) desligada; parada com `prefers-reduced-motion`.
 * O mesmo desenho no site, no app do iPhone e no do Android (R14).
 *
 * Acessível: um botão com o papel de chave (`switch`) e `aria-checked`; Espaço e Enter trocam; o nome visível é um `<label>` da chave, e a
 * linha inteira (44px de altura no mínimo) é o alvo de toque. Sem `label`, desenha só a chave.
 *
 * @param {{
 *   checked: boolean,
 *   onCheckedChange?: (ligada: boolean) => void,
 *   disabled?: boolean,
 *   label?: React.ReactNode,
 *   'aria-label'?: string,
 *   id?: string,
 *   'data-testid'?: string,
 *   className?: string,
 *   icone?: React.ReactNode,
 * }} props
 */
export default function Chave({
  checked,
  onCheckedChange = undefined,
  disabled = false,
  label = undefined,
  "aria-label": ariaLabel = undefined,
  id = undefined,
  "data-testid": testId = undefined,
  className = "",
  icone = null,
}) {
  const automatico = React.useId();
  const idDaChave = id || `mk-chave-${automatico.replace(/:/g, "")}`;
  const nome = ariaLabel || (typeof label === "string" ? label : undefined);
  const chave = (
    <ChaveDoSistema
      id={idDaChave}
      checked={checked}
      disabled={disabled}
      onChange={onCheckedChange}
      ariaLabel={nome}
      testId={testId}
      className={label == null ? className : undefined}
    />
  );
  if (label == null) return chave;
  return (
    <div className={cn("mk-chave-linha", disabled && "is-desativada", className)}>
      <label htmlFor={idDaChave} className="mk-chave-linha__txt">
        {icone}
        <span className="mk-chave-linha__nome">{label}</span>
      </label>
      {chave}
    </div>
  );
}
