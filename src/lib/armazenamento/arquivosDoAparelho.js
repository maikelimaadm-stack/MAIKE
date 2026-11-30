/**
 * SQLite no app — etapa 1: fotos, áudios e outros bytes viram ARQUIVO na pasta do app.
 *
 * O banco guarda só o caminho (`maike-arquivos/<id>`). Os bytes passam pelo plugin de arquivos em
 * base64 (é o que ele aceita no app nativo).
 */
import { pluginDeArquivos } from './bancoSQLite.js';

export const PASTA_DOS_ARQUIVOS = 'maike-arquivos';

const novoId = () => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // sem crypto: cai no de baixo
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
};

/** @param {Uint8Array} bytes @returns {string} */
export const bytesParaBase64 = (bytes) => {
  let binario = '';
  const PASSO = 0x8000;
  for (let i = 0; i < bytes.length; i += PASSO) {
    binario += String.fromCharCode.apply(null, /** @type {any} */ (bytes.subarray(i, i + PASSO)));
  }
  return btoa(binario);
};

/** @param {string} base64 @returns {Uint8Array} */
export const base64ParaBytes = (base64) => {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
  return bytes;
};

/**
 * Grava os bytes num arquivo novo e devolve o caminho.
 * @param {Uint8Array} bytes @returns {Promise<string>}
 */
export const gravarArquivo = async (bytes) => {
  const { Filesystem, diretorio } = await pluginDeArquivos();
  const caminho = `${PASTA_DOS_ARQUIVOS}/${novoId()}`;
  await Filesystem.writeFile({ path: caminho, data: bytesParaBase64(bytes), directory: diretorio, recursive: true });
  return caminho;
};

/** @param {string} caminho @returns {Promise<Uint8Array>} */
export const lerArquivo = async (caminho) => {
  const { Filesystem, diretorio } = await pluginDeArquivos();
  const r = await Filesystem.readFile({ path: caminho, directory: diretorio });
  const dados = r?.data;
  if (typeof dados === 'string') return base64ParaBytes(dados);
  if (dados && typeof dados.arrayBuffer === 'function') return new Uint8Array(await dados.arrayBuffer());
  throw new Error(`arquivo ilegível: ${caminho}`);
};

/** Apaga o arquivo. Arquivo que já não existe não é erro. @param {string} caminho */
export const apagarArquivo = async (caminho) => {
  const { Filesystem, diretorio } = await pluginDeArquivos();
  try {
    await Filesystem.deleteFile({ path: caminho, directory: diretorio });
  } catch (erro) {
    const existe = await Filesystem.stat({ path: caminho, directory: diretorio }).then(
      () => true,
      () => false,
    );
    if (existe) throw erro;
  }
};

/** Caminhos de todos os arquivos da pasta do app (vazio se a pasta ainda não existe). */
export const listarArquivos = async () => {
  const { Filesystem, diretorio } = await pluginDeArquivos();
  try {
    const r = await Filesystem.readdir({ path: PASTA_DOS_ARQUIVOS, directory: diretorio });
    return (r?.files ?? [])
      .map((/** @type {any} */ f) => (typeof f === 'string' ? f : f?.name))
      .filter((/** @type {any} */ nome) => typeof nome === 'string' && nome)
      .map((/** @type {string} */ nome) => `${PASTA_DOS_ARQUIVOS}/${nome}`);
  } catch {
    return [];
  }
};
