/** MAK Studio, automações (D-PROD-737) — o que as telas chamam: montar, simular, publicar, ligar e decidir o que ficou pronto. */
import { automacoesDoStudio as porta } from '@/apis/mak-automacoes';
import { linhasDasAutomacoes } from '@/domain/makAutomacoes/lista';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';

/** @typedef {{ definicao: any, publicacao: { ok: boolean, igual: boolean, problemas: any[], mudancas: any[] }, versoes: any[] }} AutomacaoAberta */

/** O motivo da recusa do servidor. @param {unknown} erro @returns {string|null} */
export const motivoDaRecusa = (erro) => { const m = /** @type {any} */ (erro)?.cause?.details?.motivo; return typeof m === 'string' ? m : null; };
/** A frase do servidor, pronta para a pessoa; sem ela, `padrao`. @param {unknown} erro @param {string} padrao @returns {string} */
export const fraseDaRecusa = (erro, padrao) => /** @type {any} */ (erro)?.mensagemDaFila ?? padrao;

/** @param {string} empresaId */
export const listarAutomacoes = async (empresaId) => linhasDasAutomacoes(await porta.listar(empresaId));
export const lerMontador = () => porta.montador();
/** @param {string} id @returns {Promise<AutomacaoAberta>} */
export const abrirAutomacao = (id) => porta.abrir(id);
/** @param {string} empresaId @param {any} documento */
export const simularAutomacao = (empresaId, documento) => porta.simular({ empresa_id: empresaId, documento });
/** @param {string} andamentoId @param {string} empresaId */
export const historicoDaAutomacao = (andamentoId, empresaId) => porta.historico(andamentoId, empresaId);

/**
 * Guarda o rascunho. O mesmo código pode ser repetido se a internet cair no meio: não cria duas vezes.
 * @param {{ operacao: string, empresaId: string, id: string|null, versao: number|null, documento: any }} p @returns {Promise<any>} a definição guardada
 */
export const guardarAutomacao = async ({ operacao, empresaId, id, versao, documento }) => {
  const comum = { operation_id: operacao, empresa_id: empresaId, documento };
  return (await (id ? porta.trocar({ ...comum, id, versao: /** @type {number} */ (versao) }) : porta.criar(comum))).definicao;
};

/**
 * Publica o que está guardado e deixa ligada ou desligada nesta fazenda. Cada passo que já foi feito não se repete: tentar
 * de novo depois de uma queda continua de onde parou.
 * @param {{ id: string, empresaId: string, ligar: boolean }} p @returns {Promise<any>} o andamento na fazenda
 */
export const publicarAutomacao = async ({ id, empresaId, ligar }) => {
  const operacao = novoIdDoAparelho();
  const { definicao: aberta, publicacao } = await porta.abrir(id);
  let d = aberta;
  const passo = (/** @type {'teste'|'todos'} */ para) => porta.publicar({ operation_id: `${operacao}.${para}`, empresa_id: empresaId, id, versao: d.versao, para });
  if (d.versao_teste === null || !publicacao.igual) d = (await passo('teste')).definicao;
  if (d.versao_real !== d.versao_teste) d = (await passo('todos')).definicao;
  else if (d.situacao !== 'publicado') d = (await porta.mudarSituacao({ operation_id: `${operacao}.volta`, empresa_id: empresaId, id, versao: d.versao, situacao: 'publicado' })).definicao;
  return ligarAutomacao({ id, empresaId, ativo: ligar });
};
/** @param {{ id: string, empresaId: string, ativo: boolean }} p */
export const ligarAutomacao = ({ id, empresaId, ativo }) => porta.ligar({ empresa_id: empresaId, operation_id: novoIdDoAparelho(), definicao_id: id, ativo });
/** @param {any} definicao @param {number} numero @param {string} empresaId */
export const voltarParaVersao = (definicao, numero, empresaId) => porta.voltar({ operation_id: novoIdDoAparelho(), empresa_id: empresaId, id: definicao.id, versao: definicao.versao, da_versao: numero });
/** @param {any} definicao @param {'publicado'|'desativado'|'arquivado'} situacao @param {string} empresaId */
export const mudarSituacao = (definicao, situacao, empresaId) => porta.mudarSituacao({ operation_id: novoIdDoAparelho(), empresa_id: empresaId, id: definicao.id, versao: definicao.versao, situacao });

/** @param {string} empresaId */
export const listarPropostas = (empresaId) => porta.propostas(empresaId);
/** @param {string} id @param {string} empresaId */
export const confirmarProposta = (id, empresaId) => porta.confirmar(id, empresaId);
/** @param {string} id @param {string} empresaId */
export const recusarProposta = (id, empresaId) => porta.recusar(id, empresaId);
