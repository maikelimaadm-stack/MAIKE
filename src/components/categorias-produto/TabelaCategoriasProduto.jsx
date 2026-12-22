import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import {
  CADASTRO_BASE1_CELL_KIND,
  composeCadastroBase1RenderCell,
} from "@/components/cadastro/base1/cadastroBase1CellKind";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import { t } from "@/lib/i18n";

export const CATEGORIAS_PRODUTO_COLUNAS = [
  { id: "numero", label: "Nº", default: true, sortable: true, width: 60 },
  { id: "nome", get label() { return t("common.nome", "Nome"); }, default: true, sortable: true, width: 280 },
  {
    id: "ativo",
    get label() { return t("common.ativo", "Ativo"); },
    default: true,
    sortable: true,
    align: "center",
    width: 80,
    cellKind: CADASTRO_BASE1_CELL_KIND.ATIVO_BADGE,
  },
  { id: "descricao", get label() { return t("inventory.descricao", "Descrição"); }, default: false, sortable: false, width: 220 },
];

const categoriaCombinaBuscaExport = (categoria, query) => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [categoria.nome, categoria.descricao].filter(Boolean).join(" ").toLowerCase();
  return hay.includes(q);
};

/** Linhas achatadas em ordem hierárquica (todos os nós expandidos) — export e numeração. */
export function flattenHierarchyOrdered(items) {
  const { roots, indice } = buildHierarchy(items || []);
  const expanded = /** @type {Record<string, boolean>} */ ({});
  for (const id of indice.keys()) expanded[id] = true;
  return flattenVisible(roots, expanded, { indice });
}

/** Navegação registro / duplicar: só matches reais, nunca ancestrais estruturais. */
export function filterCategoriasRecordNavRows(items, { appliedSearch, searchPickId }) {
  if (searchPickId) return (items || []).filter((c) => String(c.id) === String(searchPickId));
  const q = appliedSearch.trim().toLowerCase();
  if (!q) return items || [];
  return (items || []).filter((c) => categoriaCombinaBuscaExport(c, q));
}

/** Export CSV: ordem hierárquica, respeitando filtro (sem ancestrais extras). */
export function prepareCategoriasExportRows(items, { appliedSearch, searchPickId }) {
  const ordered = flattenHierarchyOrdered(items);
  if (searchPickId) {
    return ordered.filter((n) => String(n.id) === String(searchPickId));
  }
  const q = appliedSearch.trim().toLowerCase();
  if (!q) return ordered;
  const matchIds = new Set(
    (items || []).filter((c) => categoriaCombinaBuscaExport(c, q)).map((c) => c.id),
  );
  return ordered.filter((n) => matchIds.has(n.id));
}

/**
 * Projeção pura das linhas da grade: hierarquia + expand + busca/reveal.
 * A busca expande ancestrais dos matches; não filtra linhas (evita double-filter na grade).
 *
 * @param {object[]} categorias
 * @param {{
 *   expanded?: Record<string, boolean>,
 *   appliedSearch?: string,
 *   searchPickId?: string|null,
 *   revealRowIds?: string[],
 * }} opcoes
 */
export function projectCategoriasGradeRows(categorias, opcoes = {}) {
  const {
    expanded = {},
    appliedSearch = "",
    searchPickId = null,
    revealRowIds = [],
  } = opcoes;
  const { roots, indice } = buildHierarchy(categorias || []);
  const revealIds = new Set(revealRowIds);
  if (searchPickId) revealIds.add(searchPickId);
  const searchQuery = searchPickId ? "" : appliedSearch;
  return flattenVisible(roots, expanded, { indice, searchQuery, revealIds });
}

/** Rodapé: totais = tenant; filtrados = matches; listados = nós renderizados na árvore. */
export function getCategoriasListFooterMetrics(
  items,
  { appliedSearch, searchPickId, matchCount, revealRowId },
) {
  const totais = (items || []).length;
  const filtrados = matchCount;
  const listados = projectCategoriasGradeRows(items, {
    appliedSearch,
    searchPickId,
    revealRowIds: revealRowId ? [revealRowId] : [],
  }).length;
  return { listados, filtrados, totais };
}

/** @param {Map<string, { categoria_pai_id?: string | null }>} indice */
const paiEhDescendenteDe = (indice, ancestralId, nodeId, visitados = new Set()) => {
  if (!nodeId) return false;
  if (nodeId === ancestralId) return true;
  if (visitados.has(nodeId)) return false;
  visitados.add(nodeId);
  const registro = indice.get(nodeId);
  if (!registro?.categoria_pai_id) return false;
  return paiEhDescendenteDe(indice, ancestralId, registro.categoria_pai_id, visitados);
};

