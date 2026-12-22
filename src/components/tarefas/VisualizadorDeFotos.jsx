import React from "react";
import { X, ChevronLeft, ChevronRight } from "lucide-react";
import { t } from "@/lib/i18n";

/**
 * Foto em tela cheia (com anterior/próxima e as miniaturas). Saiu de dentro da `FotosTarefaGaleria` (D-PROD-324)
 * para abrir também as fotos do formulário e as guardadas no aparelho.
 * @param {{ fotos: string[], indice: number | null, onMudar: (i: number) => void, onFechar: () => void, legendas?: Array<string | null | undefined> }} props
 */
export default function VisualizadorDeFotos({ fotos, indice, onMudar, onFechar, legendas = [] }) {
  if (indice === null || indice === undefined || !fotos.length) return null;
  const total = fotos.length;
  const atual = Math.min(Math.max(indice, 0), total - 1);
  const anterior = () => onMudar((atual - 1 + total) % total);
  const proxima = () => onMudar((atual + 1) % total);
  const legenda = legendas[atual];

  return (
    <div
      role="dialog"
      aria-label={t("activities.fotoDaTarefa", "Foto da tarefa")}
      className="fixed inset-0 z-[9999] bg-black/95 flex items-center justify-center"
      onClick={onFechar}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") anterior();
        if (e.key === "ArrowRight") proxima();
        if (e.key === "Escape") onFechar();
      }}
      tabIndex={-1}
      ref={(el) => el?.focus()}
    >
      <button type="button" onClick={onFechar} aria-label={t("activities.fecharFoto", "Fechar foto")} className="absolute right-4 z-10 bg-white/10 hover:bg-white/20 text-white rounded-full p-3 transition-colors"
        style={{ top: "calc(env(safe-area-inset-top, 0px) + 8px)" }}>
        <X className="w-5 h-5" />
      </button>

      <div className="absolute left-1/2 -translate-x-1/2 text-white/70 text-sm leading-[44px]" style={{ top: "calc(env(safe-area-inset-top, 0px) + 8px)" }}>
        {atual + 1} / {total}
      </div>

      {total > 1 && (
        <button type="button" aria-label={t("activities.fotoAnterior", "Foto anterior")} onClick={(e) => { e.stopPropagation(); anterior(); }} className="absolute left-4 bg-white/10 hover:bg-white/20 text-white rounded-full p-3 transition-colors">
          <ChevronLeft className="w-6 h-6" />
        </button>
      )}

      <div className="max-w-[90vw] max-h-[85vh] flex flex-col items-center justify-center gap-2" onClick={(e) => e.stopPropagation()}>
        <img src={fotos[atual]} alt={t("activities.foto4", "Foto {{atual}}", { atual: atual + 1 })} className="max-w-full max-h-[80vh] object-contain rounded-lg shadow-2xl" />
        {legenda ? <span className="text-amber-200 text-xs font-medium">{legenda}</span> : null}
      </div>

      {total > 1 && (
        <button type="button" aria-label={t("activities.proximaFoto", "Próxima foto")} onClick={(e) => { e.stopPropagation(); proxima(); }} className="absolute right-4 bg-white/10 hover:bg-white/20 text-white rounded-full p-3 transition-colors">
          <ChevronRight className="w-6 h-6" />
        </button>
      )}

      {total > 1 && (
        <div className="absolute left-0 right-0 flex justify-center gap-2 px-4 overflow-x-auto" style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 8px)" }}>
          {fotos.map((url, idx) => (
            <button
              key={idx}
              type="button"
              onClick={(e) => { e.stopPropagation(); onMudar(idx); }}
              className={`flex-shrink-0 w-12 h-12 rounded-md overflow-hidden border-2 transition-all ${idx === atual ? "border-emerald-400 scale-110" : "border-white/30 hover:border-white/60"}`}
            >
              <img src={url} alt="" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
