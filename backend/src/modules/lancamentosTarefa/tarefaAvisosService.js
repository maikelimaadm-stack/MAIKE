/**
 * D-PROD-436 — aviso de tarefa nova no celular (teste, sem serviço externo).
 *
 * O app conferindo sozinho (a cada ~15 min, mesmo fechado) pergunta: "fui incluído como responsável em alguma tarefa
 * desde a última vez?". A resposta vem do servidor, então só avisa o que já chegou nele (nada de aviso de tarefa que
 * ainda não subiu). Tenant e pessoa sempre do auth_context.
 *
 * Fase de teste: quem lança uma tarefa para si mesmo TAMBÉM é avisado (é assim que o dono testa sozinho). Tirar o
 * aviso de quem lançou fica para a versão definitiva.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { listarInclusoesComoResponsavel } from './tarefaComentarioRepository.js';

/** Tarefa encerrada não vira aviso. */
const ENCERRADAS = new Set(['Concluída', 'Cancelada']);
/** Uma conferência traz no máximo isto (o resto vem na próxima). */
const LIMITE = 20;
/** Mais antigo que isto não avisa (aparelho que ficou dias sem conferir). */
const JANELA_MAXIMA_MS = 3 * 24 * 60 * 60 * 1000;

/** @param {unknown} v @returns {Date|null} */
const dataValida = (v) => {
  if (typeof v !== 'string' || !v.trim()) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** @param {Date|null|undefined} d */
const diaBR = (d) => (d ? new Date(d).toISOString().slice(0, 10).split('-').reverse().join('/') : null);

/**
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{desde?: string}} query
 * @returns {Promise<{agora: string, tarefas: Array<{id: string, titulo: string, local: string|null, prazo: string|null}>}>}
 */
export const avisosDeTarefa = async (contexto, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  const agora = new Date();
  const desdePedido = dataValida(query?.desde);
  // Primeira conferência do aparelho: só marca o ponto de partida (não avisa o que já existia).
  if (!desdePedido) return { agora: agora.toISOString(), tarefas: [] };
  const limiteAntigo = new Date(agora.getTime() - JANELA_MAXIMA_MS);
  const desde = desdePedido < limiteAntigo ? limiteAntigo : desdePedido > agora ? agora : desdePedido;

  const linhas = await listarInclusoesComoResponsavel(auth.clienteId, auth.usuarioId, desde, agora, LIMITE);
  // Com o limite cheio, o próximo ponto de partida é a última inclusão lida (o resto vem na próxima).
  const proximo = linhas.length === LIMITE ? linhas[linhas.length - 1].createdAt : agora;
  const abertas = linhas.filter((l) => l.tarefa && !ENCERRADAS.has(String(l.tarefa.status)));
  if (abertas.length === 0) return { agora: proximo.toISOString(), tarefas: [] };

  /** @type {Map<string, {id: string, titulo: string, local: string|null, prazo: string|null}>} */
  const tarefas = new Map();
  for (const l of abertas) {
    if (tarefas.has(l.tarefa.id)) continue;
    const dia = diaBR(l.tarefa.data_prevista);
    tarefas.set(l.tarefa.id, {
      id: l.tarefa.id,
      titulo: String(l.tarefa.titulo || 'Tarefa').slice(0, 120),
      local: l.tarefa.area_nome ? String(l.tarefa.area_nome).slice(0, 80) : null,
      prazo: dia ? (l.tarefa.hora_prevista ? `${dia} ${l.tarefa.hora_prevista}` : dia) : null,
    });
  }
  return { agora: proximo.toISOString(), tarefas: [...tarefas.values()] };
};
