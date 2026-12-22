import React from "react";
import { Check, X } from "lucide-react";
import MobileSheet, { MobileSheetPortalCtx, useCelular } from "@/components/common/MobileSheet";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { B1LinhasTela } from "@/components/cadastro/base1/B1Linhas";
import { t } from "@/lib/i18n";

/** Slot do canto direito do cabeçalho (ex.: limpar filtros). */
export const MapaFiltrosHeaderRightCtx = React.createContext(
  /** @type {(node: React.ReactNode) => void} */ (() => {}),
);

/**
 * O "limpar" do conteúdo, para o cabeçalho da folha do celular (D-PROD-495): o conteúdo diz se há filtro ligado e
 * como limpar; a folha escreve "Limpar" no lugar do ✕, como nas folhas de filtro das listas.
 */
export const MapaFiltrosLimparCtx = React.createContext(
  /** @type {(info: null | { ativo: boolean, limpar: () => void }) => void} */ (() => {}),
);

const semAcao = () => {};

/** Painel compartilhado entre filtros e visualização: ao lado do mapa no computador e no tablet; no celular, a
 * folha inteira do Design System (D-PROD-495), com "Limpar" de um lado e o ✓ do outro, e o corpo no modelo Base1
 * do celular (D-PROD-593).
 * @param {{open: boolean, onOpenChange: (open: boolean) => void, children: React.ReactNode, side?: "left" | "right", titulo?: string, fecharLabel?: string}} props
 */
export default function MapaFiltrosPainel({
  open,
  onOpenChange,
  children,
  side = "left",
  titulo = t("common.filtros", "Filtros"),
  fecharLabel = t("maps.fecharFiltros", "Fechar filtros"),
}) {
  const [alvoFolha, setAlvoFolha] = React.useState(/** @type {HTMLElement | null} */ (null));
  const [acaoDireita, setAcaoDireita] = React.useState(/** @type {React.ReactNode} */ (null));
  const [limpar, setLimpar] = React.useState(/** @type {null | { ativo: boolean, limpar: () => void }} */ (null));
  const celular = useCelular();

  if (celular) {
    return (
      <MobileSheet
        open={open}
        onClose={() => onOpenChange(false)}
        label={titulo}
        title={titulo}
        initialLarge
        className="mk-map-filter-folha mk-fm-folha"
        headerStart={
          limpar?.ativo ? (
            <button type="button" className="mk-sheet__limpar" aria-label={t("common.limparFiltros", "Limpar filtros")} onClick={limpar.limpar}>
              {t("common.limpar", "Limpar")}
            </button>
          ) : null
        }
        // Cada toque já vale no mapa; o ✓ só conclui.
        headerAction={
          <button type="button" className="mk-sheet__new mk-sheet__new--salvar" aria-label={t("common.concluir", "Concluir")} title={t("common.concluir", "Concluir")} onClick={() => onOpenChange(false)}>
            <Check size={22} aria-hidden />
          </button>
        }
      >
        <MapaFiltrosHeaderRightCtx.Provider value={semAcao}>
          {/* MODELO BASE1 DO CELULAR (D-PROD-593): o corpo da folha é a tela do modelo (fundo e margens); o conteúdo
              desenha com as peças do modelo (cartões e linhas). */}
          <MapaFiltrosLimparCtx.Provider value={setLimpar}>
            <B1LinhasTela>{children}</B1LinhasTela>
          </MapaFiltrosLimparCtx.Provider>
        </MapaFiltrosHeaderRightCtx.Provider>
      </MobileSheet>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={side} className={`mk-map-filter-host mk-map-filter-host--${side}`}
        onEscapeKeyDown={(event) => {
          if (alvoFolha?.querySelector(".mk-sheet-root")) event.preventDefault();
        }}>
        <div className="mk-map-filter-sheet h-full overflow-y-auto">
        <SheetHeader className="mk-map-filter-header">
          <button type="button" className="mk-map-panel-close" aria-label={fecharLabel} onClick={() => onOpenChange(false)}><X size={16} aria-hidden /></button>
          <SheetTitle className="text-sm">{titulo}</SheetTitle>
          {acaoDireita ?? <span aria-hidden />}
        </SheetHeader>
        <MobileSheetPortalCtx.Provider value={alvoFolha}>
          <MapaFiltrosHeaderRightCtx.Provider value={setAcaoDireita}>
            <div className="mt-3">{children}</div>
          </MapaFiltrosHeaderRightCtx.Provider>
        </MobileSheetPortalCtx.Provider>
        </div>
        {/* Fora do recorte/rolagem lateral, mas dentro do modal para foco/toque. */}
        <div ref={setAlvoFolha} />
      </SheetContent>
    </Sheet>
  );
}
