/** O que a planilha leria como fórmula. O Base1 não importa de fora dele: a regra é a mesma do arquivo dos relatórios. */
const PERIGO = /^[\s\u00a0\ufeff]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/;
/** Número negativo, variação com sinal e o traço de vazio começam como fórmula e não são: ficam como estão, para a planilha os ler. */
const NAO_E_FORMULA = /^(-+|-[\s\u00a0]*(?:[A-Za-z]{0,3}\p{Sc}[\s\u00a0]*|[A-Za-z]{1,3}\.?[\s\u00a0]+)?\d[\d.,\s\u00a0]*(?:[%°\p{L}²³/]{0,12})?|\+\d[\d.,]*%)$/u;
/** O texto que a planilha leria como fórmula (nome cadastrado como `=...`) vai com apóstrofo. @param {unknown} v */
const celulaSegura = (v) => { const s = String(v ?? ""); return PERIGO.test(s) && !NAO_E_FORMULA.test(s) ? `'${s}` : s; };

const SAFE_CSV_BASENAME = (name) =>
  String(name ?? "export")
    .replace(/[/\\?%*:|"<>]/g, "_")
    .replace(/\.\./g, "_")
    .trim()
    .slice(0, 180) || "export";

/**
 * Exporta CSV (;) a partir de colunas de cadastro Base1.
 * @param {string} filename
 * @param {Array<{ id: string; label: string }>} columns
 * @param {object[]} rows
 * @param {(item: object, colId: string) => string} getFieldValue
 */
export function exportCadastroCsv(filename, columns, rows, getFieldValue) {
  const esc = (s) => `"${celulaSegura(s).replace(/"/g, '""')}"`;
  const cols = columns.filter((c) => c.id !== "selecao" && c.id !== "acoes");
  const lines = [
    cols.map((c) => esc(c.label)).join(";"),
    ...rows.map((r) => cols.map((c) => esc(getFieldValue(r, c.id))).join(";")),
  ];
  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  const base = SAFE_CSV_BASENAME(filename.replace(/\.csv$/i, ""));
  a.href = URL.createObjectURL(blob);
  a.download = `${base}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
