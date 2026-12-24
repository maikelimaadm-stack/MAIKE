/**
 * MAK Studio — os arquivos que um campo aceita (D-PROD-818): imagem, PDF e planilha (XLSX e CSV).
 *
 * Quem diz o que um arquivo é são os bytes dele, nunca o nome nem o que o aparelho declara. A mesma conferência vale no aparelho,
 * para a recusa vir na hora, e no servidor, que é quem decide.
 */

import { LIMITES, cortar, textoLimpo } from './constantes.js';

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Cada tipo aceito e a extensão com que ele é baixado. */
const EXTENSOES = Object.freeze(/** @type {Record<string, string>} */ ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', [XLSX]: 'xlsx', 'text/csv': 'csv' }));
export const IMAGEM = /^image\/(jpeg|png|webp)$/;
export const DOCUMENTO = new RegExp(`^(${Object.keys(EXTENSOES).map((m) => m.replace(/[.+]/g, '\\$&')).join('|')})$`);
/** Quanto cabe num arquivo: a imagem é reduzida antes de subir; o documento vai como é. @param {string} mime */
export const bytesDoTipo = (mime) => (IMAGEM.test(mime) ? LIMITES.bytesPorArquivo : LIMITES.bytesPorDocumento);

/** Texto de tabela: sem caractere de controle, e sem marcação, que um navegador poderia ler como página. @param {string} bytes */
const pareceCsv = (bytes) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(bytes) && !/^(\u00EF\u00BB\u00BF)?\s*(<|$)/.test(bytes);
/** Planilha sem macro: o pacote traz a pasta de trabalho e não traz código. O nome de cada peça fica à vista no pacote. @param {string} bytes */
const pareceXlsx = (bytes) => bytes.includes('[Content_Types].xml') && bytes.includes('xl/workbook.xml') && !/vbaProject\.bin/i.test(bytes);

/** O tipo pelos bytes, ou `null` quando não é um dos aceitos. @param {unknown} conteudo em base64 @returns {string|null} */
export const tipoDoConteudo = (conteudo) => {
  if (typeof conteudo !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(conteudo)) return null;
  if (conteudo.startsWith('/9j/')) return 'image/jpeg';
  if (conteudo.startsWith('iVBORw0KGgo')) return 'image/png';
  /** @type {string} */ let bytes;
  try { bytes = atob(conteudo); } catch { return null; }
  if (bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP') return 'image/webp';
  if (bytes.startsWith('%PDF-')) return 'application/pdf';
  if (bytes.startsWith('PK\u0003\u0004')) return pareceXlsx(bytes) ? XLSX : null;
  return pareceCsv(bytes) ? 'text/csv' : null;
};

/**
 * O nome com que o arquivo é guardado e baixado: sem pasta, sem sinal que engane quem lê, e com a extensão do que ele é de verdade
 * ("nota.exe" que é um PDF vira "nota.exe.pdf"). @param {unknown} nome @param {string} mime
 */
export const nomeDoArquivo = (nome, mime) => {
  const extensao = EXTENSOES[mime] ?? 'bin';
  // Letra invisível ou que inverte a leitura esconderia a extensão.
  const limpo = String(nome ?? '').split(/[/\\]/).pop()?.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '').replace(/[\u0000-\u001F\u007F-\u009F<>:"|?*]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '') ?? '';
  const [, corpo = '', termina = ''] = /^(.*?)(\.[^.]*)?$/.exec(limpo) ?? [];
  const certa = new RegExp(`^\\.${extensao === 'jpg' ? 'jpe?g' : extensao}$`, 'i').test(termina);
  const base = cortar(certa ? corpo : limpo, 100).trim();
  return `${base && textoLimpo(base) ? base : 'arquivo'}${certa ? termina : `.${extensao}`}`;
};
