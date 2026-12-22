import React from "react";
import { Button } from "@/components/ui/button";
import {
  Filter, List, Check, X, Paperclip, MoreHorizontal, Plus,
  ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight,
  Trash2, Copy, Pencil, Settings2
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import FolhaDeMenu from "@/components/common/FolhaDeMenu";
import { useCelular } from "@/components/common/MobileSheet";
import { t } from "@/lib/i18n";

const iconButtonClass =
  "h-8 w-9 rounded-none border-y-0 border-l-0 border-r border-slate-200 bg-white hover:bg-[#FAFCFE] text-slate-500 hover:text-slate-800 shadow-none transition-colors";

const TipBtn = ({ title, children }) => (
  <TooltipProvider delayDuration={300}>
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="bottom" className="rounded-md bg-slate-900 text-white border-0 shadow-md px-2.5 py-1 text-xs font-medium">
        {title}
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>
);

export default function LegacyRecordToolbar({
  title,
  operationLabel,
  badgeLabel = t("livestock.lote3", "LOTE"),
  showSaveActions = false,
  showEditAction = false,
  showDeleteDuplicateActions = true,
  showUtilityActions = true,
  onCancel,
  onSave,
  onEditRecord,
  onSettingsClick,
  onLayoutConfigClick,
  onAttachClick,
  attachDisabled = false,
  onToggleView,
  onBack,
  total = 0,
  currentIndex = 0,
  onNew,
  onFirst,
  onPrevious,
  onNext,
  onLast,
  onDelete,
  onDuplicate,
  onRefresh,
  filterOpen = false,
  filterActive = false,
  onToggleFilter,
  onClearFilter
}) {
  const canNavigate = total > 0;
  const [menuAberto, setMenuAberto] = React.useState(false);
  const celular = useCelular();
  /** As ações do menu "…" que este registro tem (o menu da página e a folha do celular usam esta lista). */
  const acoesDoMenu = [
    { id: "layout", rotulo: t("livestock.layoutDoFormulario", "Layout do formulário"), acao: onLayoutConfigClick },
    { id: "campos", rotulo: t("livestock.camposPersonalizados", "Campos personalizados"), acao: onSettingsClick },
  ];
  const isFirst = currentIndex <= 0;
  const isLast = currentIndex >= total - 1;

  return (
    <div className="bg-white border-b border-slate-200 shadow-sm">
      {/* Main toolbar row */}
      <div className="flex items-center h-9 overflow-x-auto whitespace-nowrap border-b border-slate-200">

        {/* Left nav group */}
        <div className="flex items-center h-full border-r border-slate-200">
          {onBack && (
            <TipBtn title={t("common.voltar", "Voltar")}>
              <Button type="button" variant="ghost" size="icon" onClick={onBack} className={iconButtonClass}>
                <ChevronLeft className="w-4 h-4" />
              </Button>
            </TipBtn>
          )}
          <TipBtn title={t("livestock.visualizarTabela", "Visualizar tabela")}>
            <Button type="button" variant="ghost" size="icon" onClick={onToggleView} className={iconButtonClass}>
              <List className="w-4 h-4" />
            </Button>
          </TipBtn>
        </div>

        {/* New */}
        <TipBtn title={t("livestock.novoRegistro2", "Novo registro")}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onNew}
            className="ds-botao--principal h-8 w-9 rounded-none border-y-0 border-l-0 border-r border-emerald-200 bg-emerald-500 hover:bg-emerald-600 text-white shadow-none transition-colors"
          >
            <Plus className="w-4 h-4" />
          </Button>
        </TipBtn>

        {/* Filter */}
        {onToggleFilter && (
          <TipBtn title={filterActive ? t("livestock.filtroAtivoCliqueParaGerenciar", "Filtro ativo — clique para gerenciar") : t("common.filtros", "Filtros")}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onToggleFilter}
              aria-pressed={Boolean(filterOpen || filterActive)}
              className={
                filterOpen || filterActive
                  ? "relative h-8 w-9 rounded-none border-y-0 border-l-0 border-r border-red-300 bg-red-500 hover:bg-red-600 text-white shadow-none transition-colors"
                  : iconButtonClass
              }
            >
              <Filter className="w-4 h-4" />
              {filterActive && (
                <span
                  onClick={(e) => { e.stopPropagation(); onClearFilter?.(); }}
                  className="absolute -top-1 -right-1 h-3.5 w-3.5 rounded-full bg-white text-red-600 border border-red-400 text-[10px] leading-[13px] font-bold cursor-pointer"
                >
                  ×
                </span>
              )}
            </Button>
          </TipBtn>
        )}

        {/* Record navigation */}
        <div className="flex items-center h-full border-l border-slate-200">
          <TipBtn title={t("common.primeiroRegistro", "Primeiro registro")}>
            <Button type="button" variant="ghost" size="icon" onClick={onFirst} disabled={!canNavigate || isFirst} className={iconButtonClass}>
              <ChevronsLeft className="w-4 h-4" />
            </Button>
          </TipBtn>
          <TipBtn title={t("common.registroAnterior", "Registro anterior")}>
            <Button type="button" variant="ghost" size="icon" onClick={onPrevious} disabled={!canNavigate || isFirst} className={iconButtonClass}>
              <ChevronLeft className="w-4 h-4" />
            </Button>
          </TipBtn>
          <TipBtn title={t("common.proximoRegistro", "Próximo registro")}>
            <Button type="button" variant="ghost" size="icon" onClick={onNext} disabled={!canNavigate || isLast} className={iconButtonClass}>
              <ChevronRight className="w-4 h-4" />
            </Button>
          </TipBtn>
          <TipBtn title={t("common.ultimoRegistro", "Último registro")}>
            <Button type="button" variant="ghost" size="icon" onClick={onLast} disabled={!canNavigate || isLast} className={iconButtonClass}>
              <ChevronsRight className="w-4 h-4" />
            </Button>
          </TipBtn>
        </div>

        {/* Edit */}
        {showEditAction && (
          <TipBtn title={t("livestock.editarRegistro", "Editar registro")}>
            <Button type="button" variant="ghost" size="icon" onClick={onEditRecord} className={`${iconButtonClass} border-l border-slate-200`}>
              <Pencil className="w-4 h-4" />
            </Button>
          </TipBtn>
        )}

        {/* Delete / Duplicate */}
        {showDeleteDuplicateActions && (
          <TipBtn title={t("livestock.excluirRegistro", "Excluir registro")}>
            <Button type="button" variant="ghost" size="icon" onClick={onDelete} disabled={!canNavigate} className={`${iconButtonClass} border-l border-slate-200 hover:text-red-600 hover:bg-red-50`}>
              <Trash2 className="w-4 h-4" />
            </Button>
          </TipBtn>
        )}
        {showDeleteDuplicateActions && (
          <TipBtn title={t("livestock.duplicarRegistro", "Duplicar registro")}>
            <Button type="button" variant="ghost" size="icon" onClick={onDuplicate} disabled={!canNavigate} className={iconButtonClass}>
              <Copy className="w-4 h-4" />
            </Button>
          </TipBtn>
        )}

        {/* Save / Cancel */}
        {showSaveActions && (
          <div className="flex items-center h-full border-l border-slate-200">
            <TipBtn title={t("livestock.salvarAlteracoes", "Salvar alterações")}>
              <Button type="button" variant="ghost" size="icon" onClick={onSave} className={`${iconButtonClass} text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50`}>
                <Check className="w-4 h-4" />
              </Button>
            </TipBtn>
            <TipBtn title={t("livestock.descartarAlteracoes", "Descartar alterações")}>
              <Button type="button" variant="ghost" size="icon" onClick={onCancel} className={`${iconButtonClass} hover:text-red-600 hover:bg-red-50`}>
                <X className="w-4 h-4" />
              </Button>
            </TipBtn>
          </div>
        )}

        {/* Right group */}
        <div className="ml-auto flex items-center h-full border-l border-slate-200">
          {showUtilityActions && (
            <TipBtn title={attachDisabled ? t("livestock.salveORegistroAntesDeAnexar", "Salve o registro antes de anexar") : t("common.anexos", "Anexos")}>
              <Button type="button" variant="ghost" size="icon" onClick={onAttachClick} disabled={attachDisabled} className={iconButtonClass}>
                <Paperclip className="w-4 h-4" />
              </Button>
            </TipBtn>
          )}

          {showUtilityActions && (
            // D-PROD-495: no celular o "…" abre a folha de menu (igual no app e no site), só com as ações que o registro tem.
            <DropdownMenu open={menuAberto && !celular} onOpenChange={setMenuAberto}>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className={iconButtonClass}>
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 rounded-lg shadow-lg border border-slate-200 p-1">
                <DropdownMenuItem onClick={onLayoutConfigClick} disabled={!onLayoutConfigClick} className="h-8 cursor-pointer gap-2 text-xs rounded-md">
                  <Settings2 className="w-3.5 h-3.5 text-slate-500" />
                  {t("livestock.layoutDoFormulario", "Layout do formulário")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onSettingsClick} disabled={!onSettingsClick} className="h-8 cursor-pointer gap-2 text-xs rounded-md">
                  <Settings2 className="w-3.5 h-3.5 text-slate-500" />
                  {t("livestock.camposPersonalizados", "Campos personalizados")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {showUtilityActions ? (
            <FolhaDeMenu
              aberta={celular && menuAberto}
              aoFechar={() => setMenuAberto(false)}
              titulo={t("common.maisOpcoes", "Mais opções")}
              itens={acoesDoMenu.filter((a) => a.acao).map((a) => ({ id: a.id, titulo: a.rotulo, simbolo: "gearshape" }))}
              aoEscolher={(id) => acoesDoMenu.find((a) => a.id === id)?.acao?.()}
              testId="menu-do-registro"
            />
          ) : null}

          {/* Counter */}
          <div className="h-full px-3 border-r border-slate-200 bg-[#FAFCFE] flex items-center justify-center min-w-[3rem]">
            <span className="text-xs font-semibold text-slate-700">
              {total > 0 ? <>{currentIndex + 1}<span className="text-slate-400 font-normal">/{total}</span></> : total}
            </span>
          </div>
        </div>
      </div>

      {/* Record title bar */}
      <div className="h-7 flex items-center gap-2 bg-gradient-to-r from-slate-50 to-white border-b border-slate-100 px-3">
        <span className="px-1.5 py-0.5 rounded bg-slate-600 text-white text-[10px] font-bold uppercase tracking-wide">
          {badgeLabel}
        </span>
        <span className="text-xs font-semibold text-slate-700 uppercase truncate min-w-0 flex-1">{title}</span>
        {operationLabel && (
          <span className="ml-auto text-[10px] font-bold text-emerald-700 uppercase tracking-wide whitespace-nowrap">
            {operationLabel}
          </span>
        )}
      </div>
    </div>
  );
}