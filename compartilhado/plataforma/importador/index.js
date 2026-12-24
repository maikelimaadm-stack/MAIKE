/**
 * Importador de planilhas: a parte que não depende de servidor (ler o arquivo, reconhecer, corresponder e conferir).
 * Formato novo entra em `FORMATOS`; quem abre um arquivo compactado é de fora (`abrirZip`), porque descompactar pede o
 * ambiente.
 */
import { ErroPlataforma } from '../erros.js';
import { LIMITES } from './celulas.js';
import { lerCsv } from './csv.js';
import { lerXlsx } from './xlsx.js';

export { ERROS_DE_CELULA, LIMITES, chaveDoTexto, cortar, semSujeira, textoDaCelula } from './celulas.js';
export { SEPARADORES } from './csv.js';
export { FORMATOS_DE_DATA, FORMATOS_DE_NUMERO, TIPOS_DE_CAMPO, listaDeNomes } from './valores.js';
export { acharCabecalho, acharModelo, lerColunas, paraModelo, sugerirCorrespondencia } from './reconhecer.js';
export { acertarGrupos, alvoDaLinha, avisosDaSimulacao, avisosDasLinhas, conferirCorrespondencia, conferirLinhas, repeticoes, semForca } from './conferir.js';

/** Texto de verdade: sem os caracteres de controle que todo arquivo binário tem, e que não é PDF. @param {Uint8Array} b */
const soTexto = (b) => !comeca(b, [0x25, 0x50, 0x44, 0x46]) && (comeca(b, [0xff, 0xfe]) || comeca(b, [0xfe, 0xff]) || !b.subarray(0, 4096).some((x) => x < 9 || (x > 13 && x < 32)));
const comeca = (/** @type {Uint8Array} */ b, /** @type {number[]} */ marca) => marca.every((x, i) => b[i] === x);
/** @typedef {{ limites: typeof LIMITES, separador?: string|null, abrirZip: (bytes: Uint8Array) => (nome: string) => string|null }} ComoLer */
/** @type {ReadonlyArray<{ id: string, extensoes: readonly string[], reconhece: (b: Uint8Array) => boolean, ler: (b: Uint8Array, o: ComoLer) => { abas: import('./xlsx.js').Aba[], avisos: string[], separador?: string } }>} */
export const FORMATOS = Object.freeze([
  { id: 'xlsx', extensoes: ['xlsx', 'xlsm'], reconhece: (b) => comeca(b, [0x50, 0x4b, 0x03, 0x04]), ler: (b, o) => lerXlsx(o.abrirZip(b), o) },
  { id: 'csv', extensoes: ['csv', 'txt', 'tsv'], reconhece: () => true, ler: (b, o) => lerCsv(b, o) },
]);

/** O formato sai do conteúdo, não do nome; a extensão só confirma que é um dos aceitos. @param {Uint8Array} bytes @param {string} nome @param {ComoLer} o */
export const lerPlanilha = (bytes, nome, o) => {
  if (!bytes.length) throw new ErroPlataforma('ARQUIVO_VAZIO', 'o arquivo está vazio', 'arquivo');
  if (bytes.length > o.limites.bytes) throw new ErroPlataforma('ARQUIVO_GRANDE', `o arquivo passa de ${Math.floor(o.limites.bytes / 1024 / 1024)} MB; divida em partes`, 'arquivo');
  if (comeca(bytes, [0xd0, 0xcf, 0x11, 0xe0])) throw new ErroPlataforma('ARQUIVO_NAO_LIDO', 'a planilha é do formato antigo (.xls) ou tem senha; salve como .xlsx, sem senha', 'arquivo');
  const extensao = /\.([a-z0-9]{1,5})$/i.exec(nome.trim())?.[1].toLowerCase() ?? '';
  const formato = FORMATOS.find((f) => f.reconhece(bytes));
  // Nome sem extensão ("planilha", "a.xlsx (1)") é comum no que chega pelo celular: aí só o conteúdo decide.
  const serve = extensao ? formato?.extensoes.includes(extensao) : formato && (formato.id !== 'csv' || soTexto(bytes));
  if (!formato || !serve) throw new ErroPlataforma('ARQUIVO_NAO_LIDO', `envie uma planilha ${FORMATOS.map((f) => f.id.toUpperCase()).join(' ou ')}; o conteúdo e a extensão do arquivo precisam combinar`, 'arquivo');
  const lido = formato.ler(bytes, o);
  if (!lido.abas.some((a) => a.linhas.length)) throw new ErroPlataforma('ARQUIVO_VAZIO', 'a planilha não tem nenhuma linha preenchida', 'arquivo');
  return { formato: formato.id, abas: lido.abas, avisos: lido.avisos, separador: lido.separador ?? null };
};
