/** Monta planilhas XLSX pequenas em memória para os testes do importador. Nenhum dado real. */
import zlib from 'node:zlib';

/** @param {Array<{ nome: string, dados: string|Buffer, metodo?: number, marcas?: number, cheia?: number, crc?: number }>} partes */
export const montarZip = (partes) => {
  const locais = [];
  const indice = [];
  let onde = 0;
  for (const p of partes) {
    const cru = Buffer.from(p.dados);
    const metodo = p.metodo ?? 8;
    const dados = metodo === 8 ? zlib.deflateRawSync(cru) : cru;
    const nome = Buffer.from(p.nome);
    const crc = p.crc ?? zlib.crc32(cru);
    const cheia = p.cheia ?? cru.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(p.marcas ?? 0, 6); local.writeUInt16LE(metodo, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(dados.length, 18); local.writeUInt32LE(cheia, 22); local.writeUInt16LE(nome.length, 26);
    const i = Buffer.alloc(46);
    i.writeUInt32LE(0x02014b50, 0); i.writeUInt16LE(20, 4); i.writeUInt16LE(20, 6); i.writeUInt16LE(p.marcas ?? 0, 8); i.writeUInt16LE(metodo, 10);
    i.writeUInt32LE(crc, 16); i.writeUInt32LE(dados.length, 20); i.writeUInt32LE(cheia, 24); i.writeUInt16LE(nome.length, 28); i.writeUInt32LE(onde, 42);
    locais.push(local, nome, dados);
    indice.push(i, nome);
    onde += 30 + nome.length + dados.length;
  }
  const cd = Buffer.concat(indice);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(partes.length, 8); fim.writeUInt16LE(partes.length, 10); fim.writeUInt32LE(cd.length, 12); fim.writeUInt32LE(onde, 16);
  return Buffer.concat([...locais, cd, fim]);
};

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const letra = (n) => (n >= 26 ? letra(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));
const CABECA = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Estilos: 0 geral, 1 data (14), 2 data por código, 3 dinheiro. */
const ESTILOS = `${CABECA}<styleSheet ${NS}><numFmts count="2"><numFmt numFmtId="164" formatCode="[$-416]dd/mm/yyyy;@"/><numFmt numFmtId="165" formatCode="&quot;R$&quot; #,##0.00"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`;

/**
 * Cada célula: texto (vai para os textos comuns), número, `null`, ou `{ xml }` com a célula inteira escrita à mão, ou
 * `{ v, s, t, f }`.
 * @param {Array<{ nome: string, linhas: any[][], oculta?: boolean, extra?: string, pular?: number }>} abas @param {{ de1904?: boolean, partes?: any[], trocar?: Record<string, string> }} [o]
 */
export const montarXlsx = (abas, { de1904 = false, partes = [], trocar = {} } = {}) => {
  const textos = [];
  const texto = (t) => { let i = textos.indexOf(t); if (i < 0) i = textos.push(t) - 1; return i; };
  const folhas = abas.map((a) => {
    const linhas = a.linhas.map((l, n) => {
      const r = n + 1 + (a.pular ?? 0);
      const cs = l.map((c, k) => {
        const ref = `${letra(k)}${r}`;
        if (c === null || c === undefined) return '';
        if (typeof c === 'string') return `<c r="${ref}" t="s"><v>${texto(c)}</v></c>`;
        if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`;
        if (c.xml) return c.xml.replace('REF', ref);
        return `<c r="${ref}"${c.s ? ` s="${c.s}"` : ''}${c.t ? ` t="${c.t}"` : ''}>${c.f ? `<f>${esc(c.f)}</f>` : ''}${c.v === undefined ? '' : `<v>${esc(c.v)}</v>`}</c>`;
      }).join('');
      return `<row r="${r}">${cs}</row>`;
    }).join('');
    return `${CABECA}<worksheet ${NS}><sheetData>${linhas}</sheetData>${a.extra ?? ''}</worksheet>`;
  });
  const todas = {
    '[Content_Types].xml': `${CABECA}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`,
    '_rels/.rels': `${CABECA}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${CABECA}<workbook ${NS}><workbookPr${de1904 ? ' date1904="1"' : ''}/><sheets>${abas.map((a, i) => `<sheet name="${esc(a.nome)}" sheetId="${i + 1}"${a.oculta ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${CABECA}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdS" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rIdT" Type="${REL}/sharedStrings" Target="/xl/sharedStrings.xml"/></Relationships>`,
    'xl/styles.xml': ESTILOS,
    'xl/sharedStrings.xml': `${CABECA}<sst ${NS}>${textos.map((t) => `<si><t xml:space="preserve">${esc(t)}</t></si>`).join('')}</sst>`,
    ...Object.fromEntries(folhas.map((f, i) => [`xl/worksheets/sheet${i + 1}.xml`, f])),
    ...trocar,
  };
  return montarZip([...Object.entries(todas).map(([nome, dados]) => ({ nome, dados })), ...partes]);
};
