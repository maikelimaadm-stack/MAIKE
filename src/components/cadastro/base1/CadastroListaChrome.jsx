import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  FilterX,
  Copy,
  Paperclip,
  Columns3,
  LayoutGrid,
  ListChecks,
  ChevronsDown,
  ListPlus,
  ListX,
  ChevronLeft,
  ChevronRight,
  Search,
  Filter,
  Download,
  Printer,
  ChevronsLeft,
  ChevronsRight,
  List,
  X,
} from "lucide-react";
import { useCelular, useMediaQuery } from "@/components/common/MobileSheet";
import { usePublishMobileShell } from "@/lib/mobileShellContext";
import MenuDaTela from "@/components/common/MenuDaTela";
import { useAlturaDoTeclado } from "@/hooks/useAlturaDoTeclado";
import { pedirFiltroPorCampo } from "./filtroPorCampoBus";
import CadastroSearchPill from "./CadastroSearchPill";
import CadastroMobileDial from "./CadastroMobileDial";
import CadastroBarraSelecao from "./CadastroBarraSelecao";
import { escolherNoMenuDaLista, itensDoMenuDaLista } from "./menuDaListaCelular";
import {
  B1Popover,
  FluidSlot,
  IconBtn,
  IconeRaio,
  MenuList,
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
 * @param {{ um: string, varios: string }} [props.contagemNomes] nome do registro no rodapé ("lote"/"lotes"); sem ele, sai da pesquisa da barra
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
  createLabel = "Novo",
  searchValue = "",
  onSearchChange,
  onSearchApply,
  searchCommittedValue = "",
  searchActive = false,
  searchPlaceholder,
  contagemNomes = undefined,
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
  exportCsvLabel = "Exportar (CSV)",
  onExportCsv,
  onPrint,
  pageSize = 100,
  onPageSizeChange,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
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
  recordFormId,
  recordSaving = false,
  recordPermissaoExplicita = false,
  fieldFilterAvailable = joinTableToolbar,
}) {
  const celular = useCelular();
  // Abaixo do desktop os cards se alinham sozinhos — sem "Layout dos cards".
  const desktop = useMediaQuery("(min-width: 1024px)");
  // < 768px o cabeçalho do app tem ✕, ações e ✓ da edição: a barra some inteira.
  const shellDoCelular = useMediaQuery("(max-width: 767px)");
  const oneSelected = selectedCount === 1;
  const anySelected = selectedCount > 0;
  const [showChips, setShowChips] = useState(true);
  const [cardsPanel, setCardsPanel] = useState(null);
  const [maisOpcoesOpen, setMaisOpcoesOpen] = useState(false);
  const [searchExpanded, setSearchExpanded] = useState(() => {
    if (joinTableToolbar) return false;
    return Boolean(searchValue);
  });
  const stripRef = useRef(null);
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

  // Celular: sem "Carregar mais" — carrega 200 por vez ao chegar perto do fim.
  useEffect(() => {
    if (celular && onPageSizeChange && pageSize < 200) onPageSizeChange(200);
  }, [celular, onPageSizeChange, pageSize]);

  const carregarAoRolar = (event) => {
    if (!celular || !hasMore || loadingMore || !onLoadMore) return;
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
    attachDisabledReason ?? (oneSelected ? "Anexos" : "Selecione um registro");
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
        label: "Anexos",
        icon: <Paperclip className="h-4 w-4" />,
        disabled: true,
        title: attachTitle,
        hidden: showAttachControl || !attachDisabledReason,
      },
      ...extraMenuItems,
      {
        key: "clear-filters",
        label: "Limpar filtros",
        icon: <FilterX className="h-4 w-4" />,
        hidden: !celular || !onClearFilters || !filtersActive || recordMode,
      },
      {
        key: "export",
        label: exportCsvLabel,
        icon: <Download className="h-4 w-4" />,
        disabled: !onExportCsv,
      },
      { key: "print", label: "Imprimir", icon: <Printer className="h-4 w-4" />, disabled: !onPrint },
      {
        key: "cfg",
        label: "Configurar colunas",
        icon: <Columns3 className="h-4 w-4" />,
        disabled: !onConfigureColumns || viewMode !== "table",
      },
      {
        key: "cards-layout",
        label: "Layout dos cartões",
        icon: <LayoutGrid className="h-4 w-4" />,
        disabled: !cardsToolsInMenu || viewMode !== "cards",
        hidden: !desktop,
      },
      {
        key: "card-fields",
        label: "Campos dos cartões",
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
    if (k === "export") onExportCsv?.();
    if (k === "print") (onPrint ?? (() => window.print()))();
    if (k === "cfg") {
      setMaisOpcoesOpen(false);
      onConfigureColumns?.();
    }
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
          subtitle: [recordInfo?.code, recordEditing ? (recordInfo?.onGo ? "Edição" : "Novo") : "Visualização"]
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
      <B1Popover
        open={maisOpcoesOpen}
        onOpenChange={setMaisOpcoesOpen}
        className={cn(
          "mg-mais-opcoes flex w-64 min-w-[12rem] flex-col p-1.5",
          skinAtivo && "b1-portal-compras",
        )}
        trigger={
          <IconBtn aria-label="Mais opções" title="Mais opções">
            <IconeRaio className="h-4 w-4" />
          </IconBtn>
        }
      >
        <MenuList
          items={itensMenu}
          onPick={(k) => {
            setMaisOpcoesOpen(false);
            onMenu(k);
          }}
        />
      </B1Popover>
      {celular && maisOpcoesOpen ? <div className="mg-mais-opcoes-scrim" aria-hidden /> : null}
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
  // D-PROD-507 / D-PROD-521 — no celular a lupa fica na linha das ferramentas da lista, ao lado do filtro (não mais
  // no cabeçalho). O toque abre a barra de pesquisa embaixo, acima do teclado, com o ✕ redondo que limpa e fecha.
  // Com uma busca aplicada a barra continua à vista.
  const [buscaAberta, setBuscaAberta] = useState(false);
  const buscaNoCelular = mobileV2 && Boolean(onSearchChange);
  const campoDaBuscaAVista = buscaNoCelular && (buscaAberta || searchActive || Boolean(searchCommittedValue));
  const fecharBusca = () => {
    if (searchValue || searchCommittedValue) {
      onSearchChange?.("");
      onSearchApply?.("");
    }
    setBuscaAberta(false);
  };
  const alturaDoTeclado = useAlturaDoTeclado(campoDaBuscaAVista);
  // D-PROD-491 / D-PROD-521 — o ⚡ da lista ("Ver como", as ações da tela e as da lista), na mesma linha.
  const menuDaListaNoCelular =
    mobileV2 && menuDisponivel
      ? {
          itens: itensDoMenuDaLista({
            formaDeVer: viewMode,
            formas: onViewModeChange ? { table: true, cards: cardsModeAvailable, record: recordModeAvailable } : null,
            acoesDaTela: acoesDaTelaNoMenu,
            itens: itensMenu,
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
            }),
          iconeDe: (/** @type {string} */ id) => iconesDoMenu[id] ?? null,
        }
      : null;
  // D-PROD-521 — a troca de visualização num toque: lista ↔ cartões (o ícone mostra para onde vai).
  const trocaDeVisualizacao =
    mobileV2 && onViewModeChange && cardsModeAvailable && !recordMode && (viewMode === "table" || viewMode === "cards")
      ? viewMode === "cards"
        ? { para: /** @type {'table'} */ ("table"), rotulo: "Ver em lista", Icone: List }
        : { para: /** @type {'cards'} */ ("cards"), rotulo: "Ver em cartões", Icone: LayoutGrid }
      : null;

  const listBodyClass = recordMode
    ? "mg-form-scroll min-h-0 flex-1 overflow-auto p-3"
    : viewMode === "cards"
      ? "mg-shell__scroll min-h-0 flex-1 p-2.5"
      : "mg-shell__body min-h-0 flex-1";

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

  const shellBody = recordMode ? (
    <>
      {recordHeaderNode}
      <div className={listBodyClass} data-b1-painel={painelUnico ? "" : undefined}>
        {painelUnico && temNavegacao(contextoNav.info) ? (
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
        />
      ) : (
        <IconBtn
          aria-label="Abrir pesquisa"
          title="Pesquisar"
          className={searchActive ? "is-filter-on" : undefined}
          onClick={() => setSearchExpanded(true)}
        >
          <Search className="h-4 w-4" aria-hidden />
        </IconBtn>
      )}
    </div>
  ) : null;

  // D-PROD-521 / D-PROD-522 — no celular, a linha das ferramentas da lista: os filtros rápidos à esquerda e, à
  // direita, só a lupa (pesquisa ao lado do filtro, como no app de referência). A troca de visualização e o ⚡ ficam
  // junto do botão de Novo, embaixo (`juntoDoNovo`).
  const ferramentasDoCelular = buscaNoCelular ? (
    <div className="mk-ferr__btns">
      <IconBtn
        aria-label="Pesquisar"
        title="Pesquisar"
        aria-pressed={campoDaBuscaAVista}
        className={searchActive ? "is-filter-on" : undefined}
        onClick={() => (campoDaBuscaAVista ? fecharBusca() : setBuscaAberta(true))}
        data-testid="busca-da-tela"
      >
        <Search className="h-4 w-4" aria-hidden />
      </IconBtn>
    </div>
  ) : null;
  const juntoDoNovo =
    trocaDeVisualizacao || menuDaListaNoCelular ? (
      <>
        {trocaDeVisualizacao ? (
          <button
            type="button"
            className="mk-dial__extra"
            aria-label={trocaDeVisualizacao.rotulo}
            title={trocaDeVisualizacao.rotulo}
            onClick={() => onViewModeChange?.(trocaDeVisualizacao.para)}
            data-testid="troca-de-visualizacao"
          >
            <trocaDeVisualizacao.Icone aria-hidden />
          </button>
        ) : null}
        {menuDaListaNoCelular ? <MenuDaTela menu={menuDaListaNoCelular} className="mk-dial__extra" /> : null}
      </>
    ) : null;
  // D-PROD-522 — com a pesquisa à vista, a barra de baixo e o botão de Novo saem (no iPhone, a do sistema também,
  // porque a âncora some), e a pesquisa fica sozinha embaixo, acima do teclado.
  useEffect(() => {
    if (!campoDaBuscaAVista || typeof document === "undefined") return undefined;
    document.body.classList.add("mk-busca-aberta");
    return () => document.body.classList.remove("mk-busca-aberta");
  }, [campoDaBuscaAVista]);

  const barraNoCabecalho = Boolean(shellDoCelular && recordMode && recordEditing && secondaryToolsLocked);

  const toolbarRow = (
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
        {mobileV2 ? null : (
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
            {onEdit || onDuplicate || onDelete ? (
              <FluidSlot open={anySelected} className="mg-fluid-slot--cluster">
                <div className="mg-fluid-slot__cluster">
                  {onEdit ? (
                    <PillBtn
                      type="button"
                      tone="gray"
                      onClick={onEdit}
                      disabled={!oneSelected}
                      tabIndex={showListPrimaryToolbar && oneSelected ? undefined : -1}
                      aria-label="Editar"
                      title="Editar"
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
                      aria-label="Duplicar"
                      title="Duplicar"
                      className={cn("mg-act-ic mg-toolbar__action--wide", !oneSelected && "mg-fluid-slot__ghost")}
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                    </PillBtn>
                  ) : null}
                  {onDelete ? (
                    <PillBtn
                      type="button"
                      tone="red"
                      onClick={onDelete}
                      tabIndex={showListPrimaryToolbar && anySelected ? undefined : -1}
                      aria-label={selectedCount > 1 ? `Excluir (${selectedCount})` : "Excluir"}
                      title={selectedCount > 1 ? `Excluir (${selectedCount})` : "Excluir"}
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
        )}
        {showAttachControl && recordMode && recordEditing ? (
          <IconBtn
            aria-label="Anexos"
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
          {fieldFilterAvailable && !recordMode ? (
            <IconBtn
              aria-label="Filtros"
              title="Filtros"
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
                aria-label="Limpar filtros"
                title="Limpar filtros"
                className="is-filter-active"
                onClick={onClearFilters}
                tabIndex={filtersActive ? undefined : -1}
                data-testid="b1-clear-filters"
              >
                <FilterX className="h-4 w-4" aria-hidden />
              </IconBtn>
            </FluidSlot>
          ) : null}
          {!celular ? searchRow : null}
          {showAttachControl && !(recordMode && recordEditing) ? (
            <IconBtn
              aria-label="Anexos"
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
          {!celular ? maisOpcoesPopover : null}
        </div>
      ) : secondaryToolsLocked && !(showAttachControl && !(recordMode && recordEditing)) ? null : (
        // Na edição este grupo ficaria vazio; vazio, o "ml-auto" dele dividiria o espaço com Anexos/Salvar
        // e os puxaria para o meio da barra (no design o grupo não existe na edição — D-PROD-164).
        <div className="mg-toolbar__btns ml-auto flex items-center flex-wrap">
          {!secondaryToolsLocked && onClearFilters ? (
            <FluidSlot open={filtersActive}>
              <IconBtn
                aria-label="Limpar filtros"
                title="Limpar filtros"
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
              aria-label="Anexos"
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
        aria-label={showChips ? "Recolher faixa de filtros" : "Mostrar faixa de filtros"}
        title={showChips ? "Recolher faixa de filtros" : "Mostrar faixa de filtros"}
        active={showChips}
        onClick={() => setShowChips((v) => !v)}
      >
        {showChips ? <ListX className="h-4 w-4" /> : <ListPlus className="h-4 w-4" />}
      </IconBtn>
      <div className="mg-pills-rail__content" aria-hidden={!showChips}>
        <IconBtn size="sm" aria-label="Rolar filtros para a esquerda" onClick={() => scrollStrip(-240)}>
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
                  ? "Filtros no menu ⋮ da grade; modo cards no alternador à direita."
                  : "Filtros por coluna na grade (menu ⋮ no cabeçalho).")}
            </span>
          ) : null}
        </div>
        <IconBtn size="sm" aria-label="Rolar filtros para a direita" onClick={() => scrollStrip(240)}>
          <ChevronRight className="h-4 w-4" />
        </IconBtn>
        {onClearFilters ? (
          <IconBtn
            size="sm"
            aria-label="Limpar todos os filtros"
            title="Limpar todos os filtros"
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
    <nav className="mg-rec-pager no-print" aria-label="Navegação entre registros">
      <button type="button" className="mg-rec-pager__btn" aria-label="Primeiro registro" title="Primeiro registro" disabled={pagerIndex <= 0} onClick={() => recordInfo.onGo(0)}>
        <ChevronsLeft size={18} aria-hidden />
      </button>
      <button type="button" className="mg-rec-pager__btn" aria-label="Registro anterior" title="Registro anterior" disabled={pagerIndex <= 0} onClick={() => recordInfo.onGo(pagerIndex - 1)}>
        <ChevronLeft size={20} aria-hidden />
      </button>
      <span className="mg-rec-pager__pos">
        {pagerIndex + 1}/{pagerTotal}
      </span>
      <button type="button" className="mg-rec-pager__btn" aria-label="Próximo registro" title="Próximo registro" disabled={pagerIndex >= pagerTotal - 1} onClick={() => recordInfo.onGo(pagerIndex + 1)}>
        <ChevronRight size={20} aria-hidden />
      </button>
      <button type="button" className="mg-rec-pager__btn" aria-label="Último registro" title="Último registro" disabled={pagerIndex >= pagerTotal - 1} onClick={() => recordInfo.onGo(pagerTotal - 1)}>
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
  // Ações de quem está marcado (D-PROD-503). Na lista do celular elas vão para a barra de baixo do modo de seleção;
  // no registro em leitura continuam no botão flutuante, ao lado de "Novo".
  const acoesDaSelecao = [
    onEdit && oneSelected ? { key: "editar", label: "Editar", icon: <Pencil />, onSelect: onEdit } : null,
    onDuplicate && oneSelected ? { key: "duplicar", label: "Duplicar", icon: <Copy />, onSelect: onDuplicate } : null,
    ...(extraToolbarNoFlutuante ?? []),
    onDelete && anySelected ? { key: "excluir", label: "Excluir", icon: <Trash2 />, tone: "red", onSelect: onDelete } : null,
  ].filter(Boolean);
  const barraDeSelecao = !recordMode && acoesDaSelecao.length > 0;
  const listSummary = (recordMode && recordEditing) || celular || (recordMode && !desktop) ? null : (
    <div
      className="mg-summary no-print"
      data-listados={listados}
      data-filtrados={filtrados}
      data-totais={totais}
      data-selecionados={selectedCount}
    >
      <div className="mg-summary__counts">
        <span className="mg-summary__item b1-sum__total">{textoTotal}</span>
        {textoSelecao ? <span className="mg-summary__item b1-sum__sel">{textoSelecao}</span> : null}
      </div>
      {loadingMore && celular ? <span className="mg-summary__loading">Carregando…</span> : null}
      {!celular && (onPageSizeChange || onLoadMore) ? (
        <span className="mg-summary__footer-actions">
          {onPageSizeChange ? (
            <MgSelect
              ariaLabel="Quantidade de registros por carregamento"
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
              aria-label="Carregar mais registros"
              title="Carregar mais registros"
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
    <RegistroNavContext.Provider value={contextoNav}>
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
          {joinedShell && !recordMode && mobileV2 ? (
            <div className="mk-ferr no-print" data-testid="mk-ferramentas-da-lista">
              <div ref={setFiltrosRapidosSlot} className="b1-fr-slot" data-b1-fr-slot="" />
              {ferramentasDoCelular}
            </div>
          ) : joinedShell && !recordMode ? (
            <div ref={setFiltrosRapidosSlot} className="b1-fr-slot" data-b1-fr-slot="" />
          ) : null}
          {joinedShell && recordMode && mobileV2 && menuDaListaNoCelular ? (
            <div className="mk-ferr no-print" data-testid="mk-ferramentas-da-lista">
              <span className="mk-ferr__vazio" aria-hidden />
              {ferramentasDoCelular}
            </div>
          ) : null}
          {extraNaLinhaDaBusca ? (
            <div className="mk-v2-linha mk-v2-linha--ios no-print">
              <span className="mk-v2-linha__fim">{extraToolbar}</span>
            </div>
          ) : null}
          {campoDaBuscaAVista ? (
            <div
              className={cn(
                "mk-busca-baixo no-print",
                alturaDoTeclado > 0 && "is-teclado",
                barraDeSelecao && "is-com-selecao",
              )}
              style={alturaDoTeclado > 0 ? { bottom: `${alturaDoTeclado + 10}px` } : undefined}
              data-testid="mk-busca-da-lista"
            >
              <div className="mk-busca-baixo__campo">
                <CadastroSearchPill
                  value={searchValue}
                  onChange={onSearchChange}
                  onApply={onSearchApply}
                  committedValue={searchCommittedValue}
                  active={searchActive}
                  placeholder={searchPlaceholder}
                  suggestions={searchSuggestions}
                  onPickSuggestion={onSearchSuggestionPick}
                  autoFocus={buscaAberta && !searchCommittedValue}
                  doSistema
                />
              </div>
              <button
                type="button"
                className="mk-busca-baixo__fechar"
                onClick={fecharBusca}
                aria-label="Fechar pesquisa"
                title="Fechar pesquisa"
                data-testid="mk-busca-cancelar"
              >
                <X aria-hidden="true" />
              </button>
            </div>
          ) : null}
          {shellBody}
          {listSummary}
        </div>
      </div>
      {recordPager}
      {mobileV2 && barraDeSelecao ? (
        <>
          <CadastroBarraSelecao texto={textoSelecao} acoes={acoesDaSelecao} />
          {/* D-PROD-522: na seleção o "+" sai, mas a troca de visualização e o ⚡ ficam, acima da barra de seleção */}
          {juntoDoNovo ? <CadastroMobileDial acoes={[]} extras={juntoDoNovo} acimaDaSelecao /> : null}
        </>
      ) : mobileV2 ? (
        <CadastroMobileDial
          extras={juntoDoNovo}
          acoes={[
            ...acoesDaSelecao.filter((a) => a.key === "excluir").map((a) => ({
              ...a,
              label: selectedCount > 1 ? `Excluir (${selectedCount})` : "Excluir",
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
