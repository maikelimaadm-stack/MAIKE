import React from "react";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const ChevronLeft = ICONE_DA_ACAO.voltar.web;

/**
 * Cabeçalho de página cadastro alinhado ao chrome Base1.
 */
export default function CadastroWorkspaceHeader({ title, subtitle, isDetail, onBack, toolbar }) {
  return (
    <header className="mk-painel__cab mg-card flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between px-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {isDetail && onBack ? (
          // D-PROD-564: o voltar é só o ‹, à esquerda, como em todas as telas.
          <button
            type="button"
            className="tb-btn tb-btn-gray tb-btn-icon w-fit -ml-1"
            onClick={onBack}
            aria-label={t("common.voltar", "Voltar")}
            title={t("common.voltar", "Voltar")}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
        <h1 className="mk-painel__titulo text-base font-semibold text-[var(--mg-text-1)] truncate">{title}</h1>
        {subtitle ? (
          <p className="text-xs text-[var(--mg-text-2)] leading-snug">{subtitle}</p>
        ) : null}
      </div>
      {toolbar ? (
        <div className="flex flex-wrap items-center gap-2 shrink-0 cadastro-b1">{toolbar}</div>
      ) : null}
    </header>
  );
}
