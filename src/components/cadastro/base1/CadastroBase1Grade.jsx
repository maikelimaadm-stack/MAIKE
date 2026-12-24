import React, { useEffect, useMemo, useRef, useState } from "react";
import { isCadastroAtivo, readCadastroAtivoValue } from "@/lib/cadastroAtivoStatus";
import { usePortalComprasSkin } from "@/components/cadastro/base1/portalComprasSkinContext";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import ConfiguracaoColunasB1Dialog from "@/components/cadastro/base1/ConfiguracaoColunasB1Dialog";
import Base1Grid from "@/components/cadastro/base1/Base1Grid";
import { Base1Cards } from "@/components/cadastro/base1/Base1Cards";
import CadastroColunaFiltro from "@/components/cadastro/base1/CadastroColunaFiltro";
import FiltroPorCampo from "@/components/cadastro/base1/FiltroPorCampo";
import FiltrosRapidos from "@/components/cadastro/base1/FiltrosRapidos";
import { useCelular } from "@/components/common/MobileSheet";
import { ConjuntoInteiroContext, MemoriaDaGradeContext, OrdemDaListaContext } from "@/components/cadastro/base1/ordemDaListaBase1";
import { EVENTO_FILTRAR_POR_CAMPO } from "@/components/cadastro/base1/filtroPorCampoBus";
import { casaNoFiltroColuna, tipoFiltroDaColuna } from "@/components/cadastro/base1/cadastroColunaFiltroLogic";
import { compararDatasDoRegistro, compararOpcao, compararTexto } from "@/components/cadastro/base1/compararTextoBase1";
import { MgCheck } from "@/components/cadastro/base1/Base1Ui";
import { focoFicaOndeEsta, trocaJanela } from "@/components/cadastro/base1/janelaUnica";
import {
  clampColumnPrefsToVisible,
  loadCadastroBase1ColumnPrefs,
  MAX_COL_WIDTH,
  MIN_COL_WIDTH,
  normalizeFrozenCount,
  persistCadastroBase1ColumnPrefs,
} from "@/lib/cadastroBase1ColumnPrefs";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { composeCadastroBase1RenderCell, papeisDasColunasBase1, textoDoTipoDeCelulaBase1 } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { lerDigitado } from "@/lib/numeroDigitado";
import { digitadoComVirgula } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const ArrowDownAZ = ICONE_DA_ACAO.ordenarAZ.web;
const ArrowUpZA = ICONE_DA_ACAO.ordenarZA.web;
const Check = ICONE_DA_ACAO.salvar.web;
const X = ICONE_DA_ACAO.fechar.web;

/** Referência estável para listas vazias — evita ciclo de reconciliação de seleção. */
const EMPTY_ROWS = [];

/** @param {Array<{ id: string; label: string; default?: boolean; sortable?: boolean; align?: string; width?: number; filterKind?: 'texto'|'num'|'data'; cellKind?: import('./cadastroBase1CellKind').CadastroBase1CellKind; statusField?: string; acao?: boolean; aMais?: boolean; filtroRapido?: boolean }>} defs */
export function colunasBase1(defs) {
  return defs.filter((c) => c.id !== "selecao" && c.id !== "acoes");
}

