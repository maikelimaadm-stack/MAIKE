/**
 * Abrir o arquivo compactado de uma planilha, só na memória e só o que for pedido.
 *
 * Nada vai para o disco. Vale o índice do fim do arquivo; cada parte é descompactada com teto próprio e um teto somado,
 * contado no que saiu de verdade e não no que o arquivo diz: um arquivo pequeno que cresce sem fim para no teto. Arquivo
 * com senha, em pedaços, com nome repetido ou com caminho para fora da pasta é recusado.
 */
import zlib from 'node:zlib';

import { ErroPlataforma } from '../../../../compartilhado/plataforma/index.js';

export const TETOS = Object.freeze({ partes: 2000, parte: 25 * 1024 * 1024, soma: 50 * 1024 * 1024 });

const FIM = 0x06054b50;
const INDICE = 0x02014b50;
const LOCAL = 0x04034b50;
const GRANDE = 0xffffffff;
const danificado = () => new ErroPlataforma('ARQUIVO_DANIFICADO', 'a planilha está incompleta ou danificada; abra e salve de novo', 'arquivo');
const recusado = (/** @type {string} */ porque) => new ErroPlataforma('ARQUIVO_RECUSADO', `a planilha foi recusada por segurança: ${porque}`, 'arquivo');
const grande = () => new ErroPlataforma('ARQUIVO_GRANDE', 'a planilha é grande demais depois de aberta; apague abas e formatação que não usa, ou envie em CSV', 'arquivo');

/** @param {Uint8Array} bytes @param {typeof TETOS} [tetos] @returns {(nome: string) => string|null} */
export const abrirZip = (bytes, tetos = TETOS) => {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fim = b.length - 22;
  const ate = Math.max(0, fim - 0xffff);
  while (fim >= ate && b.readUInt32LE(fim) !== FIM) fim -= 1;
  if (fim < ate) throw danificado();
  const quantas = b.readUInt16LE(fim + 10);
  const inicio = b.readUInt32LE(fim + 16);
  if (b.readUInt16LE(fim + 4) !== 0 || b.readUInt16LE(fim + 8) !== quantas) throw recusado('está dividida em pedaços');
  if (quantas === 0xffff || inicio === GRANDE || quantas > tetos.partes) throw recusado('tem partes demais');

  /** @type {Map<string, { metodo: number, comprimida: number, cheia: number, crc: number, onde: number }>} */
  const partes = new Map();
  let i = inicio;
  for (let n = 0; n < quantas; n += 1) {
    if (i + 46 > fim || b.readUInt32LE(i) !== INDICE) throw danificado();
    const tamanho = b.readUInt16LE(i + 28);
    const nome = b.toString('utf8', i + 46, i + 46 + tamanho);
    if (b.readUInt16LE(i + 8) & 1) throw recusado('está protegida por senha');
    if (nome.startsWith('/') || /[\\\u0000]|^[A-Za-z]:/.test(nome) || nome.split('/').includes('..')) throw recusado('tem um caminho para fora do arquivo');
    if (partes.has(nome.toLowerCase())) throw recusado('tem partes com o mesmo nome');
    partes.set(nome.toLowerCase(), { metodo: b.readUInt16LE(i + 10), crc: b.readUInt32LE(i + 16), comprimida: b.readUInt32LE(i + 20), cheia: b.readUInt32LE(i + 24), onde: b.readUInt32LE(i + 42) });
    i += 46 + tamanho + b.readUInt16LE(i + 30) + b.readUInt16LE(i + 32);
  }

  let restam = tetos.soma;
  return (nome) => {
    const p = partes.get(nome.toLowerCase());
    if (!p) return null;
    if (p.onde + 30 > b.length || b.readUInt32LE(p.onde) !== LOCAL) throw danificado();
    const de = p.onde + 30 + b.readUInt16LE(p.onde + 26) + b.readUInt16LE(p.onde + 28);
    if (de + p.comprimida > b.length) throw danificado();
    const dados = b.subarray(de, de + p.comprimida);
    const teto = Math.min(tetos.parte, restam);
    if (p.cheia > teto) throw grande();
    /** @type {Buffer} */
    let saida;
    if (p.metodo === 0) saida = dados;
    else if (p.metodo === 8) {
      try { saida = zlib.inflateRawSync(dados, { maxOutputLength: teto }); } catch (e) { throw /** @type {any} */ (e).code === 'ERR_BUFFER_TOO_LARGE' ? grande() : danificado(); }
    } else throw recusado('usa uma compactação que não é aceita');
    restam -= saida.length;
    const crc32 = /** @type {any} */ (zlib).crc32;
    if (saida.length !== p.cheia || (crc32 && crc32(saida) !== p.crc)) throw danificado();
    if (saida[0] === 0xff && saida[1] === 0xfe) return saida.toString('utf16le', 2);
    return saida.toString('utf8', saida[0] === 0xef && saida[1] === 0xbb && saida[2] === 0xbf ? 3 : 0);
  };
};
