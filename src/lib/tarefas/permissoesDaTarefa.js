/**
 * D-PROD-398 — quem pode o quê na tarefa, do lado do app (o servidor confere de novo: D-PROD-392,
 * `backend/src/modules/lancamentosTarefa/tarefaPermissoes.js`).
 *
 *  - quem GERENCIA (administrador, acesso total ou a tela de Gestão de Tarefas com "editar") faz tudo;
 *  - o RESPONSÁVEL age (iniciar, pausar, concluir…), comenta e anexa nas tarefas dele;
 *  - criar pede "novo"; excluir pede "excluir".
 *
 * Isto só decide o que a tela mostra (o botão que a pessoa não pode usar não aparece).
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { canPerformAction } from '@/lib/permissions';
import { getPermissionDisplayName } from '@/lib/userDisplayName';
import { carregarPermissaoEfetiva, ehAdministrador, getCurrentUser } from '@/services/sessionService';

/** A tela de tarefas nas permissões (módulo e tela), a mesma que o servidor confere. */
export const TELA_DAS_TAREFAS = Object.freeze({ modulo: 'gestao-tarefas', tela: 'gt-lancamentos' });

/**
 * @typedef {{ usuarioId: string|null, nomeUsuario: string, gerencia: boolean, podeCriar: boolean,
 *   podeExcluir: boolean }} AcessoATarefas
 */

/**
 * A regra, pura (sem React): o usuário da sessão e a permissão efetiva dele.
 * @param {any} usuario o usuário atual (`getCurrentUser`) @param {any} permissao a permissão efetiva da conta
 * @returns {AcessoATarefas}
 */
export const acessoATarefas = (usuario, permissao) => {
  const total = ehAdministrador(usuario) || permissao?.is_admin === true;
  const pode = (/** @type {string} */ acao) => total || canPerformAction(permissao, TELA_DAS_TAREFAS.tela, TELA_DAS_TAREFAS.modulo, acao);
  const id = typeof usuario?.id === 'string' && usuario.id ? usuario.id : null;
  return {
    usuarioId: id,
    nomeUsuario: getPermissionDisplayName(permissao, usuario) || usuario?.login || '',
    gerencia: pode('editar'),
    podeCriar: pode('novo'),
    podeExcluir: pode('excluir'),
  };
};

/**
 * O acesso da pessoa às tarefas, lendo a sessão e as permissões como o mapa já lê (as mesmas consultas, então não
 * busca de novo o que o mapa já tem). Sem internet usa o último usuário e a última permissão guardados.
 * @returns {AcessoATarefas}
 */
export const useAcessoATarefas = () => {
  const { data: usuario = null } = useQuery({
    queryKey: ['mapa-geral-user'],
    queryFn: () => getCurrentUser(),
    staleTime: 5 * 60 * 1000,
  });
  const login = usuario?.login || usuario?.email || null;
  const { data: permissao = null } = useQuery({
    queryKey: ['permissao-efetiva', login, usuario?.administrador_fazenda === true],
    queryFn: () => carregarPermissaoEfetiva(usuario),
    enabled: Boolean(login),
    staleTime: 30 * 1000,
  });
  return useMemo(() => acessoATarefas(usuario, permissao), [usuario, permissao]);
};

/**
 * A tarefa é da pessoa (ela é um dos responsáveis)? Vale a lista nova (`responsaveis`), os ids que a tela acabou de
 * gravar (`responsaveis_ids`, ainda sem os nomes) e o responsável antigo (`responsavel_id`).
 * @param {any} tarefa @param {string|null|undefined} usuarioId
 */
export const ehMinhaTarefa = (tarefa, usuarioId) => {
  if (!usuarioId || !tarefa) return false;
  if (Array.isArray(tarefa.responsaveis) && tarefa.responsaveis.some((/** @type {any} */ r) => r?.usuario_id === usuarioId)) return true;
  if (Array.isArray(tarefa.responsaveis_ids) && tarefa.responsaveis_ids.includes(usuarioId)) return true;
  return tarefa.responsavel_id === usuarioId;
};

/**
 * A pessoa pode agir na tarefa (iniciar, pausar, concluir…), comentar e anexar? Quem gerencia, ou um responsável.
 * @param {any} tarefa @param {Partial<AcessoATarefas>|null|undefined} acesso
 */
export const podeAgirNaTarefa = (tarefa, acesso) => Boolean(acesso?.gerencia) || ehMinhaTarefa(tarefa, acesso?.usuarioId);
