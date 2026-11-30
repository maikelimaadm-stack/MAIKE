/**
 * SQLite no app: fotos, áudios e outros bytes viram ARQUIVO na pasta do app.
 *
 * O banco guarda só o caminho (`maike-arquivos/<id>`). Os bytes passam pelo plugin de arquivos em
 * base64 (é o que ele aceita no app nativo).
 *
 * Etapa 1b: o caminho é escolhido ANTES (na serialização, síncrona) e o arquivo é escrito FORA da fila do banco, para
 * a escrita de uma foto de MB não segurar as leituras da tela. Enquanto o registro que vai usar o arquivo não foi
 * confirmado no banco, o caminho fica em `emEscrita` e a limpeza de arquivos soltos não o apaga.
 */
import { pluginDeArquivos } from './bancoSQLite.js';
import { base64ParaBytes, bytesDe, bytesParaBase64 } from '../arquivos/conteudoBinario.js';

export const PASTA_DOS_ARQUIVOS = 'maike-arquivos';

export { base64ParaBytes, bytesParaBase64 };

const novoId = () => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // sem crypto: cai no de baixo
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
};

/** Caminho novo, ainda sem arquivo (a serialização escolhe; quem grava escreve). */
export const novoCaminhoDeArquivo = () => `${PASTA_DOS_ARQUIVOS}/${novoId()}`;

/** Caminhos sendo escritos para um registro que ainda não foi confirmado no banco. */
const emEscrita = new Set();

/** O arquivo está sendo escrito agora (a limpeza de soltos não pode apagá-lo)? @param {string} caminho */
export const arquivoEmEscrita = (caminho) => emEscrita.has(caminho);

/** O registro que usa o arquivo foi confirmado (ou desistiu): sai da proteção. @param {string[]} caminhos */
export const liberarDaEscrita = (caminhos) => {
  for (const c of caminhos) emEscrita.delete(c);
};

/**
 * Escreve o conteúdo (Blob, File, ArrayBuffer ou vetor de bytes) no caminho já escolhido. O caminho fica protegido
 * da limpeza até `liberarDaEscrita`.
 * @param {string} caminho @param {unknown} conteudo
 */
export const escreverArquivo = async (caminho, conteudo) => {
  emEscrita.add(caminho);
  const { Filesystem, diretorio } = await pluginDeArquivos();
  const bytes = await bytesDe(conteudo);
  await Filesystem.writeFile({ path: caminho, data: bytesParaBase64(bytes), directory: diretorio, recursive: true });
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
