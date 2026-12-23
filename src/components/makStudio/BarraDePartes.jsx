import React from "react";
import { useNavigate } from "react-router-dom";
import { useCelular } from "@/components/common/MobileSheet";
import { t } from "@/lib/i18n";

/**
 * A faixa com as partes do MAK Studio. Com uma parte só, não há o que escolher.
 * @param {{ partes: ReadonlyArray<import("./partesDoStudio").ParteDoStudio>, atual: string }} props
 */
export default function BarraDePartes({ partes, atual }) {
  const navegar = useNavigate();
  const celular = useCelular();
  if (partes.length < 2) return null;
  return (
    <nav className="mk-studio__abas" aria-label={t("studio.partesDoStudio", "Partes do MAK Studio")} data-testid="studio-partes">
      {partes.map((p, i) => (
        <button key={p.id} type="button" aria-current={p.id === atual ? "page" : undefined} onClick={() => navegar(i === 0 ? "?" : `?parte=${encodeURIComponent(p.id)}`)}>{(celular && p.curto) || p.rotulo}</button>
      ))}
    </nav>
  );
}
