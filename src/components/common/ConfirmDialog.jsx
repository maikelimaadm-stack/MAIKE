import React from "react";
import { Trash2, X } from "lucide-react";
import { Dialog, DialogPortal } from "@/components/ui/dialog";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

/**
 * Pedido de confirmação — sempre no centro da tela.
 * Cancelar: X + texto (ou Esc). Excluir (destructive): lixeira + texto vermelhos, fundo cinza (paridade toolbar).
 * `soInformar`: aviso com um botão só ("Entendi") (D-PROD-121).
 * No celular os botões ocupam a largura, com 44 px de altura (D-PROD-121).
 *
 * @param {{ open: boolean, onOpenChange?: (v: boolean) => void, title?: string, description?: React.ReactNode, onConfirm?: () => void, confirmText?: string, cancelText?: string, variant?: string, soInformar?: boolean }} props
 */
export default function ConfirmDialog({
  open,
  onOpenChange,
  title = t("common.confirmeAExclusao", "Confirme a exclusão"),
  description = t("common.temCertezaQueDesejaExcluirEsteItem", "Tem certeza que deseja excluir este item? Esta ação não pode ser desfeita."),
  onConfirm,
  confirmText = t("common.excluir", "Excluir"),
  cancelText = t("common.cancelar", "Cancelar"),
  variant = "default",
  soInformar = false,
}) {
  const isDestructive = variant === "destructive" || variant === "danger";

  const handleConfirm = () => {
    onConfirm?.();
    onOpenChange?.(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogPrimitive.Overlay
          className={cn(
            "mg-confirm-dialog__fundo fixed inset-0 z-[100] bg-black/45",
            "data-[state=open]:animate-in data-[state=closed]:animate-out",
            "data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
          )}
        />
        <DialogPrimitive.Content
          // A ação que abriu o pedido já passou pela permissão: o "Excluir" daqui não é conferido de novo pelo rótulo.
          data-permissao-explicita=""
          onInteractOutside={(event) => event.preventDefault()}
          // Esc é o Cancelar, e só dele: a folha ou a janela de baixo não pode fechar junto.
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onOpenChange?.(false);
          }}
          className={cn(
            "mg-confirm-dialog__camada fixed inset-0 z-[101] flex items-center justify-center p-4",
            "border-0 bg-transparent shadow-none outline-none",
            "data-[state=open]:animate-in data-[state=closed]:animate-out",
            "data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
          )}
          style={{ transform: "none", left: 0, top: 0, right: 0, bottom: 0 }}
        >
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          <div
            className={cn(
              "mg-confirm-dialog cadastro-b1 b1ref b1-portal-compras",
              isDestructive && "mg-confirm-dialog--danger",
            )}
            role="alertdialog"
            aria-labelledby="mg-confirm-title"
            aria-describedby="mg-confirm-desc"
          >
            <div className="mg-confirm-dialog__h">
              <span id="mg-confirm-title" className="mg-confirm-dialog__t">
                {title}
              </span>
            </div>
            <div id="mg-confirm-desc" className="mg-confirm-dialog__b">
              {description}
            </div>
            <div className="mg-confirm-dialog__f">
              <span className="mg-confirm-dialog__espaco" />
              {soInformar ? null : (
              <button
                type="button"
                className="tb-btn tb-btn-gray shrink-0"
                title={cancelText}
                aria-label={cancelText}
                onClick={() => onOpenChange?.(false)}
              >
                <X className="h-4 w-4" aria-hidden />
                {cancelText}
              </button>
              )}
              <button
                type="button"
                className={cn(
                  "tb-btn shrink-0",
                  isDestructive ? "tb-btn-red mg-confirm-dialog__excluir" : "tb-btn-green mg-confirm-dialog__ok",
                )}
                title={confirmText}
                aria-label={confirmText}
                onClick={handleConfirm}
              >
                {isDestructive ? <Trash2 className="h-4 w-4" aria-hidden /> : null}
                {confirmText}
              </button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
