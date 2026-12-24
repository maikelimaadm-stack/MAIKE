import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCelular, useMediaQuery } from "@/components/common/MobileSheet";
import { usePublishMobileShell } from "@/lib/mobileShellContext";
import MenuDaTela from "@/components/common/MenuDaTela";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { pedirFiltroPorCampo } from "./filtroPorCampoBus";
import CadastroSearchPill from "./CadastroSearchPill";
import BarraDePesquisaNoTeclado from "./BarraDePesquisaNoTeclado";
import CadastroMobileDial from "./CadastroMobileDial";
import { escolherNoMenuDaLista, itensDoMenuDaLista, itensDoMenuDoComputador } from "./menuDaListaCelular";
import {
  FluidSlot,
  IconBtn,
  IconeRaio,
  MgSelect,
  PillBtn,
  ViewSwitch,
} from "./Base1Ui";
import { CADASTRO_B1_PAGE_SIZES } from "./cadastroBase1List";
import { PortalComprasSkinProvider } from "./portalComprasSkinContext";
import { nomesDaContagem, textoDaSelecao, textoDoTotal } from "@/components/cadastro/base1/contagemBase1";
import { ContagemNomesContext, FiltrosRapidosSlotContext } from "./FiltrosRapidos";
import { NavegacaoDoRegistro, RegistroNavContext, temNavegacao } from "./registroNavBase1";
import { trocaJanela } from "./janelaUnica";
import { cn } from "@/lib/utils";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { CONSULTAS_DE_TELA } from "@/lib/tela/faixas";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Plus = ICONE_DA_ACAO.novo.web;
const Pencil = ICONE_DA_ACAO.editar.web;
const Trash2 = ICONE_DA_ACAO.excluir.web;
const FilterX = ICONE_DA_ACAO.limparFiltros.web;
const Copy = ICONE_DA_ACAO.duplicar.web;
const Vinculos = ICONE_DA_ACAO.vinculos.web;
const Paperclip = ICONE_DA_ACAO.anexar.web;
const Columns3 = ICONE_DA_ACAO.colunas.web;
const LayoutGrid = ICONE_DA_ACAO.layoutDosCartoes.web;
const ListChecks = ICONE_DA_ACAO.camposDaLista.web;
const ChevronsDown = ICONE_DA_ACAO.carregarMais.web;
const ListPlus = ICONE_DA_ACAO.mostrarFiltros.web;
const ListX = ICONE_DA_ACAO.recolherFiltros.web;
const ChevronLeft = ICONE_DO_CONTROLE.anterior.web;
const ChevronRight = ICONE_DO_CONTROLE.seguinte.web;
const Search = ICONE_DA_ACAO.buscar.web;
const SearchX = ICONE_DA_ACAO.limparBusca.web;
const Filter = ICONE_DA_ACAO.filtrar.web;
const Download = ICONE_DA_ACAO.exportar.web;
const Printer = ICONE_DA_ACAO.imprimir.web;
const ChevronsLeft = ICONE_DO_CONTROLE.primeiro.web;
const ChevronsRight = ICONE_DO_CONTROLE.ultimo.web;
const List = ICONE_DA_ACAO.verLista.web;
const Table2 = ICONE_DA_ACAO.verTabela.web;
const FileText = ICONE_DA_ACAO.verRegistro.web;

/** O símbolo do sistema das ações dos marcados no menu "Mais opções" (D-PROD-564). */
const SIMBOLO_DA_SELECAO = Object.freeze({ editar: sfDaAcao("editar"), duplicar: sfDaAcao("duplicar"), vinculos: sfDaAcao("vinculos"), excluir: sfDaAcao("excluir"), restaurar: sfDaAcao("restaurar") }); // D-PROD-565

/**
 * Chrome de listagem estilo Modelo Base1 (frota/equipamentos — CONTROLE-DE-ESTOQUE).
 *
 * @param {object} props
 * @param {import('react').ReactNode} props.children
 * @param {number} [props.selectedCount]
 * @param {number} [props.listados]
 * @param {number} [props.filtrados]
 * @param {number} [props.totais]
 * @param {() => void} [props.onNew]
 * @param {() => void} [props.onEdit]
 * @param {() => void} [props.onDelete]
 * @param {() => void} [props.onDuplicate]
 * @param {() => void} [props.onVinculos] (D-PROD-771) o que usa o registro marcado; só com um marcado
 * @param {string} [props.createLabel]
 * @param {string} [props.searchValue]
 * @param {(v: string) => void} [props.onSearchChange]
 * @param {(v?: string) => void} [props.onSearchApply]
 * @param {string} [props.searchCommittedValue] valor já aplicado (Cancelar restaura)
 * @param {boolean} [props.searchActive]
 * @param {string} [props.searchPlaceholder]
 * @param {{ id: string; label: string; secondary?: string }[]} [props.searchSuggestions]
 * @param {(item: { id: string; label: string; secondary?: string }) => void} [props.onSearchSuggestionPick]
 * @param {() => void} [props.onConfigureColumns]
 * @param {() => void} [props.onClearFilters]
 * @param {boolean} [props.filtersActive]
 * @param {'record'|'table'|'cards'} [props.viewMode]
 * @param {(m: 'record'|'table'|'cards'|'list') => void} [props.onViewModeChange] `list` é o voltar do registro: a forma
 *   de lista em que a pessoa estava (D-PROD-497)
 * @param {boolean} [props.recordModeAvailable]
 * @param {boolean} [props.cardsModeAvailable]
 * @param {string} [props.filterRailHint]
 * @param {import('react').ReactNode} [props.filterChips]
 * @param {import('react').ReactNode} [props.extraToolbar]
 * @param {Array<{ key: string, label: string, simbolo?: string, icon?: import('react').ReactNode, disabled?: boolean, title?: string, onSelect: () => void }>} [props.extraToolbarNoMenu]
 *   D-PROD-491: as ações do `extraToolbar`, descritas como itens. No celular o botão próprio da tela sai da linha da
 *   busca e estas ações vão para o menu "⋯" do cabeçalho (no tablet e no computador continua o `extraToolbar`).
 * @param {Array<{ key: string, label: string, icon: import('react').ReactNode, tone?: string, onSelect: () => void }>} [props.extraToolbarNoFlutuante]
 *   D-PROD-491: idem, para as ações do `extraToolbar` que agem no registro marcado: no celular vão para o botão
 *   flutuante, ao lado de Editar.
 * @param {string} [props.createText] D-PROD-254: com texto, o botão de criar mostra "+ texto" (a tela que tem ações vizinhas diferentes, como Registrar).
 * @param {Array<{ key: string, label: string, icon?: import('react').ReactNode, simbolo?: string, disabled?: boolean, hidden?: boolean, whileEditing?: boolean, onSelect: () => void }>} [props.additionalMoreActions]
 *   `whileEditing`: o item continua no menu Mais opções durante a edição (ex.: Anexos dos Lotes).
 * @param {string} [props.exportCsvLabel]
 * @param {() => void} [props.onExportCsv]
 * @param {() => void} [props.onPrint]
 * @param {number} [props.pageSize]
 * @param {(n: number) => void} [props.onPageSizeChange]
 * @param {boolean} [props.hasMore]
 * @param {boolean} [props.loadingMore]
 * @param {() => void} [props.onLoadMore]
 * @param {boolean} [props.carregarAoRolarNoComputador] (D-PROD-874) também no computador a lista carrega mais perto do fim
 * @param {string} [props.attachDisabledReason]
 * @param {() => void} [props.onAttach]
 * @param {boolean} [props.recordMode] modo registro (sem faixa de filtros / grade — corpo embutido)
 * @param {boolean} [props.recordEditing] em `recordMode`, true = `recordToolbar` (Salvar/Cancelar); false = toolbar de lista (leitura)
 * @param {import('react').ReactNode} [props.recordToolbar] barra de ações do registro (substitui Novo/Editar/…)
 * @param {import('react').ReactNode} [props.recordHeader] cabeçalho bookmark + navegação
 * @param {import('react').ReactNode} [props.recordBody] conteúdo rolável do registro
 * @param {boolean} [props.secondaryToolsLocked] oculta busca/alternador/menu (edição ou subfluxo ativo)
 * @param {import('react').ReactNode} [props.cardsToolbar] botões layout/campos dos cards (modo cards)
 * @param {import('react').RefObject<HTMLButtonElement | null>} [props.configureColumnsAnchorRef] âncora do popover de colunas (modo tabela)
 * @param {boolean} [props.showFilterRail] faixa `mg-pills-rail` (chips); false no piloto Marcas (limpar filtros só no menu ⋮)
 * @param {boolean} [props.joinTableToolbar] toolbar + grade no mesmo `mg-shell` (Portal de Compras / itpan)
 * @param {boolean} [props.portalComprasSkin] régua visual portal compras (toolbar 25px, fpop/mdl marcados)
 * @param {string} [props.recordFormId] id do `<form>` do registro (✓ do cabeçalho do celular envia)
 * @param {boolean} [props.recordSaving]
 * @param {boolean} [props.recordPermissaoExplicita] o ✓ do cabeçalho do celular já segue a regra do servidor (`data-permissao-explicita`)
 * @param {() => void} [props.onRecordBack] voltar do registro para a lista (botão voltar do celular)
 * @param {boolean} [props.recordPerguntaAoCancelar] o `onRecordBack` já pergunta antes de descartar
 * @param {{ um: string, varios: string }} [props.contagemNomes] nome do registro no rodapé ("lote"/"lotes"); sem ele, sai da pesquisa da barra
 * @param {import('react').ReactNode} [props.resumoExtra] D-PROD-744: o que entra à direita da contagem, no pé da lista do computador (ex.: totais)
 * @param {boolean} [props.recordMigalha] D-PROD-744: o nome do registro entra no topo, depois do nome da tela, e é o título no celular
 * @param {{ texto: string, semInternet?: boolean }} [props.recordSubtitulo] D-PROD-744: no lugar de "Novo"/"Edição"/"Visualização" no topo do celular
 * @param {boolean} [props.fieldFilterAvailable] botão Filtros → "Filtrar por campo" (grade Base1 com cabeçalhos de referência)
 */
