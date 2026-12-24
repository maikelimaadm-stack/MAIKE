/**
 * Preferências de coluna Base1 no `localStorage` — paridade com `normalizeListPreferences`
 * (CONTROLE-DE-ESTOQUE / `packages/shared/src/preferences.ts`, decisões 355–356).
 *
 * Chave unificada: `{storageKey}_prefs` (JSON versionado).
 * Chaves legadas (`_largura`, `_ordem`, `_visiveis`, `_congeladas`, `_autofit`) são lidas na migração
 * e regravadas ao persistir para compatibilidade com builds anteriores.
 */

export const CADASTRO_B1_COLUMN_PREFS_VERSION = 1;

export const MIN_COL_WIDTH = 48;
export const MAX_COL_WIDTH = 1200;
const MAX_FROZEN = 30;

/**
 * @param {unknown} raw
 * @param {string[]} knownIds
 */
function normalizeIdList(raw, knownIds) {
  const known = new Set(knownIds);
  if (!Array.isArray(raw)) return undefined;
  const out = [];
  for (const x of raw) {
    if (typeof x !== "string" || !x || !known.has(x) || out.includes(x)) continue;
    out.push(x);
    if (out.length >= 200) break;
  }
  return out.length ? out : undefined;
}

/**
 * @param {Record<string, number>} defaults
 * @param {unknown} raw
 * @param {string[]} knownIds
 */
export function normalizeColumnWidths(defaults, raw, knownIds) {
  const known = new Set(knownIds);
  const out = { ...defaults };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!known.has(k) || typeof v !== "number" || !Number.isFinite(v)) continue;
    // A coluna em que ninguém mexeu volta com a largura dela, também a quebrada: arredondar mudaria a tabela na segunda vez.
    const w = v === defaults[k] ? v : Math.round(v);
    if (w >= MIN_COL_WIDTH && w <= MAX_COL_WIDTH) out[k] = w;
  }
  return out;
}

/**
 * @param {string[]} knownIds ordem canônica das colunas
 * @param {unknown} raw
 */
export function normalizeColumnOrder(knownIds, raw) {
  const ordered = normalizeIdList(raw, knownIds);
  if (!ordered?.length) return [...knownIds];
  const rest = knownIds.filter((id) => !ordered.includes(id));
  return [...ordered, ...rest];
}

/**
 * @param {string[]} defaultVisible
 * @param {unknown} raw
 * @param {string[]} knownIds
 */
export function normalizeVisibleColumns(defaultVisible, raw, knownIds) {
  const vis = normalizeIdList(raw, knownIds);
  if (vis?.length) return vis;
  const def = normalizeIdList(defaultVisible, knownIds);
  return def?.length ? def : knownIds;
}

/**
 * @param {unknown} raw
 * @param {number} columnCount
 */
export function normalizeFrozenCount(raw, columnCount) {
  const n = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_FROZEN, columnCount, Math.round(n));
}

/**
 * @param {unknown} raw
 * @param {string[]} knownIds
 */
export function normalizeAutoFitKeys(raw, knownIds) {
  const list = normalizeIdList(raw, knownIds);
  return new Set(list ?? []);
}

/**
 * Após mudar colunas visíveis (diálogo ou ocultar) — paridade CDE `onApply` / `ColunasDosItens`.
 *
 * @param {{ frozenCount: number; autoFitKeys: Set<string> }} state
 * @param {string[]} visiveis ids visíveis após aplicar
 */
export function clampColumnPrefsToVisible(state, visiveis) {
  const visSet = new Set(visiveis);
  return {
    frozenCount: normalizeFrozenCount(state.frozenCount, visiveis.length),
    autoFitKeys: new Set([...state.autoFitKeys].filter((k) => visSet.has(k))),
  };
}

