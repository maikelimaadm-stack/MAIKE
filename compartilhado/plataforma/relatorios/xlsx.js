/**
 * Relatório — a planilha XLSX: as partes do arquivo em texto; quem chama junta e comprime.
 *
 * Texto vai sempre como texto (`inlineStr`): nada do que foi cadastrado vira fórmula. Número vai como número, menos quando
 * tem mais algarismos do que a planilha guarda (15): aí vai como texto, para não perder nenhum.
 */
const ALGARISMOS = 15;
const DIA_MS = 86_400_000;
/** O dia zero do calendário das planilhas, já descontado o 29/02/1900 que nunca existiu. */
const DIA_ZERO = Date.UTC(1899, 11, 30);
const PRIMEIRO_DIA = 61;
const CASAS = 6;
/** Letras que cabem numa célula. */
const LETRAS = 32_767;
const LARGURA = Object.freeze({ minima: 9, maxima: 48, linhas: 200 });

/** Sem os caracteres que o XML não aceita (controle, meio emoji). */
const PROIBIDOS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const xml = (/** @type {string} */ v) => v.replace(PROIBIDOS, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const letras = (/** @type {number} */ n) => { let s = ''; for (let x = n + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s; return s; };
const CABECA = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const PLANILHA = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const PACOTE = 'http://schemas.openxmlformats.org/package/2006';
const DOCUMENTO = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Estilos: cada formato em claro e em negrito. 0 = texto, 1 = data, 2… = número com 0 a 6 casas. */
const FORMATOS = ['<numFmt numFmtId="164" formatCode="#,##0"/>', ...Array.from({ length: CASAS }, (_, i) => `<numFmt numFmtId="${165 + i}" formatCode="#,##0.${'0'.repeat(i + 1)}"/>`)];
const IDS = [0, 14, ...Array.from({ length: CASAS + 1 }, (_, i) => 164 + i)];
const estilo = (/** @type {number} */ qual, /** @type {boolean} */ negrito) => qual + (negrito ? IDS.length : 0);
const ESTILOS = `${CABECA}<styleSheet xmlns="${PLANILHA}"><numFmts count="${FORMATOS.length}">${FORMATOS.join('')}</numFmts>`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + `<cellXfs count="${IDS.length * 2}">${[0, 1].map((fonte) => IDS.map((id) => `<xf numFmtId="${id}" fontId="${fonte}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`).join('')).join('')}</cellXfs>`
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** @param {import('./tabela.js').Celula} c @param {string} onde @param {boolean} negrito */
const celula = (c, onde, negrito) => {
  if (!c) return '';
  const texto = (/** @type {string} */ v) => `<c r="${onde}" s="${estilo(0, negrito)}" t="inlineStr"><is><t xml:space="preserve">${xml(v.slice(0, LETRAS))}</t></is></c>`;
  if (c.t === 's') return texto(c.v);
  if (c.t === 'd') {
    const serial = (Date.parse(`${c.v}T00:00:00Z`) - DIA_ZERO) / DIA_MS;
    return serial >= PRIMEIRO_DIA ? `<c r="${onde}" s="${estilo(1, negrito)}"><v>${serial}</v></c>` : texto(c.v);
  }
  if (c.v.replace(/^-?0*\.?0*|\./g, '').length > ALGARISMOS) return texto(c.v);
  return `<c r="${onde}" s="${estilo(2 + Math.min(c.casas, CASAS), negrito)}"><v>${c.v}</v></c>`;
};

/** @param {import('./tabela.js').Tabela} t */
const folha = ({ cabecalho, linhas }) => {
  const larguras = cabecalho.map((nome, i) => {
    const maior = linhas.slice(0, LARGURA.linhas).reduce((m, l) => Math.max(m, l.celulas[i]?.v.length ?? 0), nome.length);
    return Math.min(LARGURA.maxima, Math.max(LARGURA.minima, maior + 3));
  });
  const linha = (/** @type {import('./tabela.js').Celula[]} */ celulas, /** @type {number} */ n, /** @type {boolean} */ negrito) => `<row r="${n}">${celulas.map((c, i) => celula(c, `${letras(i)}${n}`, negrito)).join('')}</row>`;
  return `${CABECA}<worksheet xmlns="${PLANILHA}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${larguras.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${linha(cabecalho.map((v) => ({ t: 's', v })), 1, true)}${linhas.map((l, i) => linha(l.celulas, i + 2, l.destaque)).join('')}</sheetData></worksheet>`;
};

/**
 * As partes do arquivo, na ordem em que entram.
 * @param {Array<{ nome: string, tabela: import('./tabela.js').Tabela }>} abas @returns {Array<{ nome: string, conteudo: string }>}
 */
export const partesDoXlsx = (abas) => [
  {
    nome: '[Content_Types].xml',
    conteudo: `${CABECA}<Types xmlns="${PACOTE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + `${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
  },
  { nome: '_rels/.rels', conteudo: `${CABECA}<Relationships xmlns="${PACOTE}/relationships"><Relationship Id="rId1" Type="${DOCUMENTO}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
  { nome: 'xl/workbook.xml', conteudo: `${CABECA}<workbook xmlns="${PLANILHA}" xmlns:r="${DOCUMENTO}"><sheets>${abas.map((a, i) => `<sheet name="${xml(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
  { nome: 'xl/_rels/workbook.xml.rels', conteudo: `${CABECA}<Relationships xmlns="${PACOTE}/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${DOCUMENTO}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="${DOCUMENTO}/styles" Target="styles.xml"/></Relationships>` },
  { nome: 'xl/styles.xml', conteudo: ESTILOS },
  ...abas.map((a, i) => ({ nome: `xl/worksheets/sheet${i + 1}.xml`, conteudo: folha(a.tabela) })),
];
