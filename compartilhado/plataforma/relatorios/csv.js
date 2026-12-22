/**
 * Relatório — CSV para abrir em planilha: separador e vírgula do idioma da fazenda, com a marca de UTF-8 no começo.
 *
 * Texto que uma planilha leria como fórmula (sinal de igual, mais, menos ou arroba, tabulação ou quebra no começo) sai com um apóstrofo na frente: um nome
 * cadastrado como `=HYPERLINK(...)` nunca roda no computador de quem abre. Número sai como número.
 */
const PERIGO = /^[\s\u00a0\ufeff]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/;
/** @param {string} v */
export const semFormula = (v) => (PERIGO.test(v) ? `'${v}` : v);

/** O separador de decimal do idioma. @param {string} locale */
const decimalDo = (locale) => new Intl.NumberFormat(locale, { numberingSystem: 'latn' }).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.';

/** @param {import('./tabela.js').Tabela} tabela @param {{ locale: string }} o @returns {string} */
export const escreverCsv = ({ cabecalho, linhas }, { locale }) => {
  const virgula = decimalDo(locale);
  const separador = virgula === ',' ? ';' : ',';
  const dia = new Intl.DateTimeFormat(locale, { numberingSystem: 'latn', calendar: 'gregory', timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
  const campo = (/** @type {string} */ v) => (/["\r\n]/.test(v) || v.includes(separador) ? `"${v.replaceAll('"', '""')}"` : v);
  const celula = (/** @type {import('./tabela.js').Celula} */ c) => {
    if (!c) return '';
    if (c.t === 'n') return c.v.replace('.', virgula);
    return campo(c.t === 'd' ? dia.format(new Date(`${c.v}T00:00:00Z`)) : semFormula(c.v));
  };
  const saida = [cabecalho.map((t) => campo(semFormula(t))), ...linhas.map((l) => l.celulas.map(celula))];
  return `\ufeff${saida.map((l) => l.join(separador)).join('\r\n')}\r\n`;
};
