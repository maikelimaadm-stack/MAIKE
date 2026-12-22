/** Junta as partes de uma planilha num arquivo comprimido, tudo na memória. */
import zlib from 'node:zlib';

const LOCAL = 0x04034b50;
const INDICE = 0x02014b50;
const FIM = 0x06054b50;
const VERSAO = 20;
/** Nomes em UTF-8. */
const MARCAS = 0x0800;
const COMPRIMIDO = 8;
/** 1º de janeiro de 1980: o mesmo conteúdo dá sempre o mesmo arquivo. */
const DATA = 0x0021;
const crc32 = /** @type {(b: Buffer) => number} */ (/** @type {any} */ (zlib).crc32);

/** @param {Array<{ nome: string, conteudo: string }>} partes @returns {Buffer} */
export const fazerZip = (partes) => {
  /** @type {Buffer[]} */
  const corpo = [];
  /** @type {Buffer[]} */
  const indice = [];
  let onde = 0;
  for (const p of partes) {
    const cru = Buffer.from(p.conteudo, 'utf8');
    const dados = zlib.deflateRawSync(cru);
    const nome = Buffer.from(p.nome, 'utf8');
    // Versão, marcas, método, hora, data, conferência, tamanhos e letras do nome: iguais no arquivo e no índice.
    const comum = Buffer.alloc(26);
    comum.writeUInt16LE(VERSAO, 0); comum.writeUInt16LE(MARCAS, 2); comum.writeUInt16LE(COMPRIMIDO, 4); comum.writeUInt16LE(DATA, 8);
    comum.writeUInt32LE(crc32(cru), 10); comum.writeUInt32LE(dados.length, 14); comum.writeUInt32LE(cru.length, 18); comum.writeUInt16LE(nome.length, 22);
    const local = Buffer.alloc(4);
    local.writeUInt32LE(LOCAL, 0);
    corpo.push(local, comum, nome, dados);
    const inicio = Buffer.alloc(6);
    inicio.writeUInt32LE(INDICE, 0); inicio.writeUInt16LE(VERSAO, 4);
    const resto = Buffer.alloc(14);
    resto.writeUInt32LE(onde, 10);
    indice.push(inicio, comum, resto, nome);
    onde += 30 + nome.length + dados.length;
  }
  const lista = Buffer.concat(indice);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(FIM, 0); fim.writeUInt16LE(partes.length, 8); fim.writeUInt16LE(partes.length, 10); fim.writeUInt32LE(lista.length, 12); fim.writeUInt32LE(onde, 16);
  return Buffer.concat([...corpo, lista, fim]);
};
