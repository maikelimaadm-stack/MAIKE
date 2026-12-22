import React from "react";
import { createPortal } from "react-dom";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, Loader2, X } from "lucide-react";
import MobileSheet, { MobileSheetPortalCtx, useMediaQuery } from "@/components/common/MobileSheet";
import { useLayoutFixo } from "@/hooks/useLayoutFixo";
import { PillBtn } from "@/components/cadastro/base1/Base1Ui";
import { useMovimentoBase1 } from "@/components/cadastro/base1/movimentoBase1";
import { useCascoBase1 } from "@/components/cadastro/base1/telaBase1";
import { camadaDoTopo, useVoltar } from "@/lib/app/botaoVoltar";
import { useCabecalhoDoSistema } from "@/lib/nativo/useTopoNativoIos";
import { CONSULTAS_DE_TELA } from "@/lib/tela/faixas";
import { t } from "@/lib/i18n";

/**
 * Celular (D-PROD-494): o cadastro aberto pelo "Novo" de uma lista é uma TELA INTEIRA, igual à de um registro novo —
 * ✕ Cancelar, o título e ✓ Salvar no topo. No app do iPhone a barra do sistema fica no lugar deste cabeçalho, como
 * nas outras telas (`useCabecalhoDoSistema`). Antes era uma folha: abria mais curta que a tela.
 *
 * @param {{ onClose: () => void, title: string, formId: string, saving: boolean,
 *   casco: (el: Element | null) => void, children: React.ReactNode }} props
 */
function PaginaDoCadastroRapido({ onClose, title, formId, saving, casco, children }) {
  const alvo = React.useContext(MobileSheetPortalCtx);
  const cab = useCabecalhoDoSistema();
  const camada = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  const fechar = React.useRef(onClose);
  fechar.current = onClose;

  // O voltar do Android fecha esta tela quando ela é a de cima, como o ✕ (D-PROD-427).
  useVoltar(() => fechar.current(), { camada });

  React.useEffect(() => {
    // O leitor de tela e o teclado entram na tela nova; um campo que já pediu o foco (autoFocus) fica com ele.
    const el = camada.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    // Esc fecha só quando esta tela é a de cima: com uma lista aberta por cima, o Esc é dela.
    const onKey = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === "Escape" && camadaDoTopo() === camada.current) fechar.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return createPortal(
    <div ref={camada} className="mk-cr-pagina" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-testid="cadastro-rapido-pagina">
      <div className="mk-mhdr mk-mhdr--edit mk-cr-pagina__cab" {...cab}>
        <button type="button" className="mk-mhdr__round" onClick={onClose} disabled={saving} aria-label={t("common.cancelar", "Cancelar")} title={t("common.cancelar", "Cancelar")}>
          <X size={20} aria-hidden />
        </button>
        <div className="mk-mhdr__center">
          <span className="mk-mhdr__title">{title}</span>
        </div>
        <button
          type="submit"
          form={formId}
          className="mk-mhdr__round mk-mhdr__round--salvar"
          disabled={saving}
          aria-label={saving ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
          title={t("common.salvar", "Salvar")}
        >
          {saving ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Check size={22} aria-hidden />}
        </button>
      </div>
      <div className="mk-cr-pagina__corpo">
        <div ref={casco} className="mk-cr__corpo cadastro-b1 cadastro-b1--full-page">
          {children}
        </div>
      </div>
    </div>,
    alvo ?? document.body,
  );
}

/**
 * Cadastro rápido aberto pelo + de uma lista de seleção (D-PROD-95): o
 * formulário da entidade abre por cima do formulário atual, que fica intacto.
 *
 * - Celular (abaixo de 640px, D-PROD-494): tela inteira, com ✕ / ✓ no topo, como a tela de um registro novo.
 * - Tablet: folha grande com ✕ / ✓ redondos no cabeçalho.
 * - Desktop (≥1024px, D-PROD-106): diálogo de desktop — título à esquerda,
 *   ✕ Cancelar e ✓ Salvar com os mesmos botões da barra do registro. Nada de
 *   folha, alça ou botões redondos do celular.
 *
 * ✓ envia o `<form id={formId}>`.
 *
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   title: string,
 *   formId: string,
 *   saving?: boolean,
 *   children: React.ReactNode,
 * }} props
 */
export default function CadastroRapidoSheet({ open, onClose, title, formId, saving = false, children }) {
  const desktopAgora = useMediaQuery(CONSULTAS_DE_TELA.computador);
  const celularAgora = useMediaQuery(CONSULTAS_DE_TELA.pecasDeCelular);
  // D-PROD-656: aberto, fica na apresentação em que abriu — girar o tablet não remonta o formulário.
  const modo = useLayoutFixo(celularAgora ? "celular" : desktopAgora ? "desktop" : "tablet", { ativo: open });
  const desktop = modo === "desktop";
  const celular = modo === "celular";
  // O formulário aberto aqui é uma tela Base1 (`cadastro-b1--full-page`): vale o movimento do design (D-PROD-165).
  useMovimentoBase1(open);
  const casco = useCascoBase1();

  if (celular) {
    if (!open || typeof document === "undefined") return null;
    return (
      <PaginaDoCadastroRapido onClose={onClose} title={title} formId={formId} saving={saving} casco={casco}>
        {children}
      </PaginaDoCadastroRapido>
    );
  }

  if (desktop) {
    return (
      <DialogPrimitive.Root open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="mk-crd-scrim" />
          <DialogPrimitive.Content className="mk-crd" aria-describedby={undefined}>
            <div className="mk-crd__head cadastro-b1">
              <DialogPrimitive.Title className="mk-crd__title">{title}</DialogPrimitive.Title>
              <div className="mk-crd__acoes">
                <PillBtn tone="gray" className="mg-act-ic mg-act-cancelar" onClick={onClose} disabled={saving} aria-label={t("common.cancelar", "Cancelar")} title={t("common.cancelar", "Cancelar")}>
                  <X className="h-4 w-4" aria-hidden />
                </PillBtn>
                <PillBtn
                  type="submit"
                  form={formId}
                  className="mg-act-ic mg-act-novo mg-act-salvar"
                  disabled={saving}
                  aria-label={saving ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
                  title={saving ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
                </PillBtn>
              </div>
            </div>
            <div className="mk-crd__body">
              <div ref={casco} className="mk-cr__corpo cadastro-b1 cadastro-b1--full-page">{children}</div>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    );
  }

  return (
    <MobileSheet
      open={open}
      onClose={onClose}
      label={title}
      title={title}
      initialLarge
      className="mk-cr"
      headerAction={
        <button
          type="submit"
          form={formId}
          className="mk-sheet__new mk-sheet__new--salvar"
          aria-label={saving ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
          title={t("common.salvar", "Salvar")}
          disabled={saving}
        >
          {saving ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Check size={22} aria-hidden />}
        </button>
      }
    >
      <div ref={casco} className="mk-cr__corpo cadastro-b1 cadastro-b1--full-page">{children}</div>
    </MobileSheet>
  );
}
