/**
 * D-PROD-389 — quem pode o quê na tarefa (substitui o "só acesso total" de antes para as rotas das tarefas).
 *
 *  - quem GERENCIA: acesso total (administrador real ou `is_admin`) OU a tela de gestão de tarefas com "editar" → tudo;
 *  - criar: acesso total OU a tela com "novo";
 *  - editar os campos da tarefa (inclusive prazo e responsáveis): só quem gerencia;
 *  - agir (iniciar, pausar…), comentar e anexar: quem gerencia OU um dos responsáveis da tarefa;
 *  - excluir anexo: quem gerencia OU o autor do anexo;
 *  - excluir a tarefa de vez: acesso total OU a tela com "excluir" (e só sem execução — o serviço confere);
 *  - ver: quem está autenticado (como antes).
 *
 * `podeNaTarefa` é pura (testável sem banco); a autorização (`aut`) vem de `carregarAutorizacao`, relida do banco.
 */

import { AppError } from '../../shared/errors/AppError.js';
import { TELAS, acessoTotal, autorizar, telaPermite } from '../../shared/auth/autorizacaoTela.js';

export const TELA_TAREFAS = TELAS.GESTAO_TAREFAS;

/** Operações da tarefa. */
export const OPERACOES_TAREFA = Object.freeze(['ver', 'criar', 'editar', 'agir', 'comentar', 'anexar', 'excluir_anexo', 'excluir']);

/** @param {any} aut */
export const gerenciaTarefas = (aut) => acessoTotal(aut) || telaPermite(aut, TELA_TAREFAS, 'editar');

/**
 * A regra, pura.
 * @param {any} aut resultado de `carregarAutorizacao`
 * @param {string} operacao uma de OPERACOES_TAREFA
 * @param {{ ehResponsavel?: boolean, ehAutor?: boolean }} [sobre] o que se sabe da tarefa (ou do anexo)
 * @returns {boolean}
 */
export const podeNaTarefa = (aut, operacao, { ehResponsavel = false, ehAutor = false } = {}) => {
  if (!aut?.ativo) return false;
  switch (operacao) {
    case 'ver':
      return true;
    case 'criar':
      return acessoTotal(aut) || telaPermite(aut, TELA_TAREFAS, 'novo');
    case 'excluir':
      return acessoTotal(aut) || telaPermite(aut, TELA_TAREFAS, 'excluir');
    case 'editar':
      return gerenciaTarefas(aut);
    case 'agir':
    case 'comentar':
    case 'anexar':
      return gerenciaTarefas(aut) || ehResponsavel;
    case 'excluir_anexo':
      return gerenciaTarefas(aut) || ehAutor;
    default:
      return false;
  }
};

/** @param {string} operacao @param {string} [tarefaId] */
export const tarefaSemPermissao = (operacao, tarefaId) =>
  new AppError('TAREFA_SEM_PERMISSAO', 'você não pode fazer isso nesta tarefa: só quem gerencia as tarefas ou um dos responsáveis dela', {
    details: { operacao, ...(tarefaId ? { tarefa_id: tarefaId } : {}) },
  });

/**
 * Campos do PATCH que são "agir" (o app antigo muda o status, soma fotos e grava histórico por ele), e não edição.
 * O PATCH só com eles passa pela guarda e o serviço confere se a pessoa é responsável.
 */
export const CAMPOS_PATCH_DE_ACAO = Object.freeze([
  'status', 'data_inicio', 'data_conclusao', 'observacoes_conclusao', 'fotos_adicionar',
  'historico_evento', 'historico_descricao', 'historico_data_evento', 'versao_esperada',
]);

/** O corpo do PATCH só traz campos de ação? @param {unknown} corpo */
export const patchSoDeAcao = (corpo) =>
  Boolean(corpo) && typeof corpo === 'object' && !Array.isArray(corpo) &&
  Object.keys(/** @type {object} */ (corpo)).every((k) => CAMPOS_PATCH_DE_ACAO.includes(k));

/** preHandler: criar tarefa (403 ACAO_NAO_PERMITIDA). */
export const guardaCriarTarefa = () =>
  autorizar((_req, aut) => (podeNaTarefa(aut, 'criar') ? true : { tela: TELA_TAREFAS.tela, acao: 'novo' }));

/** preHandler: excluir tarefa de vez (403 ACAO_NAO_PERMITIDA). */
export const guardaExcluirTarefa = () =>
  autorizar((_req, aut) => (podeNaTarefa(aut, 'excluir') ? true : { tela: TELA_TAREFAS.tela, acao: 'excluir' }));

/**
 * preHandler do PATCH: quem gerencia passa; o corpo só de ação também passa (o serviço confere o responsável);
 * qualquer edição de campo de quem não gerencia → 403 ACAO_NAO_PERMITIDA.
 */
export const guardaEditarTarefa = () =>
  autorizar((req, aut) => (podeNaTarefa(aut, 'editar') || (aut?.ativo && patchSoDeAcao(req?.body)) ? true : { tela: TELA_TAREFAS.tela, acao: 'editar' }));

/** preHandler: apagar uma linha do histórico à mão (só quem gerencia). */
export const guardaGerenciarTarefas = () =>
  autorizar((_req, aut) => (gerenciaTarefas(aut) ? true : { tela: TELA_TAREFAS.tela, acao: 'editar' }));
