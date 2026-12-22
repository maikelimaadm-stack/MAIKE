import React from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { cn } from "@/lib/utils";
import { MIN_COL_WIDTH } from "@/lib/cadastroBase1ColumnPrefs";
import { fonteDaCelula, medirLarguraColuna } from "@/lib/larguraColuna";
import { MgCheck } from "./Base1Ui";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { selectClickOf, ehToqueDuplo, useBlockNativeTextSelection } from "./selectClick";
import { usePortalComprasSkin } from "./portalComprasSkinContext";
import { travarRolagemNumSentido } from "@/lib/nativo/rolagemNumSentido";
import { ICONE_DA_ACAO, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { useCelular } from "@/components/common/MobileSheet";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const MoreHorizontal = ICONE_DA_ACAO.maisOpcoes.web;
const ArrowUp = ICONE_DA_ACAO.ordenarCrescente.web;
const ArrowDown = ICONE_DA_ACAO.ordenarDecrescente.web;
const Filter = ICONE_DA_ACAO.filtrar.web;
const FilterX = ICONE_DA_ACAO.limparFiltros.web;
const Scaling = ICONE_DA_ACAO.autoAjustarColuna.web;
const PanelLeft = ICONE_DA_ACAO.congelarColunas.web;
const EyeOff = ICONE_DA_ACAO.ocultarColuna.web;

/** O símbolo do sistema de cada linha do menu "…" do cabeçalho (o pop-up do iPhone desenha o ícone por ele). */
const SIMBOLO_DO_MENU_DA_COLUNA = Object.freeze({
  // D-PROD-565: da biblioteca única de ícones.
  filter: sfDaAcao("filtrar"),
  "clear-filter": sfDaAcao("limparFiltros"),
  fit: sfDaAcao("ajustarColuna"),
  freeze: sfDaAcao("fixarColuna"),
  hide: sfDaAcao("ocultarColuna"),
});

/** Caixa de marcar da grade: 18px, como no design (D-PROD-164). */
const CAIXA_DA_GRADE = Object.freeze({ width: 18, height: 18 });

/** Altura de partida da linha; a real é medida em cada linha (D-PROD-463: sem buraco ao rolar). */
const ROW_ESTIMATE_PX = 35;
/**
 * Estilo da célula da linha vazia da grade virtualizada: a altura vai também em `--mg-virt-altura`, que a regra
 * das linhas vazias em base1-design-ajustes.css usa para ganhar da altura fixa das células (D-PROD-463).
 * @param {number} altura
 */
const estiloLinhaVazia = (altura) =>
  /** @type {React.CSSProperties} */ ({ height: altura, padding: 0, border: 0, "--mg-virt-altura": `${altura}px` });
/** Abaixo disso o custo do virtualizer não compensa. */
const VIRTUALIZE_FROM = 80;

export const SELECT_COLUMN_WIDTH = 36;

/**
 * Coluna de número (D-PROD-532): alinhada à direita ou marcada como número. Ganha `b1-td--num`/`b1-th--num`, que a
 * tabela padrão (ds-tabela-registro-d532.css) põe à direita com algarismos de mesma largura.
 * @param {{ align?: string; numero?: boolean }} c
 */
export const ehColunaDeNumero = (c) => Boolean(c.numero) || c.align === "right";
/** Célula de seleção com o botão ⚡ das ações da linha (D-PROD-232): caixa + botão (cabeçalho: caixa + "Ações"). */
export const SELECT_COLUMN_WIDTH_ACOES = 84;

/**
 * Grade Modelo Base1 (referência CONTROLE-DE-ESTOQUE / frota equipamentos).
 *
 * @param {object} props
 * @param {Array<{ key: string; label: string; sortable?: boolean; align?: string; width?: number; pinned?: 'left'; papel?: 'titulo' | 'codigo'; numero?: boolean; acao?: boolean; render?: (r: object) => import('react').ReactNode; text?: (r: object) => string }>} props.columns
 * @param {object[]} props.rows
 * @param {boolean} [props.loading]
 * @param {{ key: string; dir: 'asc'|'desc' }} [props.sort]
 * @param {(key: string) => void} [props.onSort]
 * @param {Set<string>} props.selected
 * @param {(id: string, mod: import('./selectClick').SelectClick) => void} props.onSelectClick
 * @param {(id: string) => void} props.onToggle
 * @param {(on: boolean) => void} props.onToggleAll
 * @param {(r: object) => void} [props.onOpen]
 * @param {number} [props.frozen]
 * @param {(n: number) => void} [props.onFreeze]
 * @param {(key: string) => void} [props.onHide]
 * @param {(key: string, width: number) => void} [props.onResize]
 * @param {(key: string) => void} [props.onAutoFit]
 * @param {(key: string) => void} [props.onFilter]
 * @param {(key: string) => void} [props.onClearFilter]
 * @param {Set<string>} [props.filteredKeys]
 * @param {Set<string>} [props.autoFitKeys]
 * @param {(r: object) => string} [props.rowKey]
 * @param {string} [props.emptyText]
 * @param {string|null} [props.scrollToId]
 * @param {import('react').ReactNode} [props.footer]
 * @param {boolean} [props.referenceHeaders]
 * @param {boolean} [props.referenceExtendedColumnMenu]
 * @param {boolean} [props.selecaoSticky]
 * @param {boolean} [props.colunaSelecao]
 * @param {(r: object) => import('react').ReactNode} [props.renderAcoesDaLinha] opt-in (D-PROD-232): o botão ⚡ da
 *   linha, na célula de seleção ao lado da caixa; o cabeçalho ganha "Ações" ao lado do "selecionar todos". Sem ele
 *   (padrão), a grade fica como sempre.
 * @param {string} [props.rotuloAcoesDaLinha]
 * @param {(r: object) => import('react').ReactNode} [props.renderDetalheDaLinha] opt-in (D-PROD-418): conteúdo de uma
 *   linha extra, na largura toda, logo abaixo da linha (a subtabela de um documento aberto). Devolve null para não
 *   mostrar. Com ele a grade não virtualiza (as linhas abertas têm alturas diferentes).
 */
export default function Base1Grid({
  columns,
  rows,
  loading,
  sort,
  onSort,
  selected,
  onSelectClick,
  onToggle,
  onToggleAll,
  onOpen,
  frozen = 0,
  onFreeze,
  onHide,
  onResize,
  onAutoFit,
  onFilter,
  onClearFilter,
  filteredKeys,
  autoFitKeys,
  rowKey,
  emptyText = t("common.nenhumRegistroEncontrado", "Nenhum registro encontrado"),
  scrollToId = null,
  footer,
  referenceHeaders = false,
  referenceExtendedColumnMenu = false,
  selecaoSticky = true,
  colunaSelecao = true,
  renderAcoesDaLinha = undefined,
  rotuloAcoesDaLinha = t("common.acoes", "Ações"),
  renderDetalheDaLinha = undefined,
}) {
  const portalSkin = usePortalComprasSkin();
  const key = rowKey ?? ((r) => String(r.id));
  const allOn = rows.length > 0 && rows.every((r) => selected.has(key(r)));
  const someOn = !allOn && rows.some((r) => selected.has(key(r)));
  const ths = React.useRef({});
  const trs = React.useRef({});
  const [lefts, setLefts] = React.useState({});
  let pinnedCount = 0;
  while (pinnedCount < columns.length && columns[pinnedCount]?.pinned === "left") pinnedCount++;
  // D-PROD-527: no celular, no máximo uma coluna fixa além da seleção; com mais, sobrava só uma faixa estreita para
  // rolar para o lado e a tabela parecia travada.
  const celular = useCelular();
  const frozenCount = Math.max(0, Math.min(Math.max(frozen, pinnedCount), columns.length, celular ? 1 : columns.length));
  const selectCongelado = colunaSelecao && (selecaoSticky || frozenCount > 0);
  const comAcoes = colunaSelecao && typeof renderAcoesDaLinha === "function";
  const leftBase = selectCongelado ? (comAcoes ? SELECT_COLUMN_WIDTH_ACOES : SELECT_COLUMN_WIDTH) : 0;
  const colSpanVazio = columns.length + (colunaSelecao ? 1 : 0);

  const measure = React.useCallback(() => {
    const out = {};
    let acc = leftBase;
    for (const c of columns.slice(0, frozenCount)) {
      out[c.key] = acc;
      acc += ths.current[c.key]?.getBoundingClientRect().width ?? c.width ?? 160;
    }
    setLefts((prev) => {
      const keys = Object.keys(out);
      return keys.length === Object.keys(prev).length && keys.every((k) => prev[k] === out[k]) ? prev : out;
    });
  }, [columns, frozenCount, leftBase]);

  React.useLayoutEffect(() => {
    measure();
  }, [measure, rows.length]);

  React.useEffect(() => {
    if (!frozenCount || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    for (const c of columns.slice(0, frozenCount)) {
      const el = ths.current[c.key];
      if (el) ro.observe(el);
    }
    return () => ro.disconnect();
  }, [columns, frozenCount, measure]);

  React.useEffect(() => {
    if (scrollToId) trs.current[scrollToId]?.scrollIntoView({ block: "center" });
  }, [scrollToId, rows.length]);

  const cellText = (c, r) => (c.text ? c.text(r) : String(r[c.key] ?? ""));

  const iconesNoCabecalho = (c, i, opts) => {
    const isAnchor = i === frozenCount - 1 && frozenCount > 0;
    const fitOn = Boolean(opts?.forcarAuto || autoFitKeys?.has(c.key));
    const filterOn = Boolean(filteredKeys?.has(c.key));
    const ordenado = sort?.key === c.key;
    return (filterOn ? 1 : 0) + (fitOn ? 1 : 0) + (isAnchor ? 1 : 0) + (ordenado ? 1 : 0);
  };

  const larguraPorConteudo = (c, i, opts) => {
    const th = ths.current[c.key];
    const celulas = rows.map((r) => cellText(c, r)).filter((t) => t && t !== "–" && t !== "—");
    return medirLarguraColuna({
      rotulo: c.label,
      textosCelulas: celulas,
      fontCabecalho: fonteDaCelula(th),
      iconesEstado: iconesNoCabecalho(c, i, opts),
    });
  };

  const aplicarAutoAjuste = (c, i, jaLigado) => {
    if (jaLigado) {
      onAutoFit?.(c.key);
      return;
    }
    onResize?.(c.key, larguraPorConteudo(c, i, { forcarAuto: true }));
    onAutoFit?.(c.key);
  };

  const escolherNoMenu = (k, c, i, fitOn, isAnchor) => {
    if (k === "filter") onFilter?.(c.key);
    if (k === "clear-filter") onClearFilter?.(c.key);
    if (k === "fit") aplicarAutoAjuste(c, i, fitOn);
    if (k === "freeze") onFreeze?.(isAnchor ? 0 : i + 1);
    if (k === "hide") onHide?.(c.key);
  };

  const ajustarLarguraUmaVez = (c, i) => {
    onResize?.(c.key, larguraPorConteudo(c, i));
  };

  const filtrosSig = React.useMemo(
    () => (filteredKeys && filteredKeys.size ? [...filteredKeys].sort().join("\0") : ""),
    [filteredKeys],
  );

  React.useEffect(() => {
    if (!autoFitKeys?.size || !onResize) return;
    columns.forEach((c, i) => {
      if (!autoFitKeys.has(c.key)) return;
      const w = larguraPorConteudo(c, i);
      if (c.width !== w) onResize(c.key, w);
    });
  }, [autoFitKeys, rows, columns, frozenCount, sort?.key, sort?.dir, filtrosSig]);

  const syncColunaInline = (table, colIndex, wPx) => {
    if (colIndex < 0) return;
    const cellIndex = colunaSelecao ? colIndex + 1 : colIndex;
    const apply = (el) => {
      if (!(el instanceof HTMLElement)) return;
      if (wPx == null) {
        el.style.width = el.style.minWidth = el.style.maxWidth = "";
      } else {
        el.style.width = el.style.minWidth = el.style.maxWidth = `${wPx}px`;
      }
    };
    for (const row of table.querySelectorAll("tbody tr, tfoot tr")) {
      apply(row.children[cellIndex]);
    }
  };

  const startResize = (e, c) => {
    if (e.detail > 1) return;
    e.preventDefault();
    e.stopPropagation();
    const th = ths.current[c.key];
    if (!th) return;
    const x0 = e.clientX;
    const w0 = th.getBoundingClientRect().width;
    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    const colIndex = columns.findIndex((col) => col.key === c.key);
    const table = th.closest("table");
    const move = (ev) => {
      const w = Math.max(MIN_COL_WIDTH, w0 + ev.clientX - x0);
      th.style.width = th.style.minWidth = th.style.maxWidth = `${w}px`;
      if (table) syncColunaInline(table, colIndex, w);
      measure();
    };
    const clearInline = () => {
      th.style.width = th.style.minWidth = th.style.maxWidth = "";
      if (table) syncColunaInline(table, colIndex, null);
    };
    const up = (ev) => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
      const w = Math.round(Math.max(MIN_COL_WIDTH, w0 + ev.clientX - x0));
      clearInline();
      onResize?.(c.key, w);
      if (autoFitKeys?.has(c.key)) onAutoFit?.(c.key);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // D-PROD-532: sem listras; a coluna presa tem o fundo da linha (branco, ou o verde claro quando marcada).
  const stickyBg = (on) => (on ? "var(--mg-selection-bg)" : "var(--ds-superficie)");

  const abrirFiltroDireto = referenceHeaders && onFilter && !referenceExtendedColumnMenu;

  const scrollRef = React.useRef(/** @type {HTMLDivElement|null} */ (null));
  useBlockNativeTextSelection(scrollRef);
  // D-PROD-559: no celular, arrastar para o lado não sobe nem desce a tabela (um sentido por toque).
  React.useEffect(() => travarRolagemNumSentido(scrollRef.current), []);
  const virtualizar = !loading && rows.length >= VIRTUALIZE_FROM && typeof renderDetalheDaLinha !== "function";
  const rowVirtualizer = useVirtualizer({
    count: virtualizar ? rows.length : 0,
    getScrollElement: () => scrollRef.current,
    // A linha tem 35px em qualquer largura (base1-design-ajustes.css); a altura real de cada linha é medida.
    estimateSize: () => ROW_ESTIMATE_PX,
    overscan: 16,
  });
  const virtualRows = virtualizar ? rowVirtualizer.getVirtualItems() : null;
  const padTop = virtualRows?.length ? virtualRows[0].start : 0;
  const padBottom = virtualRows?.length
    ? rowVirtualizer.getTotalSize() - virtualRows[virtualRows.length - 1].end
    : 0;

  const renderRow = (r, ri) => {
    const linha = renderLinha(r, ri);
    const detalhe = typeof renderDetalheDaLinha === "function" ? renderDetalheDaLinha(r) : null;
    if (detalhe == null || detalhe === false) return linha;
    return (
      <React.Fragment key={key(r)}>
        {linha}
        <tr className="b1-row-detalhe" data-testid="b1-row-detalhe">
          <td colSpan={Math.max(1, colSpanVazio)} className="b1-row-detalhe__td">{detalhe}</td>
        </tr>
      </React.Fragment>
    );
  };

  const renderLinha = (r, ri) => {
    const id = key(r);
    const on = selected.has(id);
    return (
      <tr
        key={id}
        ref={(el) => {
          trs.current[id] = el;
          // Com a grade virtualizada, a altura de verdade de cada linha entra na conta: sem isso a posição das
          // linhas sai da estimativa e, ao rolar, aparecem faixas em branco (a "tabela piscando").
          if (el && virtualizar) rowVirtualizer.measureElement(el);
        }}
        data-index={virtualizar ? ri : undefined}
        data-testid="b1-row"
        aria-selected={on}
        className={cn(on && "selected", ri % 2 === 1 ? "odd" : "even")}
        onClick={(e) => {
          if (ehToqueDuplo(e, id)) {
            onOpen?.(r);
            return;
          }
          onSelectClick(id, selectClickOf(e));
        }}
        onDoubleClick={() => onOpen?.(r)}
      >
        {colunaSelecao ? (
          <td
            className={cn("td-select", comAcoes && "td-select--acoes", selectCongelado && "sticky left-0 z-[2]")}
            style={selectCongelado ? { background: stickyBg(on) } : undefined}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {comAcoes ? (
              <div className="b1-selacoes">
                <MgCheck aria-label={t("common.selecionarLinha", "Selecionar linha")} boxStyle={CAIXA_DA_GRADE} checked={on} onChange={() => onToggle(id)} />
                {renderAcoesDaLinha(r)}
              </div>
            ) : (
              <MgCheck aria-label={t("common.selecionarLinha", "Selecionar linha")} boxStyle={CAIXA_DA_GRADE} checked={on} onChange={() => onToggle(id)} />
            )}
          </td>
        ) : null}
        {columns.map((c, i) => {
          const isFrozen = i < frozenCount;
          const t = cellText(c, r);
          return (
            <td
              key={c.key}
              title={t}
              style={{
                ...(c.width ? { width: c.width, minWidth: c.width, maxWidth: c.width } : {}),
                ...(isFrozen
                  ? { left: lefts[c.key] ?? leftBase, zIndex: 2, background: stickyBg(on) }
                  : {}),
                // O botão da linha fica preso à direita: sempre à vista, mesmo com a tabela mais larga que a tela.
                ...(c.acao ? { position: "sticky", right: 0, zIndex: 1, background: stickyBg(on) } : {}),
              }}
              className={cn(
                onOpen && "cursor-pointer",
                isFrozen && "is-frozen",
                c.acao && "b1-td--acao",
                i === frozenCount - 1 && frozenCount > 0 && "is-frozen-anchor",
                c.align === "right" && "!text-right tabular-nums",
                ehColunaDeNumero(c) && "b1-td--num",
                c.align === "center" && "text-center",
                c.papel === "titulo" && "b1-td--nome",
                c.papel === "codigo" && "b1-td--cod",
                (t == null || String(t).trim() === "" || t === "-" || t === "–") && "b1-td--vazio",
              )}
            >
              {c.render ? c.render(r) : t || <span className="text-[var(--mg-text-3)]">–</span>}
            </td>
          );
        })}
      </tr>
    );
  };

  return (
    <div ref={scrollRef} className="mg-grid-wrap">
      <table className="mg-grid">
        <thead>
          <tr>
            {colunaSelecao ? (
              <th className={cn("th-select", comAcoes && "th-select--acoes", selectCongelado && "sticky left-0 z-[4]")}>
                {comAcoes ? (
                  <div className="b1-selacoes">
                    <MgCheck
                      aria-label={t("common.selecionarTodos", "Selecionar todos")}
                      boxStyle={CAIXA_DA_GRADE}
                      checked={allOn}
                      indeterminate={someOn}
                      onChange={(on) => onToggleAll(on)}
                    />
                    <span className="b1-selacoes__rotulo">{rotuloAcoesDaLinha}</span>
                  </div>
                ) : (
                  <MgCheck
                    aria-label={t("common.selecionarTodos", "Selecionar todos")}
                    boxStyle={CAIXA_DA_GRADE}
                    checked={allOn}
                    indeterminate={someOn}
                    onChange={(on) => onToggleAll(on)}
                  />
                )}
              </th>
            ) : null}
            {columns.map((c, i) => {
              const isFrozen = i < frozenCount;
              const isAnchor = i === frozenCount - 1 && frozenCount > 0;
              const fitOn = Boolean(autoFitKeys?.has(c.key));
              const filterOn = Boolean(filteredKeys?.has(c.key));
              const temIcones = filterOn || fitOn || isAnchor;
              const rotuloFreeze = isAnchor
                ? t("common.descongelarColunas", "Descongelar colunas")
                : isFrozen
                  ? t("common.congelarAteEstaColuna", "Congelar até esta coluna")
                  : t("common.congelarColuna", "Congelar coluna");
              // A coluna que só tem o botão da linha (D-PROD-735) não mostra o nome nem o menu "…" no cabeçalho.
              const itens = c.acao ? [] : [
                ...(onFilter
                  ? [{ key: "filter", label: abrirFiltroDireto ? t("common.filtrar", "Filtrar") : t("common.abrirFiltroAvancado", "Abrir filtro avançado"), icon: <Filter className="h-4 w-4" /> }]
                  : []),
                ...(onFilter && filterOn && onClearFilter
                  ? [{ key: "clear-filter", label: t("common.limparFiltro", "Limpar filtro"), icon: <FilterX className="h-4 w-4" /> }]
                  : []),
                ...(onAutoFit
                  ? [
                      {
                        key: "fit",
                        label: fitOn ? t("common.desativarAutoAjustar", "Desativar auto ajustar") : t("common.autoAjustarColuna", "Auto ajustar coluna"),
                        icon: <Scaling className="h-4 w-4" />,
                      },
                    ]
                  : []),
                ...(onFreeze
                  ? [
                      {
                        key: "freeze",
                        label: rotuloFreeze,
                        icon: <PanelLeft className="h-4 w-4" />,
                      },
                    ]
                  : []),
                ...(onHide && columns.length > 1
                  ? [{ key: "hide", label: t("common.ocultarColuna", "Ocultar coluna"), icon: <EyeOff className="h-4 w-4" /> }]
                  : []),
              ].filter((it) => !abrirFiltroDireto || it.key === "filter" || it.key === "clear-filter");
              /** @type {import("@/lib/nativo/topoNativoIos").ItemDeMenu[]} */
              const menuDaColuna = itens.length
                ? [
                    {
                      id: `col:${c.key}`,
                      titulo: "",
                      emLinha: true,
                      filhos: itens.map((it) => ({ id: it.key, titulo: it.label, simbolo: SIMBOLO_DO_MENU_DA_COLUNA[it.key] })),
                    },
                  ]
                : [];
              return (
                <th
                  key={c.key}
                  ref={(el) => {
                    ths.current[c.key] = el;
                  }}
                  style={{
                    ...(c.width ? { width: c.width, minWidth: c.width, maxWidth: c.width } : { minWidth: 110 }),
                    ...(isFrozen ? { left: lefts[c.key] ?? leftBase, zIndex: 4 } : {}),
                    ...(c.acao ? { position: "sticky", right: 0, zIndex: 4 } : {}),
                  }}
                  className={cn(
                    "group relative",
                    isFrozen && "is-frozen",
                    c.acao && "b1-th--acao",
                    isAnchor && "is-frozen-anchor",
                    c.align === "right" && "!text-right",
                    ehColunaDeNumero(c) && "b1-th--num",
                  )}
                >
                  <div className="flex h-[30px] items-center gap-1">
                    <button
                      type="button"
                      className={cn(
                        "inline-flex min-w-0 flex-1 items-center gap-1 truncate text-left",
                        !onSort && "cursor-default",
                      )}
                      onClick={() => c.sortable !== false && onSort?.(c.key)}
                      title={c.label}
                    >
                      <span className={c.acao ? "sr-only" : "truncate"}>{c.label}</span>
                      {sort?.key === c.key ? (
                        sort.dir === "asc" ? (
                          <ArrowUp className="h-3 w-3 shrink-0 text-[#94a3b8]" aria-hidden />
                        ) : (
                          <ArrowDown className="h-3 w-3 shrink-0 text-[#94a3b8]" aria-hidden />
                        )
                      ) : null}
                    </button>
                    {temIcones ? (
                      <span className="th-estado">
                        {filterOn ? (
                          <button
                            type="button"
                            className="th-estado-btn is-filter"
                            title={t("common.limparFiltroDestaColuna", "Limpar filtro desta coluna")}
                            aria-label={t("common.limparFiltroDe", "Limpar filtro de {{label}}", { label: c.label })}
                            onClick={(e) => {
                              e.stopPropagation();
                              onClearFilter?.(c.key);
                            }}
                          >
                            <FilterX className="th-estado-icone" strokeWidth={2.25} />
                          </button>
                        ) : null}
                        {fitOn ? (
                          <button
                            type="button"
                            className="th-estado-btn"
                            title={t("common.desativarAutoAjustar", "Desativar auto ajustar")}
                            aria-label={t("common.desativarAutoAjustarDe", "Desativar auto ajustar de {{label}}", { label: c.label })}
                            onClick={(e) => {
                              e.stopPropagation();
                              onAutoFit?.(c.key);
                            }}
                          >
                            <Scaling className="th-estado-icone" strokeWidth={2.25} />
                          </button>
                        ) : null}
                        {isAnchor ? (
                          <button
                            type="button"
                            className="th-estado-btn"
                            title={t("common.descongelarColunas", "Descongelar colunas")}
                            aria-label={t("common.descongelarColunas", "Descongelar colunas")}
                            onClick={(e) => {
                              e.stopPropagation();
                              onFreeze?.(0);
                            }}
                          >
                            <PanelLeft className="th-estado-icone" strokeWidth={2.25} />
                          </button>
                        ) : null}
                      </span>
                    ) : null}
                    {menuDaColuna.length ? (
                      // D-PROD-564: o "…" do cabeçalho abre o menu suspenso padrão (o do "Mais opções"): no iPhone o
                      // pop-up do sistema, no resto o da página. "Filtrar" abre a janela do filtro presa ao botão.
                      <MenuSuspenso
                        menu={{
                          itens: menuDaColuna,
                          aoEscolher: (id) => escolherNoMenu(id, c, i, fitOn, isAnchor),
                          iconeDe: (id) => itens.find((it) => it.key === id)?.icon ?? null,
                        }}
                        rotulo={abrirFiltroDireto ? t("common.abrirFiltroDaColuna", "Abrir filtro da coluna {{label}}", { label: c.label }) : t("common.abrirMenuDaColuna", "Abrir menu da coluna {{label}}", { label: c.label })}
                        titulo={c.label}
                        alinhar="start"
                        className={cn("th-menu", filterOn && "is-on")}
                        classeDoMenu={cn("b1-col-menu", portalSkin && "b1-portal-compras")}
                        botaoProps={{ "data-b1-col-menu": c.key }}
                        icone={<MoreHorizontal className="h-3 w-3" strokeWidth={2.25} />}
                      />
                    ) : null}
                  </div>
                  <span
                    role="separator"
                    aria-label={t("common.redimensionar", "Redimensionar {{label}}", { label: c.label })}
                    title={t("common.arrasteParaRedimensionarDuploCliqueParaAjustar", "Arraste para redimensionar · duplo clique para ajustar à largura")}
                    onMouseDown={(e) => startResize(e, c)}
                    onDoubleClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      ajustarLarguraUmaVez(c, i);
                    }}
                    className="mg-grid-resize-handle"
                  />
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading && rows.length === 0 ? (
            <tr>
              <td colSpan={Math.max(1, colSpanVazio)} className="!h-24">
                <div className="mg-empty-state" role="status" aria-live="polite">{t("common.carregando", "Carregando…")}</div>
              </td>
            </tr>
          ) : null}
          {!loading && rows.length === 0 ? (
            <tr>
              <td colSpan={Math.max(1, colSpanVazio)} className="!h-24">
                <div className="mg-empty-state">{emptyText}</div>
              </td>
            </tr>
          ) : null}
          {virtualRows
            ? (
              <>
                {padTop > 0 ? (
                  <tr aria-hidden className="mg-grid-virt-spacer">
                    <td colSpan={Math.max(1, colSpanVazio)} style={estiloLinhaVazia(padTop)} />
                  </tr>
                ) : null}
                {virtualRows.map((vr) => renderRow(rows[vr.index], vr.index))}
                {padBottom > 0 ? (
                  <tr aria-hidden className="mg-grid-virt-spacer">
                    <td colSpan={Math.max(1, colSpanVazio)} style={estiloLinhaVazia(padBottom)} />
                  </tr>
                ) : null}
              </>
            )
            : rows.map((r, ri) => renderRow(r, ri))}
        </tbody>
        {footer ? <tfoot className="mg-grid-foot">{footer}</tfoot> : null}
      </table>
    </div>
  );
}