export function buildHierarchy(items) {
  const map = {};
  const indice = new Map();
  const roots = [];
  const ordenados = [...items].sort((a, b) => String(a.id).localeCompare(String(b.id)));

  ordenados.forEach((g) => {
    map[g.id] = { ...g, children: [], _hierarquiaAnomala: false };
    indice.set(g.id, g);
  });

  ordenados.forEach((g) => {
    const node = map[g.id];
    const paiId = g.categoria_pai_id;
    if (!paiId || paiId === g.id || !map[paiId]) {
      roots.push(node);
      if (paiId && paiId !== g.id && !map[paiId]) node._hierarquiaAnomala = true;
      return;
    }
    if (paiEhDescendenteDe(indice, g.id, paiId)) {
      node._hierarquiaAnomala = true;
      roots.push(node);
      return;
    }
    map[paiId].children.push(node);
  });

  const sortFn = (a, b) => (a.ordem ?? 999) - (b.ordem ?? 999);
  let counter = 0;
  const assignCodes = (nodes, depth = 0, visitados = new Set()) => {
    nodes.sort(sortFn);
    nodes.forEach((node) => {
      if (visitados.has(node.id)) return;
      visitados.add(node.id);
      counter += 1;
      node._numero = String(counter);
      node._depth = depth;
      if (node.children.length) assignCodes(node.children, depth + 1, visitados);
    });
  };
  assignCodes(roots);
  return { roots, indice };
}

/** @param {Map<string, { categoria_pai_id?: string | null }>} indice @param {string} nodeId */
export function idsAncestraisDe(indice, nodeId) {
  /** @type {string[]} */
  const ancestrais = [];
  let atual = indice.get(nodeId);
  while (atual?.categoria_pai_id) {
    ancestrais.push(atual.categoria_pai_id);
    atual = indice.get(atual.categoria_pai_id);
  }
  return ancestrais;
};

const categoriaCombinaBusca = (categoria, query) => {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  const hay = [categoria.nome, categoria.descricao].filter(Boolean).join(" ").toLowerCase();
  return hay.includes(q);
};

/**
 * @param {Array<object>} nodes
 * @param {Record<string, boolean>} expanded
 * @param {{ searchQuery?: string, indice?: Map<string, object>, revealIds?: Set<string> }} [opcoes]
 */
export function flattenVisible(nodes, expanded, opcoes = {}) {
  const { searchQuery = "", indice, revealIds = new Set() } = opcoes;
  const expandedEfetivo = { ...expanded };

  if (indice) {
    for (const id of revealIds) {
      for (const ancestralId of idsAncestraisDe(indice, id)) {
        expandedEfetivo[ancestralId] = true;
      }
    }
    if (searchQuery.trim()) {
      for (const [id, cat] of indice) {
        if (categoriaCombinaBusca(cat, searchQuery)) {
          for (const ancestralId of idsAncestraisDe(indice, id)) {
            expandedEfetivo[ancestralId] = true;
          }
        }
      }
    }
  }

  const result = [];
  const walk = (list) => {
    list.forEach((node) => {
      result.push(node);
      if (node.children?.length && expandedEfetivo[node.id]) walk(node.children);
    });
  };
  walk(nodes);
  return result;
}

export function getCategoriaProdutoFieldValue(item, colunaId) {
  if (colunaId === "numero") return item._numero || "";
  if (colunaId === "nome") return item.nome || "";
  if (colunaId === "ativo") return getCadastroAtivoFieldValue(item, "ativo");
  if (colunaId === "descricao") return item.descricao || "";
  return "";
}