/**
 * Grade cadastro Modelo Base1 (motor compartilhado — frota/equipamentos).
 *
 * @param {object} props
 * @param {object[]} props.rows
 * @param {Array<{ id: string; label: string; default?: boolean; sortable?: boolean; align?: string; width?: number; filterKind?: 'texto'|'num'|'data'; cellKind?: import('./cadastroBase1CellKind').CadastroBase1CellKind; statusField?: string; acao?: boolean; aMais?: boolean; filtroRapido?: boolean }>} props.columns
 * @param {string} props.storageKey prefixo localStorage (ordem/visíveis/largura)
 * @param {string} props.droppableId id dnd colunas
 * @param {(item: object, colId: string) => string} props.getFieldValue
 * @param {(item: object, colId: string) => import('react').ReactNode} [props.renderCell]
 * @param {string} props.defaultSortKey
 * @param {'asc'|'desc'} [props.defaultSortDir]
 * @param {string} [props.emptyText]
 * @param {boolean} [props.isLoading]
 * @param {(row: object) => void} [props.onOpen]
 * @param {boolean} [props.showConfigColunas]
 * @param {(open: boolean) => void} [props.setShowConfigColunas]
 * @param {string} [props.searchQuery]
 * @param {number} [props.resetFiltersKey]
 * @param {{ chave: number, filtros: Record<string, { op: string, v1: string, v2: string, valores: Set<string> | null }>, ordem?: { key: string, direction: 'asc'|'desc' }, colunas?: string[] } | null} [props.filtrosExternos]
 *   filtros de cabeçalho vindos de fora (Assistente, D-PROD-230): cada `chave` nova SUBSTITUI os filtros da grade;
 *   opt-in (D-PROD-817): `ordem` ({ key, direction }) e `colunas` (as à vista, na ordem) trocam também a ordenação e as colunas
 * @param {{ current: { filtros: Record<string, any>, ordem: { key: string, direction: string }, colunas: string[] } | null }} [props.estadoRef] opt-in
 *   (D-PROD-817): a tela lê aqui como a pessoa deixou a lista
 * @param {(ids: string[]) => void} [props.onSelectionChange]
 * @param {(active: boolean) => void} [props.onFiltersActiveChange]
 * @param {(item: object, query: string) => boolean} [props.matchesSearch]
 * @param {(row: object) => string} [props.rowKey]
 * @param {import('react').ReactNode | ((colunasVisiveis: string[]) => import('react').ReactNode)} [props.gridFooter] rodapé `<tfoot>` da grade;
 *   em função, recebe os ids das colunas na ordem em que aparecem (ocultar e reordenar não desalinham o total)
 * @param {(payload: { rows: object[]; selectedIds: string[] }) => void} [props.onDisplayChange]
 * @param {'table'|'cards'} [props.viewMode]
 * @param {number} [props.displayLimit] limite de linhas visíveis (paginação incremental)
 * @param {(m: { filtrados: number; totais: number; listados: number }) => void} [props.onListMetrics]
 * @param {string[]} [props.cardFields]
 * @param {1|2|3|4} [props.cardsPerRow]
 * @param {string} [props.cardsTitleColId]
 * @param {string} [props.cardsCodeColId]
 * @param {string[]} [props.quickFilterIds] filtros que começam na faixa de filtros rápidos (padrão: derivados das colunas)
 * @param {Array<{ key: string; dir: 'asc'|'desc'; label: string }>} [props.quickSortOptions] "Ordenar" da faixa em palavras da tela
 * @param {string[]} [props.quickFilterFieldOrder] ordem dos campos em "+ Filtro" da faixa
 * @param {(item: object) => boolean} [props.cardsInativo] marca o card com a tag "Inativo" (padrão: coluna `ativo-badge`)
 * @param {boolean} [props.referenceHeaders] filtro de cabeçalho `fpop` (frota/equipamentos)
 * @param {import('react').RefObject<HTMLElement | null>} [props.configureColumnsAnchorRef] âncora do popover de colunas (referenceHeaders)
 * @param {boolean} [props.colunaSelecao] coluna de checkbox (SSOT `BASE1_GRADE_REFERENCE_HEADERS`)
 * @param {boolean} [props.selecaoSticky] checkbox sticky à esquerda (SSOT preset Base1)
 * @param {(a: any, b: any, colId: string, direcao: 'asc'|'desc') => number | null | undefined} [props.compararParaOrdenar] comparação própria da tela
 *   para a coluna (ex.: dinheiro e dia pelo valor canônico, não pelo texto formatado); `null`/`undefined` = regra padrão da grade
 * @param {(row: object) => import('react').ReactNode} [props.renderAcoesDaLinha] opt-in (D-PROD-232): o botão ⚡ das
 *   ações da linha — na grade, na célula de seleção (cabeçalho "Ações"); nos cards, no topo do card. Padrão: desligado.
 * @param {(row: object) => ({ texto: string, cor?: string } | null)} [props.cardsAvatar] opt-in (D-PROD-237): o selo do
 *   card (texto e cor); padrão: as iniciais do título
 * @param {(row: object) => import('react').ReactNode} [props.cardsSubtitle] opt-in (D-PROD-237): a linha abaixo do
 *   título do card; padrão: o código
 * @param {(row: object) => import('react').ReactNode} [props.renderDetalheDaLinha] opt-in (D-PROD-418): linha extra
 *   abaixo da linha na grade (ver `Base1Grid`).
 * @param {(row: object, anterior: object|null) => import('react').ReactNode} [props.cardsSeparador] opt-in (D-PROD-394): faixa
 *   de grupo antes do card (ver `Base1Cards`).
 * @param {(row: object) => string | null} [props.cardsNota] opt-in (D-PROD-735): aviso curto embaixo da linha do celular
 *   (ver `Base1Cards`).
 * @param {(row: object) => import('react').ReactNode} [props.cardsBody] opt-in (D-PROD-267): o corpo inteiro do card,
 *   desenhado pela tela (o card mantém seleção, abrir e ⚡)
 * @param {(p: { rows: object[], selected: Set<string>, onToggle: (id: string) => void }) => import('react').ReactNode} [props.corpoProprio] opt-in
 *   (D-PROD-785): outra forma de ver as mesmas linhas (quadro, calendário), com a busca, os filtros e a seleção da grade
 */
