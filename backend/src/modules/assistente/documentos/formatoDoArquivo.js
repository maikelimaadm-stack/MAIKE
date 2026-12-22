/**
 * Que arquivo é este, pelos BYTES (D-PROD-755). O tipo que o aparelho diz e a extensão do nome não valem: quem manda um
 * programa chamado "nota.jpg" é recusado aqui. Puro.
 */
import { AppError } from '../../../shared/errors/AppError.js';

/** 3 MB: em base64 fica dentro dos 4,5 MB que a Vercel aceita por pedido. */
export const TAMANHO_MAXIMO = 3 * 1024 * 1024;
/** `forma` é a palavra que os módulos usam em `documentos[].formas`. */
export const FORMATOS = Object.freeze({
  jpeg: { forma: 'imagem', mime: 'image/jpeg', extensao: 'jpg' }, png: { forma: 'imagem', mime: 'image/png', extensao: 'png' }, webp: { forma: 'imagem', mime: 'image/webp', extensao: 'webp' },
  pdf: { forma: 'pdf', mime: 'application/pdf', extensao: 'pdf' }, xlsx: { forma: 'planilha', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extensao: 'xlsx' },
  csv: { forma: 'planilha', mime: 'text/csv', extensao: 'csv' },
});
const recusa = (/** @type {string} */ m, /** @type {string} */ reason) => new AppError('REQUEST_VALIDATION_FAILED', m, { details: { field: 'conteudo', reason } });
const em = (/** @type {Buffer} */ b, /** @type {number} */ de, /** @type {number} */ ate) => b.toString('latin1', de, ate);

/** @param {Buffer} b @param {string} nome @returns {keyof typeof FORMATOS} */
export const formatoDoArquivo = (b, nome) => {
  if (!b.length) throw recusa('o arquivo está vazio', 'vazio');
  if (b.length > TAMANHO_MAXIMO) throw recusa('o arquivo passa de 3 MB; mande uma foto por página ou um PDF menor', 'grande');
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (em(b, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (em(b, 0, 4) === 'RIFF' && em(b, 8, 12) === 'WEBP') return 'webp';
  if (em(b, 0, 5) === '%PDF-') return 'pdf';
  if (em(b, 4, 8) === 'ftyp' && /^(hei[cxms]|hev[cxms]|mif1|msf1)/.test(em(b, 8, 12))) throw recusa('esta foto está em HEIC; o aplicativo converte ao anexar, ou mande em JPEG', 'heic');
  // Pacote compactado: só planilha, e quem abre depois é o leitor com teto do importador.
  if (em(b, 0, 4) === 'PK\x03\x04') { if (/\.xlsx$/i.test(nome)) return 'xlsx'; throw recusa('este tipo de arquivo não é aceito; mande foto, PDF ou planilha', 'tipo'); }
  if (/\.(csv|txt|tsv)$/i.test(nome) && !b.subarray(0, 4096).includes(0)) return 'csv';
  throw recusa('este tipo de arquivo não é aceito; mande foto, PDF ou planilha', 'tipo');
};