function readJson(key) {
  try {
    const s = localStorage.getItem(key);
    if (!s) return null;
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/**
 * D-PROD-749: a coluna de um campo criado no MAK Studio (`aMais`) que este aparelho ainda não conhecia entra à vista, no
 * fim; as que já vêm no sistema seguem só o que a pessoa escolheu.
 * @param {string[]} visiveis @param {Array<{ id: string; default?: boolean; aMais?: boolean }>} dataCols @param {unknown} conhecidas
 */
const comAsNovas = (visiveis, dataCols, conhecidas) => {
  const ja = new Set(Array.isArray(conhecidas) ? conhecidas : []);
  return [...visiveis, ...dataCols.filter((c) => c.aMais && c.default !== false && !ja.has(c.id) && !visiveis.includes(c.id)).map((c) => c.id)];
};

/**
 * @param {string} storageKey
 * @param {Array<{ id: string; width?: number; default?: boolean; aMais?: boolean }>} dataCols
 */
export function loadCadastroBase1ColumnPrefs(storageKey, dataCols) {
  const knownIds = dataCols.map((c) => c.id);
  const defaults = Object.fromEntries(dataCols.map((c) => [c.id, c.width || 160]));
  const defaultVisible = dataCols.filter((c) => c.default !== false).map((c) => c.id);

  const unified = readJson(`${storageKey}_prefs`);
  if (unified && typeof unified === "object" && unified.version === CADASTRO_B1_COLUMN_PREFS_VERSION) {
    const cols = unified.columns && typeof unified.columns === "object" ? unified.columns : {};
    const colunasVisiveis = comAsNovas(normalizeVisibleColumns(defaultVisible, cols.visible, knownIds), dataCols, cols.aMais);
    const autoFitKeys = normalizeAutoFitKeys(cols.autoFit ?? unified.autoFit, knownIds);
    const frozenCount = normalizeFrozenCount(cols.frozen, colunasVisiveis.length);
    return {
      columnWidths: normalizeColumnWidths(defaults, cols.widths, knownIds),
      colunasOrdem: normalizeColumnOrder(knownIds, cols.order),
      colunasVisiveis,
      frozenCount,
      autoFitKeys: new Set([...autoFitKeys].filter((k) => colunasVisiveis.includes(k))),
    };
  }

  const legacyWidths = readJson(`${storageKey}_largura`);
  const legacyOrder = readJson(`${storageKey}_ordem`);
  const legacyVisible = readJson(`${storageKey}_visiveis`);
  const legacyFrozen = localStorage.getItem(`${storageKey}_congeladas`);
  const legacyAutoFit = readJson(`${storageKey}_autofit`);

  const colunasVisiveis = comAsNovas(normalizeVisibleColumns(defaultVisible, legacyVisible, knownIds), dataCols, null);
  const autoFitKeys = normalizeAutoFitKeys(legacyAutoFit, knownIds);
  return {
    columnWidths: normalizeColumnWidths(defaults, legacyWidths, knownIds),
    colunasOrdem: normalizeColumnOrder(knownIds, legacyOrder),
    colunasVisiveis,
    frozenCount: normalizeFrozenCount(legacyFrozen, colunasVisiveis.length),
    autoFitKeys: new Set([...autoFitKeys].filter((k) => colunasVisiveis.includes(k))),
  };
}

/**
 * @param {string} storageKey
 * @param {{
 *   columnWidths: Record<string, number>;
 *   colunasOrdem: string[];
 *   colunasVisiveis: string[];
 *   frozenCount: number;
 *   autoFitKeys: Set<string>;
 *   aMais?: string[];
 * }} state `aMais`: as colunas de campos criados que existem agora
 */
export function persistCadastroBase1ColumnPrefs(storageKey, state) {
  const { columnWidths, colunasOrdem, colunasVisiveis, frozenCount, autoFitKeys, aMais = [] } = state;
  const autoFitArr = [...autoFitKeys];

  const unified = {
    version: CADASTRO_B1_COLUMN_PREFS_VERSION,
    columns: {
      widths: columnWidths,
      order: colunasOrdem,
      visible: colunasVisiveis,
      frozen: frozenCount,
      autoFit: autoFitArr,
      ...(aMais.length ? { aMais } : {}),
    },
  };
  localStorage.setItem(`${storageKey}_prefs`, JSON.stringify(unified));

  localStorage.setItem(`${storageKey}_largura`, JSON.stringify(columnWidths));
  localStorage.setItem(`${storageKey}_ordem`, JSON.stringify(colunasOrdem));
  localStorage.setItem(`${storageKey}_visiveis`, JSON.stringify(colunasVisiveis));
  localStorage.setItem(`${storageKey}_congeladas`, String(frozenCount));
  localStorage.setItem(`${storageKey}_autofit`, JSON.stringify(autoFitArr));
}
