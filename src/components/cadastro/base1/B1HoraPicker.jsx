import React, { useRef } from "react";
import { cn } from "@/lib/utils";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Relogio = ICONE_DA_ACAO.escolherHora.web;

/**
 * D-PROD-568 (item 12) — campo de hora com o mesmo desenho do campo de data (`B1DatePicker`): o valor à esquerda e o
 * relógio à direita, sem o controle do navegador por cima. Por baixo é o `<input type="time">`: no iPhone o toque
 * abre a roda de hora do sistema (R16); no computador, o relógio abre o seletor do navegador e dá para digitar.
 *
 * @param {{ value?: string, onChange: (hora: string) => void, disabled?: boolean, className?: string, id?: string,
 *   "aria-label"?: string }} props
 */
export default function B1HoraPicker({ value = "", onChange, disabled = false, className = undefined, ...rest }) {
  const campo = useRef(/** @type {HTMLInputElement | null} */ (null));
  const abrir = () => {
    const el = campo.current;
    if (!el || disabled) return;
    el.focus();
    try {
      el.showPicker?.();
    } catch {
      // navegador sem showPicker: o foco já deixa digitar
    }
  };
  return (
    <div className={cn("mg-hora relative flex h-full w-full min-w-0 items-center", className)}>
      <input
        ref={campo}
        type="time"
        className="mg-hora__campo"
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
      <button type="button" tabIndex={-1} className="mg-hora__icone" aria-label={t("common.escolherAHora", "Escolher a hora")} disabled={disabled} onClick={abrir}>
        <Relogio aria-hidden="true" />
      </button>
    </div>
  );
}
