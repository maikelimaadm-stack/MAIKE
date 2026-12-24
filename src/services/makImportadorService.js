/** MAK Studio, importar planilha (D-PROD-739) — o que as telas chamam. */
import { importadorDoStudio as porta } from '@/apis/mak-importador';
import { linhaDaImportacao } from '@/domain/makImportador/palavras';
import { bytesDoBlob, bytesParaBase64 } from '@/lib/arquivos/conteudoBinario';
import { t } from '@/lib/i18n';
import { passouDoLimite } from './fraseDaRecusa';

export { fraseDaRecusa, motivoDaRecusa } from './fraseDaRecusa';
const recusaDaqui = (/** @type {string} */ frase) => Object.assign(new Error('arquivo'), { mensagemDaFila: frase });

/** O histórico para aqui; o que é mais antigo continua guardado. */
const PAGINAS_DO_HISTORICO = 5;
const LINHAS_POR_PEDIDO = 100;

/** @param {string} empresaId */
export const lerDestinos = (empresaId) => porta.destinos(empresaId);
/** As importações, e se há outras mais antigas que não vieram. @param {string} empresaId */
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
  return { linhas: todas.map(linhaDaImportacao), ha_mais: Boolean(antes) };
};
/** @param {{ empresaId: string, operacao: string, destino: string, arquivo: File }} p @returns {Promise<{ importacao: any, sugestao: any }>} */
export const enviarPlanilha = async ({ empresaId, operacao, destino, arquivo }) => {
  // Arquivo que só está na nuvem, ou aberto em outro programa: o aparelho não entrega o conteúdo.
  const bytes = await bytesDoBlob(arquivo).catch(() => { throw recusaDaqui(t('importer.arquivoNaoAbriu', 'Não deu para abrir o arquivo. Baixe para o aparelho, feche em outros programas e escolha de novo.')); });
  if (!bytes.length) throw recusaDaqui(t('importer.arquivoVazio', 'O arquivo está vazio.'));
  return porta.ler({ empresa_id: empresaId, operation_id: operacao, destino, nome: arquivo.name, conteudo: bytesParaBase64(bytes) });
};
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
/** Barrado pelo limite de pedidos é só esperar; qualquer outra falha segue. @param {any} e */
const soEsperar = (e) => {
  if (!passouDoLimite(e)) throw e;
  const espera = Number(e.details?.retry_after_segundos);
  return { terminou: false, parou: 'limite', esperar_s: espera > 0 ? espera : null, importacao: null };
};
/** Um pedaço da gravação; repetir até terminar. Barrado pelo limite de pedidos, é só esperar, como quando o servidor para por ele. @param {string} empresaId @param {string} id @param {string} conferida a impressão da conferência que a pessoa viu @returns {Promise<{ gravadas: number, recusadas: number, repetidas: number, terminou: boolean, parou: string|null, esperar_s: number|null, importacao: any }>} `importacao` nula: nada mudou */
export const gravarPedaco = (empresaId, id, conferida) => porta.gravar(empresaId, id, conferida).catch((e) => ({ gravadas: 0, recusadas: 0, repetidas: 0, ...soEsperar(e) }));
/** Um pedaço do desfazer; repetir, a partir de `depois`, até terminar. @param {string} empresaId @param {string} id @param {number} depois @returns {Promise<{ desfeitas: number, ficaram: number, depois: number, terminou: boolean, parou: string|null, esperar_s: number|null, importacao: any }>} */
export const desfazerPedaco = (empresaId, id, depois) => porta.desfazer(empresaId, id, depois).catch((e) => ({ desfeitas: 0, ficaram: 0, depois, ...soEsperar(e) }));
/** @param {string} empresaId @param {string} id @returns {Promise<any>} */
export const cancelarImportacao = async (empresaId, id) => (await porta.cancelar(empresaId, id)).importacao;
/** Todas as que ficaram de fora, pedido por pedido, para a planilha de corrigir. @param {string} empresaId @param {string} id @returns {Promise<any[]>} */
export const linhasDeFora = async (empresaId, id) => {
  const todas = [];
  for (let depois = /** @type {number|null} */ (0); depois !== null;) {
    const r = /** @type {any} */ (await porta.linhas(empresaId, id, { situacao: 'FORA', depois, limite: LINHAS_POR_PEDIDO }));
    todas.push(...r.linhas);
    depois = r.proxima ?? null;
  }
  return todas;
};
/** @param {string} empresaId @param {string} id @param {string} situacao @param {number} depois */
export const linhasDaImportacao = (empresaId, id, situacao, depois) => porta.linhas(empresaId, id, { situacao, depois, limite: LINHAS_POR_PEDIDO });
/** @param {string} empresaId @param {string} [destino] sem ele, os de todos os cadastros @returns {Promise<any[]>} */
export const listarModelos = async (empresaId, destino) => (await porta.modelos(empresaId, destino)).modelos;
/** @param {string} empresaId @param {string} id @param {string} nome */
export const guardarModelo = (empresaId, id, nome) => porta.guardarModelo({ empresa_id: empresaId, importacao_id: id, nome });
/** @param {string} empresaId @param {string} id */
export const excluirModelo = (empresaId, id) => porta.excluirModelo(empresaId, id);
