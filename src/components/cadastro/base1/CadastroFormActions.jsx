import React from "react";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Check = ICONE_DA_ACAO.salvar.web;
const X = ICONE_DA_ACAO.fechar.web;

/**
 * Rodapé de formulário — botões pill Base1 (verde/cinza). Deve ficar dentro de `.cadastro-b1`.
 */
export default function CadastroFormActions({
  onCancel,
  submitLabel = t("common.salvar", "Salvar"),
  cancelLabel = t("common.cancelar", "Cancelar"),
  isSubmitting = false,
  extra = null,
}) {
  return (
    <div className="flex flex-col-reverse lg:flex-row justify-end items-stretch lg:items-center gap-1 pt-2 border-t border-[var(--mg-divider)]">
      {extra}
      {onCancel ? (
        <button type="button" className="tb-btn tb-btn-gray" onClick={onCancel}>
          <X className="h-4 w-4" aria-hidden />
          {cancelLabel}
        </button>
      ) : null}
      <button type="submit" className="tb-btn tb-btn-green" disabled={isSubmitting}>
        <Check className="h-4 w-4" aria-hidden />
        {submitLabel}
      </button>
    </div>
  );
}
