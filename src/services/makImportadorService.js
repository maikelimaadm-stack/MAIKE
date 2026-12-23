/** MAK Studio, importar planilha (D-PROD-739) — o que as telas chamam. */
import { importadorDoStudio as porta } from '@/apis/mak-importador';
import { linhaDaImportacao } from '@/domain/makImportador/palavras';
import { bytesDoBlob, bytesParaBase64 } from '@/lib/arquivos/conteudoBinario';

export { fraseDaRecusa } from './makRelatoriosService';

/** O histórico para aqui; o que é mais antigo continua guardado. */
const PAGINAS_DO_HISTORICO = 5;
const LINHAS_POR_PEDIDO = 100;

/** @param {string} empresaId */
export const lerDestinos = (empresaId) => porta.destinos(empresaId);
/** @param {string} empresaId */
export const listarImportacoes = async (empresaId) => {
  const todas = [];
  /** @type {string|null} */
  let antes = null;
  for (let n = 0; n < PAGINAS_DO_HISTORICO; n += 1) {
    const r = await porta.listar(empresaId, antes);
    todas.push(...r.importacoes);
    antes = r.proxima;
    if (!antes) break;
  }
  return todas.map(linhaDaImportacao);
};
/** @param {{ empresaId: string, operacao: string, destino: string, arquivo: File }} p @returns {Promise<{ importacao: any, sugestao: any }>} */
export const enviarPlanilha = async ({ empresaId, operacao, destino, arquivo }) =>
  porta.ler({ empresa_id: empresaId, operation_id: operacao, destino, nome: arquivo.name, conteudo: bytesParaBase64(await bytesDoBlob(arquivo)) });
/** @param {string} empresaId @param {string} id @returns {Promise<any>} */
export const abrirImportacao = async (empresaId, id) => (await porta.abrir(empresaId, id)).importacao;
/** @param {string} empresaId @param {string} id @param {{ aba?: number, cabecalho?: number }} lugar @returns {Promise<any>} */
export const sugerirColunas = (empresaId, id, lugar) => porta.sugestao(empresaId, id, lugar);
/**
 * Guarda qual coluna é qual campo e confere todas as linhas. Nada é gravado no cadastro.
 * @param {string} empresaId @param {string} id @param {any} correspondencia @returns {Promise<{ problemas: any[], importacao: any }>} com problema, a conferência não rodou
 */
export const conferirPlanilha = async (empresaId, id, correspondencia) => {
  const r = await porta.corresponder(id, { empresa_id: empresaId, ...correspondencia });
  return r.ok ? { problemas: [], importacao: (await porta.simular(empresaId, id)).importacao } : { problemas: r.problemas, importacao: null };
};
/** Um pedaço da gravação; repetir até terminar. @param {string} empresaId @param {string} id @param {string} conferida a impressão da conferência que a pessoa viu @returns {Promise<{ gravadas: number, recusadas: number, repetidas: number, terminou: boolean, parou: string|null, esperar_s: number|null, importacao: any }>} */
export const gravarPedaco = (empresaId, id, conferida) => porta.gravar(empresaId, id, conferida);
/** @param {string} empresaId @param {string} id @returns {Promise<any>} */
export const cancelarImportacao = async (empresaId, id) => (await porta.cancelar(empresaId, id)).importacao;
/** @param {string} empresaId @param {string} id @param {string} situacao @param {number} depois */
export const linhasDaImportacao = (empresaId, id, situacao, depois) => porta.linhas(empresaId, id, { situacao, depois, limite: LINHAS_POR_PEDIDO });
/** @param {string} empresaId @param {string} destino @returns {Promise<any[]>} */
export const listarModelos = async (empresaId, destino) => (await porta.modelos(empresaId, destino)).modelos;
/** @param {string} empresaId @param {string} id @param {string} nome */
export const guardarModelo = (empresaId, id, nome) => porta.guardarModelo({ empresa_id: empresaId, importacao_id: id, nome });
