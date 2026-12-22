import { useCallback, useRef, useState } from "react";
import { notifyWarning } from "@/lib/maikeNotify";
import { CONSULTA_DO_CELULAR } from "@/lib/base1/modeloMobile";
import { t } from "@/lib/i18n";

/**
 * A forma em que a lista abre: no celular (até 639px), em linhas (`cards`); no resto, em tabela. É a mesma regra em
 * toda tela de lista (D-PROD-497: antes, as telas que não passavam a forma abriam em tabela também no celular).
 * @returns {'table'|'cards'}
 */
export function formaInicialDaLista() {
  return typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(CONSULTA_DO_CELULAR).matches
    ? "cards"
    : "table";
}

/**
 * Estado compartilhado do chrome Base1 em telas lista/detalhe.
 * @param {{ initialViewMode?: 'table'|'record'|'cards' }} [opts] sem `initialViewMode`, vale `formaInicialDaLista()`
 */
export function useCadastroListaChromeState({ initialViewMode: formaPedida } = {}) {
  const [initialViewMode] = useState(() => formaPedida ?? formaInicialDaLista());
  const [selectedIds, setSelectedIds] = useState([]);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [filtersActive, setFiltersActive] = useState(false);
  const [resetFiltersKey, setResetFiltersKey] = useState(0);
  const [viewMode, setViewMode] = useState(
    /** @type {'table'|'record'|'cards'} */ (initialViewMode),
  );
  // D-PROD-497: a forma da lista (tabela ou cartões) em que a pessoa estava antes de abrir um registro. Sair do
  // registro volta para ela; antes voltava sempre para a tabela, e no celular a lista em linhas virava tabela.
  const formaDaListaRef = useRef(/** @type {'table'|'cards'} */ (initialViewMode === "cards" ? "cards" : "table"));
  if (viewMode !== "record") formaDaListaRef.current = viewMode;

  const onSelectionChange = useCallback((ids) => {
    setSelectedIds((prev) => {
      if (prev.length === ids.length && prev.every((id, i) => id === ids[i])) {
        return prev;
      }
      return ids;
    });
  }, []);

  const applySearch = useCallback((next) => {
    const value = typeof next === "string" ? next : searchInput;
    setSearchInput(value);
    setAppliedSearch(value);
  }, [searchInput]);

  const clearFilters = useCallback(() => {
    setResetFiltersKey((k) => k + 1);
  }, []);

  /**
   * @param {'table'|'record'|'cards'|'list'} pedido `list` é o voltar do registro: a forma de lista (tabela ou
   *   cartões) em que a pessoa estava antes de abrir o registro (D-PROD-497)
   * @param {{ onOpenRecord?: (id?: string) => boolean|void; onExitRecord?: () => void }} [options]
   */
  const handleViewModeChange = useCallback((pedido, options) => {
    const mode = pedido === "list" ? formaDaListaRef.current : pedido;
    const { onOpenRecord, onExitRecord } = options ?? {};
    if (mode === "record") {
      if (selectedIds.length > 1) {
        notifyWarning(t("common.atencao", "Atenção"), t("common.selecioneApenasUmRegistroParaAbrirNo", "Selecione apenas um registro para abrir no modo Registro."));
        return;
      }
      if (selectedIds.length === 1) {
        // Não força viewMode aqui — a página só entra em registro se abrir o form.
        onOpenRecord?.(selectedIds[0]);
        return;
      }
      // 0 selecionados: a página pode abrir o primeiro da lista (retorna true).
      // Se não abrir, mantém o aviso para o usuário selecionar.
      const opened = onOpenRecord?.(undefined);
      if (opened !== true) {
        notifyWarning(t("common.atencao", "Atenção"), t("common.selecioneUmRegistroParaAbrirNoModo", "Selecione um registro para abrir no modo Registro."));
      }
      return;
    }
    if (viewMode === "record" && mode !== "record") {
      onExitRecord?.();
    }
    setViewMode(mode);
  }, [selectedIds, viewMode]);

  const exitRecordView = useCallback(() => {
    setViewMode(formaDaListaRef.current);
  }, []);

  return {
    selectedIds,
    setSelectedIds,
    searchInput,
    setSearchInput,
    appliedSearch,
    applySearch,
    searchActive: Boolean(appliedSearch.trim()),
    filtersActive,
    setFiltersActive,
    resetFiltersKey,
    clearFilters,
    viewMode,
    setViewMode,
    onSelectionChange,
    handleViewModeChange,
    exitRecordView,
  };
}