export default function CadastroListaChrome({
  children,
  selectedCount = 0,
  listados = 0,
  filtrados = 0,
  totais = 0,
  onNew,
  onEdit,
  onDelete,
  onDuplicate,
  onVinculos = undefined,
  createLabel = t("common.novo", "Novo"),
  searchValue = "",
  onSearchChange,
  onSearchApply,
  searchCommittedValue = "",
  searchActive = false,
  searchPlaceholder,
  contagemNomes = undefined,
  resumoExtra = null,
  recordMigalha = false,
  recordSubtitulo = undefined,
  searchSuggestions = [],
  onSearchSuggestionPick,
  onConfigureColumns,
  onClearFilters,
  filtersActive = false,
  viewMode = "table",
  onViewModeChange,
  recordModeAvailable = true,
  cardsModeAvailable = false,
  filterRailHint = null,
  filterChips = null,
  extraToolbar = null,
  extraToolbarNoMenu = undefined,
  extraToolbarNoFlutuante = undefined,
  createText = undefined,
  additionalMoreActions = null,
  exportCsvLabel = t("common.exportarCsv", "Exportar (CSV)"),
  onExportCsv,
  onPrint,
  pageSize = 100,
  onPageSizeChange,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  carregarAoRolarNoComputador = false,
  attachDisabledReason = "Anexos disponíveis quando o cadastro tiver auditoria nativa.",
  onAttach,
  recordMode = false,
  recordEditing = true,
  recordToolbar = null,
  recordHeader = null,
  recordBody = null,
  secondaryToolsLocked = false,
  cardsToolbar = null,
  configureColumnsAnchorRef = null,
  showFilterRail = true,
  joinTableToolbar = false,
  portalComprasSkin = false,
  onRecordBack,
  recordPerguntaAoCancelar = false,
  recordFormId,
  recordSaving = false,
  recordPermissaoExplicita = false,
  fieldFilterAvailable = joinTableToolbar,
}) {
  const celular = useCelular();
  // Abaixo do desktop os cards se alinham sozinhos — sem "Layout dos cards".
  const desktop = useMediaQuery(CONSULTAS_DE_TELA.computador);
  // < 768px o cabeçalho do app tem ✕, ações e ✓ da edição: a barra some inteira.
  const shellDoCelular = useMediaQuery(CONSULTAS_DE_TELA.celular);
  const oneSelected = selectedCount === 1;
  const anySelected = selectedCount > 0;
  const [showChips, setShowChips] = useState(true);
  const [cardsPanel, setCardsPanel] = useState(null);
  const [searchExpanded, setSearchExpanded] = useState(() => {
    if (joinTableToolbar) return false;
    return Boolean(searchValue);
  });
  const stripRef = useRef(null);
  // Ações de quem está marcado (D-PROD-503). D-PROD-564: a barra de baixo do modo de seleção saiu ("não precisa, pode
  // tirar pois já tem no botão de mais"): no celular elas ficam no botão flutuante, ao lado de "Novo" (como no
  // registro em leitura), e no menu "Mais opções" (⚡), na seção dos marcados.
  const acoesDaSelecao = /** @type {Array<{ key: string, label: string, icon: React.ReactNode, tone?: string, onSelect: () => void }>} */ ([
    onEdit && oneSelected ? { key: "editar", label: t("common.editar", "Editar"), icon: <Pencil />, onSelect: onEdit } : null,
    onDuplicate && oneSelected ? { key: "duplicar", label: t("common.duplicar", "Duplicar"), icon: <Copy />, onSelect: onDuplicate } : null,
    ...(extraToolbarNoFlutuante ?? []),
    onVinculos && oneSelected ? { key: "vinculos", label: t("common.vinculos", "Vínculos"), icon: <Vinculos />, onSelect: onVinculos } : null,
    onDelete && anySelected ? { key: "excluir", label: t("common.excluir", "Excluir"), icon: <Trash2 />, tone: "red", onSelect: onDelete } : null,
  ].filter(Boolean));
  // Lugar da faixa de filtros rápidos (a grade desenha nela por portal — D-PROD-164).
  const [filtrosRapidosSlot, setFiltrosRapidosSlot] = useState(/** @type {HTMLElement | null} */ (null));
  const [navNoFormulario, setNavNoFormulario] = useState(0);
  const registrarNavNoFormulario = useCallback(() => {
    setNavNoFormulario((n) => n + 1);
    return () => setNavNoFormulario((n) => n - 1);
  }, []);
  // ‹ › entram deslizando só quando o registro abre; ir de um registro a outro não repete (D-PROD-165).
  const navJaEntrou = useRef(false);
  useEffect(() => {
    if (!recordMode) navJaEntrou.current = false;
  }, [recordMode]);
  const searchRowRef = useRef(/** @type {HTMLDivElement | null} */ (null));

  // Celular: sem "Carregar mais" — carrega 200 por vez ao chegar perto do fim. O tamanho de 200 vem do hook de
  // paginação (`pageSize` já é o efetivo); o chrome não grava a preferência no celular.
  const carregarAoRolar = (event) => {
    if (!(celular || (carregarAoRolarNoComputador && !recordMode)) || !hasMore || loadingMore || !onLoadMore) return;
    const el = /** @type {HTMLElement} */ (event.target);
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) onLoadMore();
  };

  useEffect(() => {
    if (!searchExpanded || !joinTableToolbar) return undefined;
    const fora = (event) => {
      const alvo = /** @type {Element | null} */ (event.target);
      if (searchRowRef.current?.contains(alvo)) return;
      if (alvo?.closest?.(".mg-search-suggest")) return;
      setSearchExpanded(false);
    };
    document.addEventListener("pointerdown", fora, true);
    return () => document.removeEventListener("pointerdown", fora, true);
  }, [searchExpanded, joinTableToolbar]);
  const railEnabled = showFilterRail && !recordMode;
  const skinAtivo = portalComprasSkin && joinTableToolbar;

  const pageSizeOptions = useMemo(
    () => CADASTRO_B1_PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) })),
    [],
  );

  const cardsToolsInMenu = Boolean(cardsToolbar);
  const attachTitle =
    attachDisabledReason ?? (oneSelected ? t("common.anexos", "Anexos") : t("common.selecioneUmRegistro", "Selecione um registro"));
  const showAttachControl = Boolean(onAttach);

  const extraMenuItems = useMemo(
    () =>
      (additionalMoreActions ?? [])
        .filter((item) => !item.hidden)
        .map((item) => ({
          key: item.key,
          label: item.label,
          icon: item.icon,
          // D-PROD-491: o símbolo do sistema para o menu "⋯" do celular (sem ele, sai do ícone da página).
          ...(item.simbolo ? { simbolo: item.simbolo } : {}),
          disabled: item.disabled,
          whileEditing: Boolean(item.whileEditing),
        })),
    [additionalMoreActions],
  );

  const menuItems = useMemo(
    () => [
      {
        key: "attach-info",
        label: t("common.anexos", "Anexos"),
        icon: <Paperclip className="h-4 w-4" />,
        disabled: true,
        title: attachTitle,
        hidden: showAttachControl || !attachDisabledReason,
      },
      ...extraMenuItems,
      {
        key: "clear-filters",
        label: t("common.limparFiltros", "Limpar filtros"),
        icon: <FilterX className="h-4 w-4" />,
        hidden: !celular || !onClearFilters || !filtersActive || recordMode,
      },
      {
        key: "clear-search",
        label: t("common.limparPesquisa", "Limpar pesquisa"),
        icon: <SearchX className="h-4 w-4" />,
        hidden: !celular || !onSearchChange || !(searchCommittedValue || searchActive) || recordMode,
      },
      {
        key: "export",
        label: exportCsvLabel,
        icon: <Download className="h-4 w-4" />,
        disabled: !onExportCsv,
        // D-PROD-567: o app do aparelho não baixa arquivo nem imprime; só no site.
        hidden: !podeImprimirEExportar(),
      },
      { key: "print", label: t("common.imprimir", "Imprimir"), icon: <Printer className="h-4 w-4" />, disabled: !onPrint, hidden: !podeImprimirEExportar() },
      {
        key: "cfg",
        label: t("common.configurarColunas", "Configurar colunas"),
        icon: <Columns3 className="h-4 w-4" />,
        disabled: !onConfigureColumns || viewMode !== "table",
      },
      {
        key: "cards-layout",
        label: t("common.layoutDosCartoes", "Layout dos cartões"),
        icon: <LayoutGrid className="h-4 w-4" />,
        disabled: !cardsToolsInMenu || viewMode !== "cards",
        hidden: !desktop,
      },
      {
        key: "card-fields",
        label: t("common.camposDosCartoes", "Campos dos cartões"),
        icon: <ListChecks className="h-4 w-4" />,
        disabled: !cardsToolsInMenu || viewMode !== "cards",
      },
    ].filter((item) => !("hidden" in item) || !item.hidden),
    [
      extraMenuItems,
      exportCsvLabel,
      celular,
      desktop,
      onClearFilters,
      filtersActive,
      recordMode,
      showAttachControl,
      attachDisabledReason,
      attachTitle,
      onExportCsv,
      onPrint,
      onConfigureColumns,
      cardsToolsInMenu,
      viewMode,
      onSearchChange,
      searchCommittedValue,
      searchActive,
    ],
  );

  // Na edição o menu só mostra o que a tela marcou como `whileEditing`.
  // Na edição o menu sai; o que a tela marcou `whileEditing` (ex.: Anexos)
  // vira botão de ícone ao lado do ✓ Salvar (D-PROD-96).
  const itensMenu = menuItems;
  const menuDisponivel = !secondaryToolsLocked;
  const acoesDaEdicao = useMemo(
    () => (secondaryToolsLocked ? (additionalMoreActions ?? []).filter((item) => !item.hidden && item.whileEditing) : []),
    [secondaryToolsLocked, additionalMoreActions],
  );

  const onMenu = (k) => {
    const extra = additionalMoreActions?.find((item) => item.key === k);
    if (extra?.onSelect) {
      extra.onSelect();
      return;
    }
    if (k === "clear-filters") onClearFilters?.();
    if (k === "clear-search") {
      onSearchChange?.("");
      onSearchApply?.("");
    }
    if (k === "export" && podeImprimirEExportar()) onExportCsv?.();
    if (k === "print" && podeImprimirEExportar()) (onPrint ?? (() => window.print()))();
    if (k === "cfg") onConfigureColumns?.();
    if (k === "cards-layout") {
      setCardsPanel("layout");
    }
    if (k === "card-fields") {
      setCardsPanel("fields");
    }
  };

  const cardsToolbarHosted =
    cardsToolbar && viewMode === "cards" && React.isValidElement(cardsToolbar)
      ? React.cloneElement(cardsToolbar, {
          layoutOpen: cardsPanel === "layout",
          onLayoutOpenChange: (o) => setCardsPanel((p) => trocaJanela(p, "layout", o)),
          fieldsOpen: cardsPanel === "fields",
          onFieldsOpenChange: (o) => setCardsPanel((p) => trocaJanela(p, "fields", o)),
        })
      : null;

  const scrollStrip = (dx) => stripRef.current?.scrollBy({ left: dx, behavior: "smooth" });

  const recordViewing = recordMode && !recordEditing;
  const showListPrimaryToolbar = !recordMode || recordViewing;

  /** Props do `CadastroRecordHeader` — o celular usa título e navegação fora do cabeçalho. */
  const recordInfo = recordMode && React.isValidElement(recordHeader) ? /** @type {any} */ (recordHeader.props) : null;
  const contextoNav = useMemo(
    () => ({
      info: recordInfo
        ? { index: recordInfo.index ?? 0, total: recordInfo.total ?? 0, onGo: recordInfo.onGo, navDisabled: recordInfo.navDisabled }
        : null,
      registrar: registrarNavNoFormulario,
      navJaEntrou,
    }),
    [recordInfo?.index, recordInfo?.total, recordInfo?.onGo, recordInfo?.navDisabled, Boolean(recordInfo), registrarNavNoFormulario],
  );
  usePublishMobileShell(
    recordMode
      ? {
          editing: Boolean(recordEditing),
          title: recordInfo?.title ?? "",
          ...(recordMigalha && recordInfo?.title ? { migalha: recordInfo.title } : {}),
          semInternet: Boolean(recordSubtitulo?.semInternet),
          perguntaAoCancelar: recordPerguntaAoCancelar,
          subtitle: recordSubtitulo?.texto ?? [recordInfo?.code, recordEditing ? (recordInfo?.onGo ? t("inventory.edicao", "Edição") : t("common.novo", "Novo")) : t("common.visualizacao", "Visualização")]
            .filter(Boolean)
            .join(" • "),
          onBack: onRecordBack ?? (() => onViewModeChange?.("list")),
          formId: recordEditing ? recordFormId : undefined,
          saving: Boolean(recordSaving),
          permissaoExplicita: Boolean(recordPermissaoExplicita),
          acoes: recordEditing ? acoesDaEdicao : [],
        }
      : null,
  );

  // D-PROD-564: o "Mais opções" do computador é o mesmo menu suspenso padrão do ⚡ do celular (`MenuSuspenso`).
  const menuDoComputador = {
    itens: itensDoMenuDoComputador(itensMenu),
    aoEscolher: (/** @type {string} */ id) =>
      escolherNoMenuDaLista(id, {
        aoItem: (key) => {
          if (itensMenu.some((i) => i.key === key && !i.disabled)) onMenu(key);
        },
      }),
    iconeDe: (/** @type {string} */ id) => itensMenu.find((i) => `item:${i.key}` === id)?.icon ?? null,
  };
  const maisOpcoesPopover = menuDisponivel ? (
    <div className="relative mg-toolbar__more">
      {onConfigureColumns ? (
        <span
          ref={configureColumnsAnchorRef}
          data-testid="b1-col-config-trigger"
          className="pointer-events-none absolute bottom-0 right-0 h-px w-px overflow-hidden"
          aria-hidden="true"
        />
      ) : null}
      <MenuSuspenso
        menu={menuDoComputador}
        rotulo={t("common.maisOpcoes", "Mais opções")}
        className="tb-btn tb-btn-icon"
        classeDoMenu={cn("mg-mais-opcoes", skinAtivo && "b1-portal-compras")}
        botaoProps={{ "data-ds-interaction": "button" }}
        icone={<IconeRaio className="h-4 w-4" />}
      />
    </div>
  ) : null;

  const joinedShell = joinTableToolbar;
  // Celular: a lista (tabela e cards) e o registro em leitura têm a mesma barra — a busca e o botão flutuante com
  // Novo, Editar, Duplicar e Excluir (D-PROD-447). Só a edição do registro fica com a barra própria (Salvar/Cancelar).
  const mobileV2 = Boolean(celular && joinedShell && (!recordMode || recordViewing));

  // D-PROD-491 — no celular, o modelo do iPhone: a busca larga, sempre à vista, e um menu "⋯" só no cabeçalho com
  // "Ver como" (Tabela, Cartões, Registro, ✓ na atual), as ações da tela e as da lista. No iPhone o menu é o do
  // sistema. O botão próprio da tela vai junto, quando ela o descreve como item (`extraToolbarNoMenu`); sem a
  // descrição ele continua na linha da busca, para nada sumir.
  const extraDescrito = extraToolbarNoMenu !== undefined || extraToolbarNoFlutuante !== undefined;
  const extraNaLinhaDaBusca = mobileV2 && Boolean(extraToolbar) && !extraDescrito;
  const acoesDaTelaNoMenu = mobileV2 && menuDisponivel ? (extraToolbarNoMenu ?? []) : [];
  /** @type {Record<string, import('react').ReactNode>} */
  const iconesDoMenu = {};
  for (const a of acoesDaTelaNoMenu) if (a.icon) iconesDoMenu[`tela:${a.key}`] = a.icon;
  for (const i of itensMenu) if (i.icon) iconesDoMenu[`item:${i.key}`] = i.icon;
  for (const a of acoesDaSelecao) if (a.icon) iconesDoMenu[`sel:${a.key}`] = a.icon;
  // D-PROD-530 — no celular a lupa fica no alto da pilha flutuante, em cima da troca de visualização. O toque abre a
  // barra de pesquisa em cima do teclado (`BarraDePesquisaNoTeclado`): a lista filtra enquanto a pessoa digita. A lupa
  // fica marcada com uma pesquisa aplicada; o "Limpar pesquisa" do ⚡ e o ⓧ da barra a tiram.
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [buscaAoAbrir, setBuscaAoAbrir] = useState("");
  const buscaNoCelular = mobileV2 && Boolean(onSearchChange);
  const buscaAplicada = Boolean(searchCommittedValue) || searchActive;
  // D-PROD-491 / D-PROD-521 / D-PROD-523 — o ⚡ da lista: as ações da tela e as da lista. A escolha da visualização
  // (Tabela, Lista, Registro) saiu dele e tem o botão próprio, em cima do botão de Novo (`juntoDoNovo`).
  const formasDeVer = onViewModeChange ? { table: true, cards: cardsModeAvailable, record: recordModeAvailable } : null;
  const menuDaListaNoCelular =
    mobileV2 && menuDisponivel
      ? {
          itens: itensDoMenuDaLista({
            formaDeVer: viewMode,
            formas: null,
            acoesDaTela: acoesDaTelaNoMenu,
            itens: itensMenu,
            selecao: recordMode
              ? []
              : acoesDaSelecao.map((a) => ({
                  key: a.key,
                  label: a.key === "excluir" && selectedCount > 1 ? t("common.excluir2", "Excluir ({{selectedCount}})", { selectedCount }) : a.label,
                  destrutivo: a.tone === "red",
                  simbolo: SIMBOLO_DA_SELECAO[/** @type {keyof typeof SIMBOLO_DA_SELECAO} */ (a.key)],
                })),
            tituloDaSelecao: textoDaSelecao(selectedCount ?? 0),
          }),
          aoEscolher: (/** @type {string} */ id) =>
            escolherNoMenuDaLista(id, {
              aoVer: (forma) => {
                if (forma !== viewMode) onViewModeChange?.(/** @type {'record'|'table'|'cards'} */ (forma));
              },
              aoAcaoDaTela: (key) => acoesDaTelaNoMenu.find((a) => a.key === key && !a.disabled)?.onSelect(),
              aoItem: (key) => {
                if (itensMenu.some((i) => i.key === key && !i.disabled)) onMenu(key);
              },
              aoSelecao: (key) => acoesDaSelecao.find((a) => a.key === key)?.onSelect(),
            }),
          iconeDe: (/** @type {string} */ id) => iconesDoMenu[id] ?? null,
        }
      : null;
  // D-PROD-524 — a troca da visualização: um botão (o ícone é o da forma atual) que, a cada toque, vai direto para a
  // forma seguinte, sem abrir lista: Lista (cartões) → Tabela → Registro → Lista… No celular a lista sempre abre em
  // cartões (`formaInicialDaLista`). Só entram as formas que a tela tem.
  const formaAtual = recordMode ? "record" : viewMode;
  const cicloDeVer = mobileV2 && formasDeVer
    ? /** @type {Array<'cards'|'table'|'record'>} */ (["cards", "table", "record"]).filter((f) => formasDeVer[f])
    : [];
  const NOME_DA_FORMA = { cards: t("navigation.lista", "Lista"), table: t("common.tabela", "Tabela"), record: t("common.registro", "Registro") };
  const IconeDaForma = formaAtual === "record" ? FileText : formaAtual === "cards" ? List : Table2;
  const proximaForma = cicloDeVer.length > 1
    ? cicloDeVer[(cicloDeVer.indexOf(/** @type {any} */ (formaAtual)) + 1) % cicloDeVer.length]
    : null;
  const trocarVisualizacao = () => {
    if (proximaForma && proximaForma !== formaAtual) onViewModeChange?.(proximaForma);
  };

  const listBodyClass = recordMode
    ? "mg-form-scroll min-h-0 flex-1 overflow-auto p-3"
    : viewMode === "cards"
      ? "mg-shell__scroll min-h-0 flex-1 p-2.5"
      : "mg-shell__body min-h-0 flex-1";

  const barraTabelaAtiva = Boolean(!celular && !(recordMode && recordEditing) && !secondaryToolsLocked && joinedShell);
  const contextoNavParaFilhos = useMemo(
    () => (barraTabelaAtiva ? { ...contextoNav, info: null } : contextoNav),
    [barraTabelaAtiva, contextoNav],
  );

  // Registro sem abas (D-PROD-165), no tablet e no desktop: o mesmo desenho do registro com abas do design —
  // sem a faixa de cabeçalho, ‹ › numa linha acima e o formulário num cartão do tamanho do conteúdo
  // (`data-b1-painel`). No celular fica como estava (título e ‹ › na casca). É atributo, não classe: as abas
  // põem `b1-form--abas-fora` na mesma caixa direto no DOM, e trocar o `className` apagaria essa classe.
  const painelUnico = recordMode && navNoFormulario === 0 && !celular;

  // Formulário que mostra ‹ › na linha das abas (D-PROD-164) dispensa a faixa de cabeçalho do registro.
  const recordHeaderNode =
    navNoFormulario > 0 || painelUnico
      ? null
      : recordMode && recordHeader && React.isValidElement(recordHeader)
        ? React.cloneElement(recordHeader, { joinShell: joinedShell })
        : recordHeader;

  // Com a gravação a caminho, outro Enter no formulário não manda o registro de novo (os botões já ficam desligados).
  const segurarEnvio = (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const shellBody = recordMode ? (
    <>
      {recordHeaderNode}
      <div className={listBodyClass} data-b1-painel={painelUnico ? "" : undefined} onSubmitCapture={recordSaving ? segurarEnvio : undefined}>
        {!barraTabelaAtiva && painelUnico && temNavegacao(contextoNav.info) ? (
          <div className="b1-reg-navlinha">
            <NavegacaoDoRegistro info={contextoNav.info} />
          </div>
        ) : null}
        {recordBody}
      </div>
    </>
  ) : (
    <div className={listBodyClass}>{children}</div>
  );

  // Blur sem destino (o navegador tira o foco sozinho) não fecha a pesquisa;
  // ela fecha ao tocar fora, ao focar outro controle fora dela ou com Esc.
  const searchRow = onSearchChange ? (
    <div
      ref={searchRowRef}
      className="mg-toolbar__row mg-toolbar__row--search"
      onBlur={(event) => {
        const destino = event.relatedTarget;
        if (destino && !event.currentTarget.contains(destino) && !destino.closest?.(".mg-search-suggest")) {
          setSearchExpanded(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setSearchExpanded(false);
      }}
    >
      {searchExpanded ? (
        <CadastroSearchPill
          value={searchValue}
          onChange={onSearchChange}
          onApply={onSearchApply}
          committedValue={searchCommittedValue}
          active={searchActive}
          placeholder={searchPlaceholder}
          autoFocus
          suggestions={searchSuggestions}
          onPickSuggestion={onSearchSuggestionPick}
          // D-PROD-564: o ✓ (ou o Enter) aplica e recolhe a pesquisa de volta à lupa, marcada se ficou pesquisa.
          onDone={() => setSearchExpanded(false)}
        />
      ) : (
        <IconBtn
          aria-label={t("common.abrirPesquisa", "Abrir pesquisa")}
          title={t("common.pesquisar2", "Pesquisar")}
          className={searchActive || searchCommittedValue ? "is-filter-on" : undefined}
          onClick={() => setSearchExpanded(true)}
        >
          <Search className="h-4 w-4" aria-hidden />
        </IconBtn>
      )}
    </div>
  ) : null;

  // D-PROD-530 — a lupa da pilha: na lista sempre que a tela pesquisa; no registro em leitura, só onde antes havia a
  // linha das ferramentas (com o ⚡). A linha das ferramentas da lista fica só com os filtros rápidos.
  const lupaNaPilha = buscaNoCelular && (!recordMode || Boolean(menuDaListaNoCelular));
  const abrirBusca = () => {
    setBuscaAoAbrir(searchCommittedValue || searchValue);
    setBuscaAberta(true);
  };
  // D-PROD-523 / D-PROD-524 / D-PROD-530 — em cima do botão de Novo, empilhados: a lupa, a troca da visualização e
  // o ⚡.
  const juntoDoNovo =
    lupaNaPilha || proximaForma || menuDaListaNoCelular ? (
      <>
        {lupaNaPilha ? (
          <button
            type="button"
            className={cn("mk-dial__extra", buscaAplicada && "is-filter-on")}
            aria-label={t("common.pesquisar2", "Pesquisar")}
            title={t("common.pesquisar2", "Pesquisar")}
            aria-expanded={buscaAberta}
            data-testid="busca-da-tela"
            onClick={abrirBusca}
          >
            <Search aria-hidden="true" />
          </button>
        ) : null}
        {proximaForma ? (
          <button
            type="button"
            className="mk-dial__extra"
            aria-label={t("common.visualizacaoTocarTrocaPara", "Visualização: {{NOME_DA_FORMA}}. Tocar troca para {{NOME_DA_FORMA2}}", { NOME_DA_FORMA: NOME_DA_FORMA[/** @type {'cards'|'table'|'record'} */ (formaAtual)] ?? t("common.tabela", "Tabela"), NOME_DA_FORMA2: NOME_DA_FORMA[proximaForma] })}
            title={t("common.verComo", "Ver como {{NOME_DA_FORMA}}", { NOME_DA_FORMA: NOME_DA_FORMA[proximaForma] })}
            data-forma={formaAtual}
            data-testid="troca-de-visualizacao"
            onClick={trocarVisualizacao}
          >
            <IconeDaForma aria-hidden="true" />
          </button>
        ) : null}
        {menuDaListaNoCelular ? <MenuDaTela menu={menuDaListaNoCelular} className="mk-dial__extra" /> : null}
      </>
    ) : null;

  const barraNoCabecalho = Boolean(shellDoCelular && recordMode && recordEditing && secondaryToolsLocked);

  const controlesDaTabela = (
    <div className="mg-toolbar__btns flex items-center gap-1.5">
      {searchRow}
      {showAttachControl && !(recordMode && recordEditing) ? (
        <IconBtn
          aria-label={t("common.anexos", "Anexos")}
          title={attachTitle}
          disabled={!oneSelected || !onAttach}
          onClick={() => onAttach?.()}
          data-testid="b1-attach"
        >
          <Paperclip className="h-4 w-4" aria-hidden />
        </IconBtn>
      ) : null}
      {onViewModeChange && !mobileV2 ? (
        <div className="mg-toolbar__row mg-toolbar__row--views">
          <ViewSwitch
            value={viewMode}
            recordDisabled={!recordModeAvailable}
            cardsDisabled={!cardsModeAvailable}
            onChange={onViewModeChange}
          />
        </div>
      ) : null}
      {maisOpcoesPopover}
    </div>
  );

  const acoesPrincipaisDaLista = mobileV2 ? null : (
    <FluidSlot open={showListPrimaryToolbar} className="mg-fluid-slot--primary">
      <div className="mg-fluid-slot__cluster">
        {onNew ? (
          <PillBtn
            type="button"
            onClick={onNew}
            tabIndex={showListPrimaryToolbar ? undefined : -1}
            aria-label={createLabel}
            title={createLabel}
            className={createText ? "mg-act-novo mg-act-novo--texto" : "mg-act-ic mg-act-novo"}
          >
            <Plus className="h-4 w-4" aria-hidden />
            {createText ? <span>{createText}</span> : null}
          </PillBtn>
        ) : null}
        {extraToolbar}
        {onEdit || onDuplicate || onVinculos || onDelete ? (
          <FluidSlot open={anySelected} className="mg-fluid-slot--cluster">
            <div className="mg-fluid-slot__cluster">
              {onEdit ? (
                <PillBtn
                  type="button"
                  tone="gray"
                  onClick={onEdit}
                  disabled={!oneSelected}
                  tabIndex={showListPrimaryToolbar && oneSelected ? undefined : -1}
                  aria-label={t("common.editar", "Editar")}
                  title={t("common.editar", "Editar")}
                  className={cn("mg-act-ic mg-toolbar__action--wide", !oneSelected && "mg-fluid-slot__ghost")}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                </PillBtn>
              ) : null}
              {onDuplicate ? (
                <PillBtn
                  type="button"
                  tone="gray"
                  onClick={onDuplicate}
                  disabled={!oneSelected}
                  tabIndex={showListPrimaryToolbar && oneSelected ? undefined : -1}
                  aria-label={t("common.duplicar", "Duplicar")}
                  title={t("common.duplicar", "Duplicar")}
                  className={cn("mg-act-ic mg-toolbar__action--wide", !oneSelected && "mg-fluid-slot__ghost")}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                </PillBtn>
              ) : null}
              {onVinculos ? (
                <PillBtn
                  type="button"
                  tone="gray"
                  onClick={onVinculos}
                  disabled={!oneSelected}
                  tabIndex={showListPrimaryToolbar && oneSelected ? undefined : -1}
                  data-testid="b1-vinculos"
                  className={cn("mg-toolbar__action--wide", !oneSelected && "mg-fluid-slot__ghost")}
                >
                  <Vinculos className="h-3.5 w-3.5" aria-hidden />
                  <span>{t("common.vinculos", "Vínculos")}</span>
                </PillBtn>
              ) : null}
              {onDelete ? (
                <PillBtn
                  type="button"
                  tone="red"
                  onClick={onDelete}
                  tabIndex={showListPrimaryToolbar && anySelected ? undefined : -1}
                  aria-label={selectedCount > 1 ? t("common.excluir2", "Excluir ({{selectedCount}})", { selectedCount }) : t("common.excluir", "Excluir")}
                  title={selectedCount > 1 ? t("common.excluir2", "Excluir ({{selectedCount}})", { selectedCount }) : t("common.excluir", "Excluir")}
                  className="mg-act-ic mg-toolbar__action--wide"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </PillBtn>
              ) : null}
            </div>
          </FluidSlot>
        ) : null}
      </div>
    </FluidSlot>
  );

  const barraDaTabela = barraTabelaAtiva ? (
    <div className="b1-tabela-barra no-print" data-testid="b1-tabela-barra">
      <div className="b1-tabela-barra__esq">{acoesPrincipaisDaLista}</div>
      <div className="b1-tabela-barra__dir">{controlesDaTabela}</div>
    </div>
  ) : null;

  const toolbarRow = barraTabelaAtiva ? null : (
    <div
      data-testid="b1-toolbar"
      className={cn(
        joinedShell
          ? "mg-toolbar mg-toolbar--join mg-toolbar--responsive no-print"
          : "mg-toolbar mg-card flex-wrap no-print",
        mobileV2 && "mg-toolbar--v2",
        searchExpanded && "is-search-expanded",
      )}
    >
      <div className="mg-toolbar__row mg-toolbar__row--actions">
        {/* Celular v2: Novo, Editar, Duplicar e Excluir ficam no botão flutuante; o resto, na linha da busca. */}
        {acoesPrincipaisDaLista}
        {showAttachControl && recordMode && recordEditing ? (
          <IconBtn
            aria-label={t("common.anexos", "Anexos")}
            title={attachTitle}
            disabled={!oneSelected || !onAttach}
            onClick={() => onAttach?.()}
            className="mg-act-extra"
            data-testid="b1-attach"
          >
            <Paperclip className="h-4 w-4" aria-hidden />
          </IconBtn>
        ) : null}
        <FluidSlot open={Boolean(recordMode && recordEditing && recordToolbar)}>
          <div className="mg-fluid-slot__cluster">{recordToolbar}</div>
        </FluidSlot>
        {recordMode && recordEditing
          ? acoesDaEdicao.map((acao) => (
              <IconBtn
                key={acao.key}
                aria-label={acao.label}
                title={acao.label}
                disabled={acao.disabled}
                className="mg-act-extra"
                onClick={() => acao.onSelect()}
              >
                {acao.icon}
              </IconBtn>
            ))
          : null}
        {celular && !mobileV2 ? maisOpcoesPopover : null}
      </div>
      {!secondaryToolsLocked && joinedShell ? (
        <div className="mg-toolbar__btns ml-auto flex items-center justify-end">
          {celular && !mobileV2 ? searchRow : null}
          {/* No celular o funil é a entrada das pílulas (folha "Filtros"); no computador e no tablet fica o "+ Filtro" da faixa */}
          {celular && fieldFilterAvailable && !recordMode ? (
            <IconBtn
              aria-label={t("common.filtros", "Filtros")}
              title={t("common.filtros", "Filtros")}
              className={cn("mg-filtros-btn", filtersActive && "is-filter-on")}
              onClick={(event) => pedirFiltroPorCampo(event.currentTarget.getBoundingClientRect())}
              data-testid="b1-field-filter"
            >
              <Filter className="h-4 w-4" aria-hidden />
            </IconBtn>
          ) : null}
          {onClearFilters && !celular ? (
            <FluidSlot open={filtersActive}>
              <IconBtn
                aria-label={t("common.limparFiltros", "Limpar filtros")}
                title={t("common.limparFiltros", "Limpar filtros")}
                className="is-filter-active"
                onClick={onClearFilters}
                tabIndex={filtersActive ? undefined : -1}
                data-testid="b1-clear-filters"
              >
                <FilterX className="h-4 w-4" aria-hidden />
              </IconBtn>
            </FluidSlot>
          ) : null}
          {!barraTabelaAtiva && !celular ? searchRow : null}
          {!barraTabelaAtiva && showAttachControl && !(recordMode && recordEditing) ? (
            <IconBtn
              aria-label={t("common.anexos", "Anexos")}
              title={attachTitle}
              disabled={!oneSelected || !onAttach}
              onClick={() => onAttach?.()}
              data-testid="b1-attach"
            >
              <Paperclip className="h-4 w-4" aria-hidden />
            </IconBtn>
          ) : null}
          {!barraTabelaAtiva && onViewModeChange && !mobileV2 ? (
            <div className="mg-toolbar__row mg-toolbar__row--views">
              <ViewSwitch
                value={viewMode}
                recordDisabled={!recordModeAvailable}
                cardsDisabled={!cardsModeAvailable}
                onChange={onViewModeChange}
              />
            </div>
          ) : null}
          {!barraTabelaAtiva && !celular ? maisOpcoesPopover : null}
        </div>
      ) : secondaryToolsLocked && !(showAttachControl && !(recordMode && recordEditing)) ? null : (
        // Na edição este grupo ficaria vazio; vazio, o "ml-auto" dele dividiria o espaço com Anexos/Salvar
        // e os puxaria para o meio da barra (no design o grupo não existe na edição — D-PROD-164).
        <div className="mg-toolbar__btns ml-auto flex items-center flex-wrap">
          {!secondaryToolsLocked && onClearFilters ? (
            <FluidSlot open={filtersActive}>
              <IconBtn
                aria-label={t("common.limparFiltros", "Limpar filtros")}
                title={t("common.limparFiltros", "Limpar filtros")}
                className="is-filter-active"
                onClick={onClearFilters}
                tabIndex={filtersActive ? undefined : -1}
                data-testid="b1-clear-filters"
              >
                <FilterX className="h-4 w-4" aria-hidden />
              </IconBtn>
            </FluidSlot>
          ) : null}
          {showAttachControl && !(recordMode && recordEditing) ? (
            <IconBtn
              aria-label={t("common.anexos", "Anexos")}
              title={attachTitle}
              disabled={!oneSelected || !onAttach}
              onClick={() => onAttach?.()}
              data-testid="b1-attach"
            >
              <Paperclip className="h-4 w-4" aria-hidden />
            </IconBtn>
          ) : null}
          {!secondaryToolsLocked && onSearchChange ? (
            <CadastroSearchPill
              value={searchValue}
              onChange={onSearchChange}
              onApply={onSearchApply}
              committedValue={searchCommittedValue}
              active={searchActive}
              placeholder={searchPlaceholder}
              suggestions={searchSuggestions}
              onPickSuggestion={onSearchSuggestionPick}
            />
          ) : null}
          {!secondaryToolsLocked && onViewModeChange ? (
            <ViewSwitch
              value={viewMode}
              recordDisabled={!recordModeAvailable}
              cardsDisabled={!cardsModeAvailable}
              onChange={onViewModeChange}
            />
          ) : null}
          {secondaryToolsLocked ? null : maisOpcoesPopover}
        </div>
      )}
    </div>
  );

  const pillsRail = railEnabled ? (
    <div
      className={`mg-rail no-print mg-pills-rail ${joinedShell ? "mg-rail--join" : "mg-card"} ${showChips ? "is-expanded" : "is-collapsed"}`}
    >
      <IconBtn
        size="sm"
        aria-expanded={showChips}
        aria-label={showChips ? t("common.recolherFaixaDeFiltros", "Recolher faixa de filtros") : t("common.mostrarFaixaDeFiltros", "Mostrar faixa de filtros")}
        title={showChips ? t("common.recolherFaixaDeFiltros", "Recolher faixa de filtros") : t("common.mostrarFaixaDeFiltros", "Mostrar faixa de filtros")}
        active={showChips}
        onClick={() => setShowChips((v) => !v)}
      >
        {showChips ? <ListX className="h-4 w-4" /> : <ListPlus className="h-4 w-4" />}
      </IconBtn>
      <div className="mg-pills-rail__content" aria-hidden={!showChips}>
        <IconBtn size="sm" aria-label={t("common.rolarFiltrosParaAEsquerda", "Rolar filtros para a esquerda")} onClick={() => scrollStrip(-240)}>
          <ChevronLeft className="h-4 w-4" />
        </IconBtn>
        <div
          ref={stripRef}
          className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none]"
        >
          {filterChips}
          {!filterChips ? (
            <span className="mg-pills-rail__hint">
              {filterRailHint ??
                (cardsModeAvailable
                  ? t("common.filtrosNoMenuDaGradeModoCards", "Filtros no menu ⋮ da grade; modo cards no alternador à direita.")
                  : t("common.filtrosPorColunaNaGradeMenuNo", "Filtros por coluna na grade (menu ⋮ no cabeçalho)."))}
            </span>
          ) : null}
        </div>
        <IconBtn size="sm" aria-label={t("common.rolarFiltrosParaADireita", "Rolar filtros para a direita")} onClick={() => scrollStrip(240)}>
          <ChevronRight className="h-4 w-4" />
        </IconBtn>
        {onClearFilters ? (
          <IconBtn
            size="sm"
            aria-label={t("common.limparTodosOsFiltros", "Limpar todos os filtros")}
            title={t("common.limparTodosOsFiltros", "Limpar todos os filtros")}
            disabled={!filtersActive}
            className={filtersActive ? "is-filter-active" : undefined}
            onClick={onClearFilters}
          >
            <FilterX className="h-4 w-4" />
          </IconBtn>
        ) : null}
        <span className="mx-1 h-5 w-px bg-[var(--mg-divider)]" aria-hidden />
      </div>
    </div>
  ) : null;

  const showRecordPager = celular && recordViewing && recordInfo && recordInfo.onGo && recordInfo.total > 0;
  const pagerIndex = recordInfo?.index ?? 0;
  const pagerTotal = recordInfo?.total ?? 0;
  const recordPager = showRecordPager ? (
    <nav className="mg-rec-pager no-print" aria-label={t("common.navegacaoEntreRegistros", "Navegação entre registros")}>
      <button type="button" className="mg-rec-pager__btn" aria-label={t("common.primeiroRegistro", "Primeiro registro")} title={t("common.primeiroRegistro", "Primeiro registro")} disabled={pagerIndex <= 0} onClick={() => recordInfo.onGo(0)}>
        <ChevronsLeft size={18} aria-hidden />
      </button>
      <button type="button" className="mg-rec-pager__btn" aria-label={t("common.registroAnterior", "Registro anterior")} title={t("common.registroAnterior", "Registro anterior")} disabled={pagerIndex <= 0} onClick={() => recordInfo.onGo(pagerIndex - 1)}>
        <ChevronLeft size={20} aria-hidden />
      </button>
      <span className="mg-rec-pager__pos">
        {pagerIndex + 1}/{pagerTotal}
      </span>
      <button type="button" className="mg-rec-pager__btn" aria-label={t("common.proximoRegistro", "Próximo registro")} title={t("common.proximoRegistro", "Próximo registro")} disabled={pagerIndex >= pagerTotal - 1} onClick={() => recordInfo.onGo(pagerIndex + 1)}>
        <ChevronRight size={20} aria-hidden />
      </button>
      <button type="button" className="mg-rec-pager__btn" aria-label={t("common.ultimoRegistro", "Último registro")} title={t("common.ultimoRegistro", "Último registro")} disabled={pagerIndex >= pagerTotal - 1} onClick={() => recordInfo.onGo(pagerTotal - 1)}>
        <ChevronsRight size={18} aria-hidden />
      </button>
    </nav>
  ) : null;

  // Rodapé em palavras (D-PROD-164): "12 lotes" / "5 de 12 lotes" · "1 selecionado".
  // Some na edição, no celular e no registro fora do desktop. Os números ficam em data-* (testes e leitores).
  const nomesContagem = nomesDaContagem(searchPlaceholder, contagemNomes);
  const mostrados = filtrados ?? listados ?? 0;
  const textoTotal = textoDoTotal({ mostrados, totais: totais ?? mostrados, nomes: nomesContagem });
  const textoSelecao = textoDaSelecao(selectedCount ?? 0);
  const listSummary =
    (recordMode && (recordEditing || !temNavegacao(contextoNav.info))) || celular ? null : (
    <div
      className="mg-summary no-print"
      data-listados={listados}
      data-filtrados={filtrados}
      data-totais={totais}
      data-selecionados={selectedCount}
    >
      {!recordMode ? (
        <div className="mg-summary__counts">
          <span className="mg-summary__item b1-sum__total">{textoTotal}</span>
          {textoSelecao ? <span className="mg-summary__item b1-sum__sel">{textoSelecao}</span> : null}
        </div>
      ) : (
        <div className="mg-summary__counts" />
      )}
      {resumoExtra && !recordMode ? <div className="b1-sum__extra">{resumoExtra}</div> : null}
      {loadingMore && celular ? <span className="mg-summary__loading">{t("common.carregando", "Carregando…")}</span> : null}
      {recordMode && temNavegacao(contextoNav.info) ? (
        <span className="mg-summary__footer-actions">
          <NavegacaoDoRegistro info={contextoNav.info} />
        </span>
      ) : !recordMode && !celular && (onPageSizeChange || onLoadMore) ? (
        <span className="mg-summary__footer-actions">
          {onPageSizeChange ? (
            <MgSelect
              ariaLabel={t("common.quantidadeDeRegistrosPorCarregamento", "Quantidade de registros por carregamento")}
              className="mg-pill-select"
              wrapClassName="mg-pill-select-wrap"
              contentClassName="mg-pill-select-panel min-w-[var(--radix-popover-trigger-width)]"
              popoverSide="top"
              value={String(pageSize)}
              options={pageSizeOptions}
              onChange={(v) => onPageSizeChange(Number(v))}
            />
          ) : null}
          {onLoadMore ? (
            <IconBtn
              aria-label={t("common.carregarMaisRegistros", "Carregar mais registros")}
              title={t("common.carregarMaisRegistros", "Carregar mais registros")}
              disabled={!hasMore || loadingMore}
              onClick={onLoadMore}
            >
              <ChevronsDown aria-hidden />
            </IconBtn>
          ) : null}
        </span>
      ) : null}
    </div>
  );

  return (
    <PortalComprasSkinProvider active={skinAtivo}>
    <FiltrosRapidosSlotContext.Provider value={filtrosRapidosSlot}>
    <ContagemNomesContext.Provider value={nomesContagem}>
    <RegistroNavContext.Provider value={contextoNavParaFilhos}>
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col gap-2",
        skinAtivo && "cadastro-b1--portal-compras",
      )}
      data-testid="b1-list"
      data-cadastro-chrome
    >
      {!joinedShell && !barraNoCabecalho ? toolbarRow : null}
      {!joinedShell ? pillsRail : null}

      <div className="flex min-h-0 flex-1 gap-2">
        <div
          className={cn(
            "mg-shell mg-shell--fill min-h-0 min-w-0 flex-1",
            joinedShell && "mg-shell--join-table",
          )}
          onScrollCapture={carregarAoRolar}
        >
          {joinedShell && !barraNoCabecalho ? toolbarRow : null}
          {joinedShell ? pillsRail : null}
          {/* D-PROD-530: a linha das ferramentas da lista só com os filtros rápidos; a lupa foi para a pilha. No
              registro em leitura a linha só guardava a lupa, então saiu. */}
          {joinedShell && !recordMode && mobileV2 ? (
            <div className="mk-ferr no-print" data-testid="mk-ferramentas-da-lista">
              <div ref={setFiltrosRapidosSlot} className="b1-fr-slot" data-b1-fr-slot="" />
            </div>
          ) : joinedShell && !recordMode ? (
            <div ref={setFiltrosRapidosSlot} className="b1-fr-slot" data-b1-fr-slot="" />
          ) : null}
          {extraNaLinhaDaBusca ? (
            <div className="mk-v2-linha mk-v2-linha--ios no-print">
              <span className="mk-v2-linha__fim">{extraToolbar}</span>
            </div>
          ) : null}
          {buscaNoCelular ? (
            <BarraDePesquisaNoTeclado
              aberta={buscaAberta}
              aoFechar={() => setBuscaAberta(false)}
              valor={searchValue}
              aoMudar={onSearchChange}
              aoAplicar={onSearchApply}
              valorAoAbrir={buscaAoAbrir}
              dica={searchPlaceholder}
            />
          ) : null}
          {barraDaTabela}
          {shellBody}
          {listSummary}
        </div>
      </div>
      {recordPager}
      {/* D-PROD-530: com a barra de pesquisa aberta, a pilha flutuante sai (o teclado e a barra ocupam o pé).
          D-PROD-564: sem barra do modo de seleção — na lista e no registro o mesmo botão flutuante, com as ações dos
          marcados junto de "Novo". */}
      {mobileV2 && buscaAberta ? null : mobileV2 ? (
        <CadastroMobileDial
          extras={juntoDoNovo}
          acoes={[
            ...acoesDaSelecao.filter((a) => a.key === "excluir").map((a) => ({
              ...a,
              label: selectedCount > 1 ? t("common.excluir2", "Excluir ({{selectedCount}})", { selectedCount }) : t("common.excluir", "Excluir"),
            })),
            ...acoesDaSelecao.filter((a) => a.key !== "excluir" && a.key !== "editar"),
            ...acoesDaSelecao.filter((a) => a.key === "editar"),
            onNew ? { key: "novo", label: createLabel, icon: <Plus />, onSelect: onNew } : null,
          ].filter(Boolean)}
        />
      ) : null}

      {cardsToolbarHosted ? (
        <div className="sr-only" aria-hidden="true">{cardsToolbarHosted}</div>
      ) : null}
    </div>
    </RegistroNavContext.Provider>
    </ContagemNomesContext.Provider>
    </FiltrosRapidosSlotContext.Provider>
    </PortalComprasSkinProvider>
  );
}