export default function TabelaCategoriasProduto(props) {
  const [expanded, setExpanded] = useState(/** @type {Record<string, boolean>} */ ({}));
  const { indice } = useMemo(() => buildHierarchy(props.categorias || []), [props.categorias]);

  useEffect(() => {
    if (!props.revealCategoriaId || !indice.has(props.revealCategoriaId)) return;
    const ancestrais = idsAncestraisDe(indice, props.revealCategoriaId);
    if (!ancestrais.length) return;
    setExpanded((prev) => {
      const proximo = { ...prev };
      for (const id of ancestrais) proximo[id] = true;
      return proximo;
    });
  }, [props.revealCategoriaId, indice]);

  // D-PROD-567: nos cartões (o padrão no celular) não há o botão de abrir: todas as subcategorias aparecem, na ordem
  // da árvore, cada uma logo depois da sua categoria-mãe. Na tabela continua o abrir/fechar.
  const emCartoes = props.viewMode === "cards";
  const tudoAberto = useMemo(() => {
    /** @type {Record<string, boolean>} */
    const todos = {};
    for (const id of indice.keys()) todos[id] = true;
    return todos;
  }, [indice]);
  const flatRows = useMemo(
    () =>
      projectCategoriasGradeRows(props.categorias || [], {
        expanded: emCartoes ? tudoAberto : expanded,
        appliedSearch: props.searchQuery ?? "",
        searchPickId: props.searchPickId ?? null,
        revealRowIds: props.revealCategoriaId ? [props.revealCategoriaId] : [],
      }),
    [props.categorias, emCartoes, tudoAberto, expanded, props.searchQuery, props.searchPickId, props.revealCategoriaId],
  );

  const toggleExpand = (id) => setExpanded((p) => ({ ...p, [id]: !p[id] }));

  useEffect(() => {
    props.onListMetrics?.({ listados: flatRows.length });
  }, [flatRows.length, props.onListMetrics]);

  const renderCellCustom = (item, colunaId) => {
    if (colunaId === "numero") return <span className="font-mono">{item._numero || "–"}</span>;
    if (colunaId === "nome") {
      const hasChildren = (item.children?.length || 0) > 0;
      const isExp = expanded[item.id];
      const destacar = props.revealCategoriaId && item.id === props.revealCategoriaId;
      return (
        <div className="flex items-center" style={{ paddingLeft: `${(item._depth || 0) * 16}px` }}>
          {hasChildren ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(item.id);
              }}
              aria-label={isExp ? t("inventory.esconderSubcategorias", "Esconder subcategorias") : t("inventory.mostrarSubcategorias", "Mostrar subcategorias")}
              aria-expanded={Boolean(isExp)}
              // D-PROD-568: alvo de 44 pt (as margens negativas não crescem a linha da tabela) e cores pelos tokens.
              className="-my-2.5 -ml-3 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ds-texto-2)] hover:bg-[var(--ds-superficie-2)]"
            >
              {isExp ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
            </button>
          ) : (
            <span className="w-8 shrink-0" />
          )}
          <span
            className={`uppercase ${item.ativo === false ? "text-[var(--ds-texto-3)] line-through" : ""} ${!item.categoria_pai_id || item._hierarquiaAnomala ? "font-semibold" : ""} ${destacar ? "rounded px-0.5 ring-2 ring-[var(--ds-acento)]" : ""}`}
            title={item._hierarquiaAnomala ? t("inventory.hierarquiaInconsistenteExibidoComoRaiz", "Hierarquia inconsistente — exibido como raiz") : undefined}
          >
            {item.nome || "–"}
          </span>
        </div>
      );
    }
    if (colunaId === "descricao") return item.descricao || "–";
    return "–";
  };

  const renderCell = composeCadastroBase1RenderCell(CATEGORIAS_PRODUTO_COLUNAS, renderCellCustom);

  /**
   * D-PROD-568 — o cartão da categoria (cartões, o padrão no celular): a subcategoria entra com recuo (16 px por nível)
   * logo abaixo da mãe, para a árvore se ler na lista; embaixo, o número e a descrição. Cores pelos tokens.
   * @param {any} item
   */
  const corpoDoCartao = (item) => {
    const inativa = item.ativo === false;
    const detalhe = [item._numero ? `Nº ${item._numero}` : "", item.descricao || ""].filter(Boolean).join(" · ");
    return (
      <div className="flex min-w-0 flex-col gap-0.5" style={{ paddingLeft: `${(item._depth || 0) * 16}px` }} data-testid="categoria-cartao" data-nivel={item._depth || 0}>
        <span className="ds-linha__titulo">
          <span className={`ds-linha__nome${inativa ? " is-inativo line-through" : ""}${item._depth ? "" : " font-semibold"}`}>{item.nome || "–"}</span>
          {inativa ? <span className="b1-tag-inativo">{t("common.inativo", "Inativo")}</span> : null}
        </span>
        {detalhe ? <span className="ds-linha__detalhe">{detalhe}</span> : null}
      </div>
    );
  };

  return (
    <CadastroBase1Grade
      rows={flatRows}
      columns={CATEGORIAS_PRODUTO_COLUNAS}
      storageKey="colunas_categorias_produto"
      droppableId="colunas-categorias-produto"
      getFieldValue={getCategoriaProdutoFieldValue}
      renderCell={renderCell}
      defaultSortKey="numero"
      emptyText={t("inventory.nenhumaCategoriaEncontrada", "Nenhuma categoria encontrada")}
      isLoading={props.isLoading}
      onOpen={props.onEdit}
      showConfigColunas={props.showConfigColunas}
      setShowConfigColunas={props.setShowConfigColunas}
      resetFiltersKey={props.resetFiltersKey}
      onSelectionChange={props.onSelectionChange}
      onFiltersActiveChange={props.onFiltersActiveChange}
      viewMode={props.viewMode}
      cardFields={props.cardFields}
      cardsPerRow={props.cardsPerRow}
      cardsBody={emCartoes ? corpoDoCartao : undefined}
      cardsTitleColId="nome"
      cardsCodeColId="numero"
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
      rowKey={(row) => row.id}
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
    />
  );
}
