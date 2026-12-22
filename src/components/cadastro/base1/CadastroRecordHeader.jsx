import React from "react";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { IconBtn } from "./Base1Ui";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Bookmark = ICONE_DO_CONTROLE.marcaDoRegistro.web;
const ChevronLeft = ICONE_DO_CONTROLE.anterior.web;
const ChevronRight = ICONE_DO_CONTROLE.seguinte.web;
const ChevronsLeft = ICONE_DO_CONTROLE.primeiro.web;
const ChevronsRight = ICONE_DO_CONTROLE.ultimo.web;

/**
 * Cabeçalho de registro Modelo Base1 (código • título + navegação entre registros).
 *
 * @param {object} props
 * @param {string} props.title
 * @param {string} [props.code]
 * @param {number} [props.index] 0-based
 * @param {number} [props.total]
 * @param {(index: number) => void} [props.onGo]
 * @param {boolean} [props.navDisabled] bloqueia nav durante edição/lançamento
 * @param {boolean} [props.joinShell] cabeçalho dentro do `mg-shell--join-table` (sem card solto)
 */
export default function CadastroRecordHeader({
  title,
  code,
  index = 0,
  total = 0,
  onGo,
  navDisabled = false,
  joinShell = false,
}) {
  const showNav = total > 1 && onGo;
  const atStart = index <= 0;
  const atEnd = index >= total - 1;

  return (
    <div
      className={cn(
        "mg-toolbar flex-wrap no-print shrink-0",
        joinShell ? "mg-toolbar--join border-b border-[var(--mg-divider)]" : "mg-card",
      )}
      data-testid="cadastro-record-header"
    >
      <Bookmark className="h-4 w-4 text-[var(--mg-icon)] shrink-0" aria-hidden />
      <span className="mg-b1-record-heading">
        {code ? (
          <>
            {code} <span className="mg-b1-record-sep">•</span>{" "}
          </>
        ) : null}
        {title}
      </span>
      {showNav ? (
        <span className="ml-auto flex items-center gap-1 shrink-0">
          <IconBtn
            size="sm"
            aria-label={t("common.primeiroRegistro", "Primeiro registro")}
            disabled={navDisabled || atStart}
            onClick={() => onGo(0)}
          >
            <ChevronsLeft className="h-4 w-4" />
          </IconBtn>
          <IconBtn
            size="sm"
            aria-label={t("common.registroAnterior", "Registro anterior")}
            disabled={navDisabled || atStart}
            onClick={() => onGo(index - 1)}
          >
            <ChevronLeft className="h-4 w-4" />
          </IconBtn>
          <span className="mg-b1-record-nav">
            {index + 1}/{total}
          </span>
          <IconBtn
            size="sm"
            aria-label={t("common.proximoRegistro", "Próximo registro")}
            disabled={navDisabled || atEnd}
            onClick={() => onGo(index + 1)}
          >
            <ChevronRight className="h-4 w-4" />
          </IconBtn>
          <IconBtn
            size="sm"
            aria-label={t("common.ultimoRegistro", "Último registro")}
            disabled={navDisabled || atEnd}
            onClick={() => onGo(total - 1)}
          >
            <ChevronsRight className="h-4 w-4" />
          </IconBtn>
        </span>
      ) : null}
    </div>
  );
}
