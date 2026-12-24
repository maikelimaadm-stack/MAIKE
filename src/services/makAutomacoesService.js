/** MAK Studio, automações (D-PROD-737) — o que as telas chamam: montar, simular, publicar, ligar e decidir o que ficou pronto. */
import { automacoesDoStudio as porta } from '@/apis/mak-automacoes';
import { operacoesDoStudio } from '@/apis/mak-studio';
import { linhasDasAutomacoes } from '@/domain/makAutomacoes/lista';
import { mesmoDocumento } from '@/domain/makStudio/documento';
import { t } from '@/lib/i18n';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';
import { guardarDefinicao, publicarParaTodos } from './publicarDefinicao';

export { fraseDaRecusa } from './fraseDaRecusa';

/** @typedef {{ definicao: any, publicacao: { ok: boolean, igual: boolean, problemas: any[], mudancas: any[] }, versoes: any[] }} AutomacaoAberta */

/** @param {string} empresaId */
export const listarAutomacoes = async (empresaId) => linhasDasAutomacoes(await porta.listar(empresaId));
export const lerMontador = () => porta.montador();
/** O que se pode escolher num campo de cadastro de um módulo criado. @param {{ modulo: string, empresaId: string, campo: string, busca?: string }} p @returns {Promise<Array<{ id: string, rotulo: string }>>} */
export const opcoesDoCampo = async ({ modulo, empresaId, campo, busca }) => (await operacoesDoStudio.opcoes({ modulo_id: modulo, empresa_id: empresaId, ambiente: 'real', campo_id: campo, busca }))?.itens ?? [];
/** @param {string} id @returns {Promise<AutomacaoAberta>} */
export const abrirAutomacao = (id) => porta.abrir(id);
/** @param {string} empresaId @param {any} documento */
export const simularAutomacao = (empresaId, documento) => porta.simular({ empresa_id: empresaId, documento });
/** @param {string} andamentoId @param {string} empresaId */
export const historicoDaAutomacao = (andamentoId, empresaId) => porta.historico(andamentoId, empresaId);

/** @param {Parameters<typeof guardarDefinicao>[1]} p @returns {Promise<any>} a definição guardada */
export const guardarAutomacao = (p) => guardarDefinicao(porta, p);

/** Publica o que está guardado e deixa ligada ou desligada nesta fazenda. @param {{ id: string, empresaId: string, ligar: boolean, visto?: any }} p `visto`: sem mudança da pessoa, o rascunho que ela viu @returns {Promise<any>} o andamento na fazenda */
export const publicarAutomacao = async ({ id, empresaId, ligar, visto = null }) => {
  if (visto && !mesmoDocumento((await porta.abrir(id)).definicao.rascunho, visto)) throw Object.assign(new Error('automacao_mudou'), { mensagemDaFila: t('automation.mudouAntesDePublicar', 'Alguém mudou esta automação. Confira como ela ficou antes de publicar.') });
  await publicarParaTodos(porta, { id, empresaId });
  return ligarAutomacao({ id, empresaId, ativo: ligar });
};
/** @param {{ id: string, empresaId: string, ativo: boolean }} p */
export const ligarAutomacao = ({ id, empresaId, ativo }) => porta.ligar({ empresa_id: empresaId, operation_id: novoIdDoAparelho(), definicao_id: id, ativo });
/** @param {any} definicao @param {number} numero @param {string} empresaId */
export const voltarParaVersao = (definicao, numero, empresaId) => porta.voltar({ operation_id: novoIdDoAparelho(), empresa_id: empresaId, id: definicao.id, versao: definicao.versao, da_versao: numero });
/** @param {any} definicao @param {'publicado'|'desativado'|'arquivado'|'rascunho'} situacao @param {string} empresaId */
export const mudarSituacao = (definicao, situacao, empresaId) => porta.mudarSituacao({ operation_id: novoIdDoAparelho(), empresa_id: empresaId, id: definicao.id, versao: definicao.versao, situacao });
/** @param {string} empresaId */
export const listarArquivadas = (empresaId) => porta.arquivadas(empresaId);
/** Volta em rascunho, ou fora de uso se já teve versão. @param {{ id: string, versao: number, versao_teste: number|null }} a @param {string} empresaId */
export const trazerDeVolta = (a, empresaId) => mudarSituacao(a, a.versao_teste === null ? 'rascunho' : 'desativado', empresaId);

