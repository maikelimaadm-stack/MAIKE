import React from "react";
import { avisar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";

/**
 * D-PROD-568 (item 13) — a explicação que antes ficava só no `title` (aparece ao passar o mouse, nunca no toque) vira
 * um "i" tocável: o toque abre o aviso do sistema (`avisar()`: a caixa do sistema no iPhone, a do app na web), com o
 * rótulo de título e a explicação no texto. O "i" é desenhado pelo CSS: o botão não soma texto ao rótulo. Alvo de toque de 44 pt (o círculo é menor; a área de toque cresce por
 * fora). Igual no site, no Android e no iPhone (R14/R15).
 *
 * @param {{ titulo: string, dica: string, className?: string }} props
 */
export default function DicaTocavel({ titulo, dica, className = "" }) {
  if (!dica) return null;
  return (
    <button
      type="button"
      className={`mk-dica ${className}`.trim()}
      aria-label={t("common.sobre", "Sobre {{titulo}}", { titulo })}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        avisar(titulo, dica);
      }}
    />
  );
}