export default function CadastroBase1Grade({
  rows = EMPTY_ROWS,
  columns,
  storageKey,
  droppableId,
  getFieldValue,
  renderCell,
  defaultSortKey,
  defaultSortDir = "asc",
  emptyText = t("common.nenhumRegistroEncontrado", "Nenhum registro encontrado"),
  isLoading,
  onOpen,
  showConfigColunas,
  setShowConfigColunas,
  searchQuery = "",
  resetFiltersKey = 0,
  onSelectionChange,
  onFiltersActiveChange,
  matchesSearch,
  rowKey,
  gridFooter,
  onDisplayChange,
  viewMode = "table",
  displayLimit,
  onListMetrics,
  cardFields,
  cardsPerRow = 4,
  cardsTitleColId,
  cardsCodeColId,
  cardsInativo,
  quickFilterIds,
  quickSortOptions = undefined,
  quickFilterFieldOrder = undefined,
  referenceHeaders: referenceHeadersProp,
  configureColumnsAnchorRef,
  corpoProprio = undefined,
  colunaSelecao = true,
  selecaoSticky = true,
  compararParaOrdenar,
  renderAcoesDaLinha = undefined,
  filtrosExternos = undefined,
  estadoRef = undefined,
  cardsAvatar = undefined,
  cardsSubtitle = undefined,
  cardsBody = undefined,
  cardsSeparador = undefined,
  cardsNota = undefined,
  renderDetalheDaLinha = undefined,
}) {
  // Dentro da lista integrada (chrome com portalComprasSkin) a grade herda os
  // cabeçalhos de referência e o "Filtrar por campo" do motor: antes cada tela
  // precisava ligar, e em Categorias de Manejo, Empresa, Grupos, Tipos de
  // Tarefa, Usuários e Bebedouros o botão Filtros não fazia nada.
  const skinIntegrada = usePortalComprasSkin();
  const referenceHeaders = referenceHeadersProp ?? skinIntegrada;
  const dataCols = useMemo(() => colunasBase1(columns), [columns]);
  const defaultVisible = useMemo(
    () => dataCols.filter((c) => c.default !== false).map((c) => c.id),
    [dataCols],
  );

  // Abrir um registro desmonta a grade: ao voltar, os filtros e a ordem são os que a pessoa deixou.
  const memoria = React.useContext(MemoriaDaGradeContext);
  const [guardado] = useState(() => memoria?.current[storageKey] ?? null);
  // A ordem guardada vale enquanto a da tela é a mesma: um módulo criado pode ser publicado com outra.
  const padraoDaTela = `${defaultSortKey}|${defaultSortDir}`;
  const ordemGuardada = guardado?.padraoDaTela === padraoDaTela ? guardado : null;
  const [selectedItems, setSelectedItems] = useState([]);
  const [sortConfig, setSortConfig] = useState(ordemGuardada?.sortConfig ?? { key: defaultSortKey, direction: defaultSortDir });
  /** A ordem em que a lista abriu (ou voltou ao limpar): diferente dela, foi a pessoa que escolheu. */
  const ordemDeAbertura = useRef(ordemGuardada?.ordemDeAbertura ?? sortConfig);
  const [menuFiltroAberto, setMenuFiltroAberto] = useState(null);
  const [buscaFiltroMenu, setBuscaFiltroMenu] = useState("");
  const [filtroTemp, setFiltroTemp] = useState({ colunaId: null, valores: [] });
  const [filtrosColunas, setFiltrosColunas] = useState(guardado?.filtrosColunas ?? {});
  const [headerFilters, setHeaderFilters] = useState(guardado?.headerFilters ?? {});
  /** Painel "Filtrar por campo" (botão Filtros do chrome); `ancora` também posiciona o filtro escolhido. */
  const [filtroPorCampo, setFiltroPorCampo] = useState(/** @type {{ aberto: boolean, ancora: DOMRect | null } | null} */ (null));
  const [menuFiltrosCelular, setMenuFiltrosCelular] = useState(false);
  const celularDaGrade = useCelular();
  const celularRef = useRef(celularDaGrade);
  celularRef.current = celularDaGrade;

  useEffect(() => {
    if (!referenceHeaders) return undefined;
    // Celular com a faixa de filtros: o funil abre a lista "Filtros" (D-PROD-164, 6.10); senão, "Filtrar por campo".
    const abrir = (event) => {
      if (celularRef.current && referenceHeaders) setMenuFiltrosCelular(true);
      else setFiltroPorCampo({ aberto: true, ancora: event.detail?.ancora ?? null });
    };
    document.addEventListener(EVENTO_FILTRAR_POR_CAMPO, abrir);
    return () => document.removeEventListener(EVENTO_FILTRAR_POR_CAMPO, abrir);
  }, [referenceHeaders]);
  const comTodas = React.useContext(ConjuntoInteiroContext);
  // As opções e a contagem do filtro de uma coluna são do conjunto inteiro (D-PROD-874).
  useEffect(() => {
    if (menuFiltroAberto) comTodas?.(() => {});
  }, [menuFiltroAberto]);
  const prefsOnce = useRef(null);
  if (!prefsOnce.current) {
    prefsOnce.current = loadCadastroBase1ColumnPrefs(storageKey, dataCols);
  }
  const initialPrefs = prefsOnce.current;

  const [frozenCount, setFrozenCount] = useState(initialPrefs.frozenCount);
  const [autoFitKeys, setAutoFitKeys] = useState(initialPrefs.autoFitKeys);
  const lastPick = useRef(null);

  const [columnWidths, setColumnWidths] = useState(initialPrefs.columnWidths);
  const [colunasOrdem, setColunasOrdem] = useState(initialPrefs.colunasOrdem);
  const [colunasVisiveis, setColunasVisiveis] = useState(initialPrefs.colunasVisiveis);

  useEffect(() => {
    persistCadastroBase1ColumnPrefs(storageKey, {
      columnWidths,
      colunasOrdem,
      colunasVisiveis,
      frozenCount,
      autoFitKeys,
      aMais: dataCols.filter((c) => c.aMais).map((c) => c.id),
    });
  }, [columnWidths, colunasOrdem, colunasVisiveis, frozenCount, autoFitKeys, storageKey, dataCols]);

  const idOf = rowKey ?? ((r) => String(r.id));

  const externosVistos = useRef(guardado?.externosVistos ?? null);
  useEffect(() => {
    if (!filtrosExternos?.filtros || externosVistos.current === filtrosExternos.chave) return;
    externosVistos.current = filtrosExternos.chave;
    setHeaderFilters(filtrosExternos.filtros);
    if (filtrosExternos.ordem) setSortConfig(filtrosExternos.ordem);
    if (filtrosExternos.colunas) {
      const { colunas } = filtrosExternos;
      setColunasVisiveis(colunas);
      setColunasOrdem((antes) => [...colunas, ...antes.filter((id) => !colunas.includes(id))]);
      const ajuste = clampColumnPrefsToVisible({ frozenCount, autoFitKeys }, colunas);
      setFrozenCount(ajuste.frozenCount);
      setAutoFitKeys(ajuste.autoFitKeys);
    }
  }, [filtrosExternos]);

  // Só um pedido novo de limpar conta: voltar do registro com um pedido já atendido não apaga os filtros de novo.
  const limpezaVista = useRef(guardado?.limpezaVista ?? 0);
  useEffect(() => {
    if (resetFiltersKey === limpezaVista.current) return;
    limpezaVista.current = resetFiltersKey;
    const padrao = { key: defaultSortKey, direction: defaultSortDir };
    ordemDeAbertura.current = padrao;
    setFiltrosColunas({});
    setHeaderFilters({});
    setSortConfig(padrao);
  }, [resetFiltersKey, defaultSortKey, defaultSortDir]);

  useEffect(() => {
    if (!memoria) return;
    memoria.current[storageKey] = {
      sortConfig,
      filtrosColunas,
      headerFilters,
      ordemDeAbertura: ordemDeAbertura.current,
      padraoDaTela,
      externosVistos: externosVistos.current,
      limpezaVista: limpezaVista.current,
    };
  }, [memoria, storageKey, padraoDaTela, sortConfig, filtrosColunas, headerFilters, filtrosExternos, resetFiltersKey]);

  useEffect(() => {
    onSelectionChange?.(selectedItems);
  }, [selectedItems, onSelectionChange]);

  const temFiltro = referenceHeaders
    ? Object.keys(headerFilters).length > 0
    : Object.values(filtrosColunas).some((v) => (v || []).length > 0);
  useEffect(() => {
    onFiltersActiveChange?.(temFiltro);
  }, [temFiltro, onFiltersActiveChange]);

  const defaultMatchesSearch = (item, q) => {
    const hay = dataCols
      .map((c) => getFieldValue(item, c.id))
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  };

  const filtrados = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((m) => {
      if (q) {
        const ok = matchesSearch ? matchesSearch(m, q) : defaultMatchesSearch(m, q);
        if (!ok) return false;
      }
      if (referenceHeaders) {
        for (const col of dataCols) {
          const filtro = headerFilters[col.id];
          if (!filtro) continue;
          const tipo = tipoFiltroDaColuna(col.id, col);
          const valor = String(getFieldValue(m, col.id) ?? "");
          if (!casaNoFiltroColuna(filtro, tipo, valor)) return false;
        }
        return true;
      }
      return dataCols.every((col) => {
        const f = filtrosColunas[col.id] || [];
        if (!f.length) return true;
        return f.includes(getFieldValue(m, col.id));
      });
    });
  }, [rows, filtrosColunas, headerFilters, referenceHeaders, searchQuery, dataCols, matchesSearch, getFieldValue]);

  // A seleção só tem o que está à vista: o que saiu da lista ou que o filtro escondeu não vai junto num Excluir.
  useEffect(() => {
    const aVista = new Set(filtrados.map(idOf));
    setSelectedItems((p) => {
      const next = p.filter((id) => aVista.has(String(id)));
      return next.length === p.length ? p : next;
    });
  }, [filtrados, rowKey]);

  const ordenados = useMemo(() => {
    const s = [...filtrados];
    const colDef = dataCols.find((c) => c.id === sortConfig.key);
    const tipoSort = referenceHeaders ? tipoFiltroDaColuna(sortConfig.key, colDef) : "texto";
    const numDeSort = (v) => {
      const t = String(v ?? "").trim();
      if (!/[0-9]/.test(t)) return null;
      const limpo = t.replace(/[^0-9,.-]/g, "");
      const n = lerDigitado(limpo) ?? Number(digitadoComVirgula(limpo).replace(/\./g, "").replace(",", "."));
      return Number.isNaN(n) ? null : n;
    };
    s.sort((a, b) => {
      const proprio = compararParaOrdenar?.(a, b, sortConfig.key, sortConfig.direction) ?? compararDatasDoRegistro(a, b, sortConfig.key);
      if (typeof proprio === "number" && !Number.isNaN(proprio)) return sortConfig.direction === "asc" ? proprio : -proprio;
      const rawA = getFieldValue(a, sortConfig.key);
      const rawB = getFieldValue(b, sortConfig.key);
      let cmp = 0;
      if (tipoSort === "num") {
        const na = numDeSort(rawA);
        const nb = numDeSort(rawB);
        if (na === null && nb === null) cmp = 0;
        else if (na === null) cmp = 1;
        else if (nb === null) cmp = -1;
        else cmp = na - nb;
      } else {
        const av = String(rawA ?? "").toLowerCase();
        const bv = String(rawB ?? "").toLowerCase();
        cmp = compararTexto(av, bv);
      }
      return sortConfig.direction === "asc" ? cmp : -cmp;
    });
    return s;
  }, [filtrados, sortConfig, getFieldValue, dataCols, referenceHeaders, compararParaOrdenar]);

  const cardFieldKeys = useMemo(() => {
    if (cardFields?.length) return cardFields;
    return dataCols.slice(0, 7).map((c) => c.id);
  }, [cardFields, dataCols]);

  const visibleRows = useMemo(() => {
    if (displayLimit == null || displayLimit <= 0) return ordenados;
    return ordenados.slice(0, displayLimit);
  }, [ordenados, displayLimit]);

  useEffect(() => {
    onDisplayChange?.({ rows: ordenados, selectedIds: selectedItems.map(String) });
  }, [ordenados, selectedItems, onDisplayChange]);

  // ‹ › do registro, exportar, imprimir e o rodapé seguem o que a pessoa vê (D-PROD-164).
  const definirOrdemDaLista = React.useContext(OrdemDaListaContext);
  const filtrada = temFiltro || ordenados.length < rows.length;
  const mexida =
    temFiltro ||
    sortConfig.key !== ordemDeAbertura.current.key ||
    sortConfig.direction !== ordemDeAbertura.current.direction;
  useEffect(() => {
    definirOrdemDaLista?.(ordenados, { filtrada, mexida });
  }, [ordenados, filtrada, mexida, definirOrdemDaLista]);

  useEffect(() => {
    onListMetrics?.({
      filtrados: ordenados.length,
      totais: rows.length,
      listados: visibleRows.length,
    });
  }, [ordenados.length, rows.length, visibleRows.length, onListMetrics]);

  const colunasOrdenadas = useMemo(
    () =>
      colunasOrdem
        .map((id) => dataCols.find((c) => c.id === id))
        .filter((c) => c && colunasVisiveis.includes(c.id)),
    [colunasOrdem, colunasVisiveis, dataCols],
  );

  useEffect(() => {
    if (estadoRef) estadoRef.current = { filtros: headerFilters, ordem: sortConfig, colunas: colunasOrdenadas.map((c) => c.id) };
  }, [estadoRef, headerFilters, sortConfig, colunasOrdenadas]);

  const composedRenderCell = useMemo(
    () => composeCadastroBase1RenderCell(dataCols, renderCell),
    [dataCols, renderCell],
  );

  // A coluna que só tem o botão da linha (D-PROD-735) não é dado: fica fora dos filtros.
  const colunasDeDado = useMemo(() => (dataCols.some((c) => c.acao) ? dataCols.filter((c) => !c.acao) : dataCols), [dataCols]);
  const papeis = useMemo(
    () => papeisDasColunasBase1(dataCols, cardsTitleColId, cardsCodeColId),
    [dataCols, cardsTitleColId, cardsCodeColId],
  );
  const colunaAtivo = useMemo(() => dataCols.find((c) => c.cellKind === "ativo-badge" || c.cellKind === "situacao"), [dataCols]);
  const ehInativo = useMemo(() => {
    if (cardsInativo) return cardsInativo;
    if (!colunaAtivo) return undefined;
    const campo = colunaAtivo.statusField ?? colunaAtivo.id;
    if (colunaAtivo.cellKind === "situacao") {
      return (/** @type {object} */ item) => String(readCadastroAtivoValue(item, campo) ?? "").trim().toLowerCase() === "inativo";
    }
    return (/** @type {object} */ item) => !isCadastroAtivo(readCadastroAtivoValue(item, campo));
  }, [cardsInativo, colunaAtivo]);

  const gridColumns = useMemo(
    () =>
      colunasOrdenadas.map((c) => ({
        key: c.id,
        papel: c.id === papeis.titleCol?.id ? "titulo" : c.id === papeis.codeCol?.id ? "codigo" : undefined,
        label: c.label,
        sortable: c.sortable !== false,
        acao: c.acao === true,
        align: c.align,
        // D-PROD-532: número à direita na tabela padrão, como nos cartões (alinhada à direita ou filtro de número).
        numero: c.align === "right" || c.filterKind === "num",
        width: columnWidths[c.id] || c.width,
        text: (r) => textoDoTipoDeCelulaBase1(r, c) ?? getFieldValue(r, c.id),
        render: (r) => {
          const node = composedRenderCell(r, c.id);
          if (node !== undefined && node !== null) return node;
          return getFieldValue(r, c.id) || "–";
        },
      })),
    [colunasOrdenadas, columnWidths, getFieldValue, composedRenderCell, papeis],
  );

  const selectedSet = useMemo(() => new Set(selectedItems.map(String)), [selectedItems]);
  const filteredKeys = useMemo(() => {
    if (referenceHeaders) return new Set(Object.keys(headerFilters));
    return new Set(Object.entries(filtrosColunas).filter(([, v]) => (v || []).length).map(([k]) => k));
  }, [filtrosColunas, headerFilters, referenceHeaders]);

  /**
   * Linhas que passam pela busca e pelos OUTROS filtros: dão as opções e a contagem do filtro de uma coluna — a
   * janela da pílula e a do cabeçalho mostram o mesmo (D-PROD-166).
   * @param {string} colId
   */
  const linhasDoFiltro = (colId) => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((m) => {
      if (q && !(matchesSearch ? matchesSearch(m, q) : defaultMatchesSearch(m, q))) return false;
      return dataCols.every((col) => {
        const filtro = col.id === colId ? null : headerFilters[col.id];
        if (!filtro) return true;
        return casaNoFiltroColuna(filtro, tipoFiltroDaColuna(col.id, col), String(getFieldValue(m, col.id) ?? ""));
      });
    });
  };

  const renderReferenceFilter = (colunaId) => {
    if (!referenceHeaders || menuFiltroAberto !== colunaId) return null;
    const col = dataCols.find((c) => c.id === colunaId);
    const colLabel = col?.label ?? colunaId;
    const valores = linhasDoFiltro(colunaId).map((r) => String(getFieldValue(r, colunaId) ?? ""));
    const ancora = `[data-testid="b1-list"] [data-b1-col-menu="${colunaId}"]`;
    return (
      <CadastroColunaFiltro
        key={colunaId}
        rotulo={colLabel}
        tipo={tipoFiltroDaColuna(colunaId, col)}
        ancora={ancora}
        valores={valores}
        coluna={col}
        totais={rows.length}
        atual={headerFilters[colunaId] ?? null}
        ancoraReserva={filtroPorCampo?.ancora ?? null}
        onAplicar={(f) => {
          setHeaderFilters((p) => {
            const n = { ...p };
            if (f) n[colunaId] = f;
            else delete n[colunaId];
            return n;
          });
          setMenuFiltroAberto(null);
          setFiltroPorCampo(null);
        }}
        onFechar={() => {
          setMenuFiltroAberto(null);
          setFiltroPorCampo(null);
        }}
      />
    );
  };

  const faixaDeFiltrosRapidos = referenceHeaders ? (
    <FiltrosRapidos
      columns={colunasDeDado}
      rows={rows}
      rowsFor={linhasDoFiltro}
      getFieldValue={getFieldValue}
      filters={headerFilters}
      onFilterChange={(colId, filtro) =>
        setHeaderFilters((p) => {
          const n = { ...p };
          if (filtro) n[colId] = filtro;
          else delete n[colId];
          return n;
        })
      }
      onClearFilters={() => setHeaderFilters({})}
      sort={sortConfig}
      onSortChange={(key, dir) => setSortConfig({ key, direction: dir })}
      storageKey={storageKey}
      defaultIds={quickFilterIds}
      mostrados={filtrados.length}
      ordens={quickSortOptions}
      camposDaFaixa={quickFilterFieldOrder}
      menuCelularAberto={menuFiltrosCelular}
      onMenuCelularChange={setMenuFiltrosCelular}
    />
  ) : null;

  const painelFiltroPorCampo =
    referenceHeaders && filtroPorCampo?.aberto ? (
      <FiltroPorCampo
        colunas={colunasOrdenadas.filter((c) => !c.acao)}
        filtros={headerFilters}
        ancora={filtroPorCampo.ancora}
        onEscolher={(colunaId) => {
          setFiltroPorCampo((p) => ({ aberto: false, ancora: p?.ancora ?? null }));
          setMenuFiltroAberto(colunaId);
        }}
        onFechar={() => setFiltroPorCampo(null)}
      />
    ) : null;

  const onSelectClick = (id, mod) => {
    setSelectedItems((prev) => {
      if (mod.shift && lastPick.current) {
        const ids = ordenados.map(idOf);
        const a = ids.indexOf(lastPick.current);
        const b = ids.indexOf(id);
        if (a >= 0 && b >= 0) {
          const [lo, hi] = a < b ? [a, b] : [b, a];
          const n = new Set(mod.ctrl ? prev.map(String) : []);
          for (const x of ids.slice(lo, hi + 1)) n.add(x);
          return [...n];
        }
      }
      lastPick.current = id;
      if (mod.ctrl) {
        const n = new Set(prev.map(String));
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return [...n];
      }
      return prev.length === 1 && String(prev[0]) === id ? [] : [id];
    });
  };

  const onToggle = (id) => {
    lastPick.current = id;
    setSelectedItems((prev) => {
      const n = new Set(prev.map(String));
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return [...n];
    });
  };

  const marcarTodas = (on) => {
    const visibleIds = visibleRows.map((r) => idOf(r));
    setSelectedItems((prev) => {
      const n = new Set(prev.map(String));
      if (on) {
        for (const id of visibleIds) n.add(id);
        return [...n];
      }
      for (const id of visibleIds) n.delete(id);
      return [...n];
    });
  };
  const marcarTodasRef = useRef(marcarTodas);
  marcarTodasRef.current = marcarTodas;
  // Marcar todos vale para a lista inteira: em páginas, o que falta vem antes (D-PROD-874).
  const onToggleAll = (on) => (on && comTodas ? comTodas(() => marcarTodasRef.current(true)) : marcarTodas(on));

  const handleSort = (k) =>
    setSortConfig((p) => ({
      key: k,
      direction: p.key === k && p.direction === "asc" ? "desc" : "asc",
    }));

  const applyVisibleKeys = (keys) => {
    setColunasVisiveis(keys);
  };

  const ocultarColuna = (colKey) => {
    const keys = colunasOrdenadas.map((c) => c.id);
    const idx = keys.indexOf(colKey);
    if (idx < 0) return;
    const visiveis = colunasVisiveis.filter((id) => id !== colKey);
    setColunasVisiveis(visiveis);
    const ajuste = clampColumnPrefsToVisible(
      {
        frozenCount: idx < frozenCount ? frozenCount - 1 : frozenCount,
        autoFitKeys,
      },
      visiveis,
    );
    setFrozenCount(ajuste.frozenCount);
    setAutoFitKeys(ajuste.autoFitKeys);
  };

  const handleColumnResize = (k, w) => {
    const clamped = Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, Math.round(w)));
    setColumnWidths((p) => ({ ...p, [k]: clamped }));
  };

  const handleFreeze = (n) => {
    setFrozenCount(normalizeFrozenCount(n, colunasOrdenadas.length));
  };

  const hasActiveFilter = (id) => (filtrosColunas[id] || []).length > 0;
  // Só a janela de filtro antiga usa estas opções; com os filtros do cabeçalho não há por que montar (D-PROD-701).
  const columnOptions = useMemo(() => {
    const o = {};
    if (referenceHeaders) return o;
    dataCols.forEach((c) => {
      o[c.id] = [...new Set(rows.map((m) => getFieldValue(m, c.id)).filter(Boolean))].sort((a, b) =>
        compararOpcao(String(a), String(b)),
      );
    });
    return o;
  }, [rows, dataCols, getFieldValue, referenceHeaders]);

  const renderFilterPopover = (colunaId) => {
    const options = columnOptions[colunaId] || [];
    const valoresSelecionados =
      filtroTemp.colunaId === colunaId ? filtroTemp.valores : filtrosColunas[colunaId] || [];
    const filtered = options.filter((o) =>
      String(o).toLowerCase().includes(buscaFiltroMenu.toLowerCase()),
    );
    const allSel = filtered.length > 0 && filtered.every((o) => valoresSelecionados.includes(o));
    const colLabel = dataCols.find((c) => c.id === colunaId)?.label ?? colunaId;

    return (
      <Popover
        key={colunaId}
        open={menuFiltroAberto === colunaId}
        onOpenChange={(open) => {
          // Fechar só vale para a janela aberta: o "clique fora" da anterior chega depois que esta abriu.
          if (!open && menuFiltroAberto !== colunaId) return;
          setMenuFiltroAberto((m) => trocaJanela(m, colunaId, open));
          setBuscaFiltroMenu("");
          setFiltroTemp(
            open ? { colunaId, valores: [...(filtrosColunas[colunaId] || [])] } : { colunaId: null, valores: [] },
          );
        }}
      >
        <PopoverTrigger asChild>
          <span className="sr-only">{tn("common.filtro", "Filtro {{colLabel}}", { colLabel })}</span>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          side="bottom"
          sideOffset={4}
          onCloseAutoFocus={focoFicaOndeEsta}
          className="cadastro-b1 w-[310px] p-0 z-[9999] rounded-[10px] border border-[var(--mg-divider)] bg-[var(--mg-bg-card)] shadow-md"
        >
          <div className="mg-b1-col-filter-menu">
            <button
              type="button"
              className="mg-b1-col-filter-action"
              onClick={() => {
                handleSort(colunaId);
                setMenuFiltroAberto(null);
              }}
            >
              <ArrowDownAZ aria-hidden /> {t("common.menorParaMaior", "Menor para Maior")}
            </button>
            <button
              type="button"
              className="mg-b1-col-filter-action"
              onClick={() => {
                setSortConfig({ key: colunaId, direction: "desc" });
                setMenuFiltroAberto(null);
              }}
            >
              <ArrowUpZA aria-hidden /> {t("common.maiorParaMenor", "Maior para Menor")}
            </button>
            <button
              type="button"
              className="mg-b1-col-filter-action"
              disabled={!hasActiveFilter(colunaId)}
              onClick={() => {
                setFiltrosColunas((p) => ({ ...p, [colunaId]: [] }));
                setMenuFiltroAberto(null);
              }}
            >
              <X aria-hidden /> {t("common.limparFiltro2", "Limpar Filtro")}
            </button>
          </div>
          <div className="mg-b1-col-filter-body">
            <input
              type="text"
              value={buscaFiltroMenu}
              onChange={(e) => setBuscaFiltroMenu(e.target.value)}
              placeholder={t("common.pesquisar2", "Pesquisar")}
              className="mg-field h-8 w-full text-xs uppercase"
              aria-label={t("common.pesquisarValoresDe", "Pesquisar valores de {{colLabel}}", { colLabel })}
            />
            <div className="mg-b1-col-filter-list">
              <label className="mg-b1-col-filter-row mg-b1-col-filter-row--header">
                <MgCheck
                  checked={allSel}
                  indeterminate={!allSel && filtered.some((opt) => valoresSelecionados.includes(opt))}
                  onChange={(checked) =>
                    setFiltroTemp((p) => {
                      const rest = p.valores.filter((v) => !filtered.includes(v));
                      return {
                        ...p,
                        valores: checked ? [...new Set([...rest, ...filtered])] : rest,
                      };
                    })
                  }
                />
                <span>{t("common.selecionarTudo", "(Selecionar Tudo)")}</span>
              </label>
              {filtered.map((opt) => (
                <label key={String(opt)} className="mg-b1-col-filter-row">
                  <MgCheck
                    checked={valoresSelecionados.includes(opt)}
                    onChange={(checked) =>
                      setFiltroTemp((p) => ({
                        ...p,
                        valores: checked ? [...p.valores, opt] : p.valores.filter((i) => i !== opt),
                      }))
                    }
                  />
                  <span>{opt}</span>
                </label>
              ))}
            </div>
            <div className="mg-b1-col-filter-footer">
              <button
                type="button"
                className="tb-btn tb-btn-gray h-8 text-xs"
                onClick={() => setMenuFiltroAberto(null)}
              >
                <X className="h-4 w-4" aria-hidden />
                {t("common.cancelar", "Cancelar")}
              </button>
              <button
                type="button"
                className="tb-btn tb-btn-green h-8 text-xs"
                onClick={() => {
                  setFiltrosColunas((p) => ({ ...p, [colunaId]: filtroTemp.valores }));
                  setMenuFiltroAberto(null);
                }}
              >
                <Check className="h-4 w-4" aria-hidden />
                {t("common.ok", "OK")}
              </button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    );
  };

  const ocultasSet = useMemo(
    () => new Set(dataCols.filter((c) => !colunasVisiveis.includes(c.id)).map((c) => c.id)),
    [dataCols, colunasVisiveis],
  );
  const colunasParaDialogo = useMemo(
    () =>
      colunasOrdem
        .map((id) => dataCols.find((c) => c.id === id))
        .filter(Boolean)
        .map((c) => ({ id: c.id, label: c.label })),
    [colunasOrdem, dataCols],
  );

  const restaurarColunas = () => {
    applyVisibleKeys(defaultVisible);
    setColunasOrdem(dataCols.map((c) => c.id));
    setColumnWidths(Object.fromEntries(dataCols.map((c) => [c.id, c.width || 160])));
    setFrozenCount(0);
    setAutoFitKeys(new Set());
  };

  const toggleAutoFit = (colKey) => {
    setAutoFitKeys((prev) => {
      const n = new Set(prev);
      if (n.has(colKey)) n.delete(colKey);
      else n.add(colKey);
      return n;
    });
  };

  if (corpoProprio) {
    return (
      <>
        {faixaDeFiltrosRapidos}
        {isLoading && !visibleRows.length
          ? <div className="cadastro-b1 mg-empty-state" role="status" aria-live="polite">{t("common.carregando", "Carregando…")}</div>
          : corpoProprio({ rows: visibleRows, selected: selectedSet, onToggle })}
        {painelFiltroPorCampo}
      </>
    );
  }

  if (viewMode === "cards") {
    return (
      <>
        <Base1Cards
          rows={visibleRows}
          columns={dataCols}
          fields={cardFieldKeys}
          perRow={cardsPerRow}
          loading={isLoading}
          onOpen={onOpen}
          selected={selectedSet}
          onSelectClick={onSelectClick}
          onToggle={onToggle}
          getFieldValue={getFieldValue}
          renderCell={composedRenderCell}
          rowKey={rowKey}
          titleColId={cardsTitleColId}
          codeColId={cardsCodeColId}
          isInactive={ehInativo}
          emptyText={emptyText}
          onClearFilters={Object.keys(headerFilters).length > 0 ? () => setHeaderFilters({}) : undefined}
          renderAcoesDaLinha={renderAcoesDaLinha}
          avatar={cardsAvatar}
          subtitle={cardsSubtitle}
          corpo={cardsBody}
          separador={cardsSeparador}
          nota={cardsNota}
        />
        {referenceHeaders
          ? dataCols.map((c) => renderReferenceFilter(c.id))
          : dataCols.map((c) => renderFilterPopover(c.id))}
        {painelFiltroPorCampo}
        {faixaDeFiltrosRapidos}
      </>
    );
  }

  return (
    <>
      {faixaDeFiltrosRapidos}
      <Base1Grid
        referenceHeaders={referenceHeaders}
        referenceExtendedColumnMenu={referenceHeaders}
        columns={gridColumns}
        rows={visibleRows}
        loading={isLoading}
        sort={{ key: sortConfig.key, dir: sortConfig.direction === "desc" ? "desc" : "asc" }}
        onSort={handleSort}
        selected={selectedSet}
        onSelectClick={onSelectClick}
        onToggle={onToggle}
        onToggleAll={onToggleAll}
        onOpen={onOpen}
        frozen={frozenCount}
        onFreeze={handleFreeze}
        onHide={ocultarColuna}
        onResize={handleColumnResize}
        onAutoFit={toggleAutoFit}
        colunaSelecao={colunaSelecao}
        selecaoSticky={selecaoSticky}
        renderAcoesDaLinha={renderAcoesDaLinha}
        renderDetalheDaLinha={renderDetalheDaLinha}
        autoFitKeys={autoFitKeys}
        onFilter={(k) => setMenuFiltroAberto(k)}
        onClearFilter={(k) => {
          if (referenceHeaders) {
            setHeaderFilters((p) => {
              if (!(k in p)) return p;
              const n = { ...p };
              delete n[k];
              return n;
            });
            return;
          }
          setFiltrosColunas((p) => {
            if (!(k in p)) return p;
            const n = { ...p };
            delete n[k];
            return n;
          });
        }}
        filteredKeys={filteredKeys}
        emptyText={emptyText}
        rowKey={rowKey ? (r) => rowKey(r) : undefined}
        footer={typeof gridFooter === "function" ? gridFooter(colunasOrdenadas.map((c) => c.id)) : gridFooter}
      />
      {referenceHeaders
        ? dataCols.map((c) => renderReferenceFilter(c.id))
        : dataCols.map((c) => renderFilterPopover(c.id))}
      {painelFiltroPorCampo}
      {setShowConfigColunas && referenceHeaders ? (
        <ConfiguracaoColunasB1Dialog
          open={showConfigColunas}
          onFechar={() => setShowConfigColunas(false)}
          titulo={t("common.colunasDaTabela", "Colunas da tabela")}
          colunas={colunasParaDialogo}
          ocultas={ocultasSet}
          onAplicar={(visiveis, ordemCompleta) => {
            setColunasVisiveis(visiveis);
            setColunasOrdem(ordemCompleta);
            const ajuste = clampColumnPrefsToVisible({ frozenCount, autoFitKeys }, visiveis);
            setFrozenCount(ajuste.frozenCount);
            setAutoFitKeys(ajuste.autoFitKeys);
          }}
          onRestaurar={restaurarColunas}
        />
      ) : null}
    </>
  );
}