/** O que espera, o que vence antes primeiro. @param {string} empresaId @param {{ modulo_id?: string, registro_id?: string }} [de] só as deste módulo criado, ou deste registro dele @param {string|null} [depois] */
export const listarPropostas = (empresaId, de = {}, depois = null) => porta.propostas(empresaId, { ...de, ...(depois ? { depois } : {}) });
/** O que já se decidiu. @param {string} empresaId @param {'LANCADA'|'NAO_LANCADA'} situacao @param {{ modulo_id?: string, registro_id?: string }} [de] @param {string|null} [depois] */
export const listarDecididas = (empresaId, situacao, de = {}, depois = null) => porta.propostas(empresaId, { situacao, ...de, ...(depois ? { depois } : {}) });
/** @param {string} id @param {string} empresaId @param {Parameters<typeof porta.confirmar>[2]} [o] */
export const confirmarProposta = (id, empresaId, o) => porta.confirmar(id, empresaId, o);
/** @param {string} id @param {string} empresaId */
export const recusarProposta = (id, empresaId) => porta.recusar(id, empresaId);

/** @typedef {import('@/domain/makAutomacoes/avisos').Aviso} Aviso */
/** @param {string} empresaId @param {import('@/domain/makAutomacoes/avisos').VistaDosAvisos} mostrar @param {string|null} [depois] @param {string} [categoria] vazio = todas @returns {Promise<{ itens: Aviso[], proximo: string|null, novos: number, criticos: number, em_silencio: boolean }>} */
export const listarAvisosDaFazenda = (empresaId, mostrar, depois = null, categoria = '') => porta.avisos({ empresa_id: empresaId, mostrar, categoria, depois });
/** O que o servidor aceita de uma vez, e quantas vezes se repete num toque. */
const AVISOS_POR_PEDIDO = 100;
const PEDIDOS_DE_AVISOS = 20;
/** Só quantos há de novo. @param {string} empresaId @returns {Promise<{ novos: number, criticos: number }>} */
export const contarAvisosNovos = async (empresaId) => { const { novos, criticos } = await porta.avisos({ empresa_id: empresaId, mostrar: 'novos', limite: 1 }); return { novos, criticos }; };
/** @param {string} empresaId @param {string[]} ids @param {'ler'|'nao_ler'|'arquivar'|'restaurar'|'adiar'} acao @param {string} [ate] até quando adiar */
export const marcarAvisos = (empresaId, ids, acao, ate) => porta.marcarAvisos({ empresa_id: empresaId, ids, acao, ...(ate ? { ate } : {}) });
/** Todos os novos desta fazenda, também os que a janela ainda não carregou: o que se marca sai da lista de novos. @param {string} empresaId @param {string} [categoria] só os deste tipo */
export const marcarTodosLidos = async (empresaId, categoria = '') => {
  for (let n = 0; n < PEDIDOS_DE_AVISOS; n += 1) {
    const { itens } = await porta.avisos({ empresa_id: empresaId, mostrar: 'novos', categoria, limite: AVISOS_POR_PEDIDO });
    if (!itens.length) return;
    await marcarAvisos(empresaId, itens.map((/** @type {any} */ a) => a.id), 'ler');
    if (itens.length < AVISOS_POR_PEDIDO) return;
  }
};
export const preferenciasDeAviso = () => porta.preferenciasDeAviso();
/** @param {{ desligadas: string[], silencio_de: number|null, silencio_ate: number|null }} p */
export const guardarPreferenciasDeAviso = (p) => porta.guardarPreferenciasDeAviso(p);
