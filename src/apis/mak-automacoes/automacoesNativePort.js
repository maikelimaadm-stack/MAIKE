/**
 * MAK Studio, automações (D-PROD-737) — a porta HTTP: o andamento na fazenda, montar, simular, publicar, ligar e os
 * lançamentos que elas deixam prontos. Tudo com internet: nada aqui entra na fila de envio.
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';
import { comMotivo, definicoesDoStudio } from '../mak-studio/index.js';

const RESOURCE = 'AutomacaoStudio';
/** @param {string} caminho @param {string} operation @param {Record<string, any>} [opcoes] @returns {Promise<any>} */
const pedir = (caminho, operation, opcoes = {}) =>
  nativeRequest(caminho, { ...opcoes, autenticado: true, somenteRede: true }, { operation, resource: RESOURCE }).catch((e) => { throw comMotivo(e); });
const de = (/** @type {string} */ id) => `/${encodeURIComponent(id)}`;
const naFazenda = (/** @type {string} */ empresaId) => `?empresa_id=${encodeURIComponent(empresaId)}`;

export const automacoesDoStudio = Object.freeze({
  /** O que foi montado e o andamento na fazenda. @param {string} empresaId @returns {Promise<{ automacoes: any[], definicoes: any[] }>} */
  listar: (empresaId) => pedir(`/plataforma/automacoes${naFazenda(empresaId)}`, 'listarAutomacoes'),
  /** O que a pessoa pode citar e quem pode receber. @returns {Promise<{ existe: any, pessoas: Array<{ id: string, nome: string }> }>} */
  montador: () => pedir('/plataforma/automacoes/montador', 'montadorDaAutomacao'),
  /** @param {{ empresa_id: string, documento: any }} p @returns {Promise<{ ok: boolean, problemas: any[], simulacao: any }>} */
  simular: (p) => pedir('/plataforma/automacoes/simular', 'simularAutomacao', { method: 'POST', body: p }),
  /** @param {{ empresa_id: string, operation_id: string, definicao_id: string, ativo: boolean }} p */
  ligar: (p) => pedir('/plataforma/automacoes/ligar', 'ligarAutomacao', { method: 'POST', body: p }),
  /** @param {string} id o andamento, não a definição @param {string} empresaId */
  historico: async (id, empresaId) => /** @type {any[]} */ ((await pedir(`/plataforma/automacoes${de(id)}/historico${naFazenda(empresaId)}`, 'historicoDaAutomacao')).rodadas),

  /** @param {string} empresaId @param {{ modulo_id?: string, registro_id?: string }} [de] só as deste módulo criado, ou deste registro dele */
  propostas: async (empresaId, de = {}) => /** @type {any[]} */ ((await pedir(`/plataforma/propostas${naFazenda(empresaId)}${Object.entries(de).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('')}`, 'listarPropostas')).propostas),
  /** Grava pela rota do próprio lançamento, com a sessão de quem confirma. @param {string} id @param {string} empresaId @returns {Promise<{ confirmada: boolean, motivo?: string }>} */
  confirmar: (id, empresaId) => pedir(`/plataforma/propostas${de(id)}/confirmar`, 'confirmarProposta', { method: 'POST', body: { empresa_id: empresaId } }),
  /** @param {string} id @param {string} empresaId */
  recusar: (id, empresaId) => pedir(`/plataforma/propostas${de(id)}/recusar`, 'recusarProposta', { method: 'POST', body: { empresa_id: empresaId } }),

  // A regra é uma definição como as outras: rascunho, versões e publicação são as do Studio.
  abrir: definicoesDoStudio.abrir,
  criar: definicoesDoStudio.criar,
  publicar: definicoesDoStudio.publicar,
  voltar: definicoesDoStudio.voltar,
  mudarSituacao: definicoesDoStudio.mudarSituacao,
  /** @param {{ operation_id: string, empresa_id?: string, id: string, versao: number, documento: any }} p */
  trocar: ({ id, ...p }) => pedir(`/studio/definicoes${de(id)}/rascunho`, 'trocarRascunhoDaAutomacao', { method: 'PUT', body: p }),
});
