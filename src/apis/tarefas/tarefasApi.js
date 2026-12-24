/** API do módulo Tarefas georreferenciadas do mapa (P1.2). */

import { runProviderCall, assertArgument } from '../_core/normalizeApiError.js';
import { sincronizarReferencias } from '@/apis/referencias';
import { grupoAtividadePort } from './grupoAtividadeNativePort.js';
import { tipoTarefaPort } from './tipoTarefaNativePort.js';
import { tipoAtividadePort } from './tipoAtividadeNativePort.js';
import { modeloProcessoPort } from './modeloProcessoNativePort.js';
import { processoAreaPort } from './processoAreaNativePort.js';
import { lancamentoTarefaPort } from './lancamentoTarefaNativePort.js';
import { historicoLancamentoTarefaPort } from './historicoLancamentoTarefaNativePort.js';
import { operacoesDaTarefa } from './lancamentoTarefaNativePort.js';
import {
  acoesNaFilaDaTarefa,
  comAcoesDoAparelho,
  comentarioDaFila,
  comentariosDoAparelho,
  previaDoArquivo,
} from './tarefaAcoesNativePort.js';
import { eBlob } from '@/lib/arquivos/conteudoBinario';
import { ApiError, API_ERROR_CODES, getApiErrorMessage, isApiError } from '../_core/ApiError.js';
import { enviarOuGuardar } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { TIPO_ACAO_TAREFA, TIPO_COMENTARIO_TAREFA } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';
import { todasAsPaginas } from '@/lib/todasAsPaginas';
import {
  ACOES_TAREFA,
  STATUS_TAREFA,
  aplicarAcaoLocal,
  exigenciaDaAcao,
  normalizarStatus,
  rotuloDaAcao,
  transicaoPermitida,
} from '@/lib/tarefas/regrasDaTarefa';
import { t } from '@/lib/i18n';

const RESOURCE = 'Tarefa';
const isId = (valor) => typeof valor === 'string' && valor.trim().length > 0;
const isObjeto = (valor) => Boolean(valor) && typeof valor === 'object' && !Array.isArray(valor);
const comoLista = (registros) => (Array.isArray(registros) ? registros : []);
const ctx = (operation) => ({ operation, resource: RESOURCE });

export const HISTORICO_DEFAULT_ORDER = '-created_date';
export const HISTORICO_DEFAULT_LIMIT = 500;

/**
 * D-PROD-398: a lista já vem com as ações feitas no aparelho que ainda não chegaram ao servidor (Iniciar sem
 * internet → a tarefa aparece "Em Andamento" na hora), ver `comAcoesDoAparelho`. Vale para todas as telas que leem a
 * lista (mapa, painel de tarefas, gestão), com e sem internet.
 */
export { comAcoesDoAparelho };

export const listLancamentos = async (_opcoes = {}) => comAcoesDoAparelho(await listLancamentosDoServidor());

/**
 * A lista como o servidor (ou a cópia guardada dele) respondeu, SEM as ações do aparelho. É a que vai para a cópia do
 * mapa: a cópia guarda só o que o servidor disse, e as ações que esperam envio entram na visão (achado 3.3 da revisão
 * do SQLite: com elas gravadas na cópia, a 2ª ação da mesma tarefa não aparecia até o servidor responder).
 */
export const listLancamentosDoServidor = async () =>
  comoLista(await runProviderCall(() => lancamentoTarefaPort.list(), ctx('listLancamentos')));

export const createLancamento = async (dados) => {
  const contexto = ctx('createLancamento');
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => lancamentoTarefaPort.create(dados), contexto);
};

export const updateLancamento = async (id, dados) => {
  const contexto = ctx('updateLancamento');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => lancamentoTarefaPort.update(id, dados), { ...contexto, details: { id } });
};

export const deleteLancamento = async (id) => {
  const contexto = ctx('deleteLancamento');
  assertArgument(isId(id), 'id', contexto);
  return runProviderCall(() => lancamentoTarefaPort.delete(id), { ...contexto, details: { id } });
};

export const listHistorico = async (opcoes = {}) => {
  const contexto = ctx('listHistorico');
  const limite = opcoes.limit ?? HISTORICO_DEFAULT_LIMIT;
  return comoLista(await runProviderCall(() => historicoLancamentoTarefaPort.list(limite), contexto));
};

export const createHistorico = async (dados) => {
  const contexto = ctx('createHistorico');
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => historicoLancamentoTarefaPort.create(dados), contexto);
};

export const deleteHistorico = async (id) => {
  const contexto = ctx('deleteHistorico');
  assertArgument(isId(id), 'id', contexto);
  return runProviderCall(() => historicoLancamentoTarefaPort.delete(id), { ...contexto, details: { id } });
};

export const listTipos = async (_opcoes = {}) =>
  comoLista(await runProviderCall(() => tipoTarefaPort.list(), ctx('listTipos')));

export const listGrupos = async (_opcoes = {}) =>
  comoLista(await runProviderCall(() => grupoAtividadePort.list(), ctx('listGrupos')));

// ── Cadastro de grupos e tipos (P1.4) ─────────────────────────────────────

export const createGrupo = async (dados) => {
  const contexto = ctx('createGrupo');
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => grupoAtividadePort.create(dados), contexto);
};

export const updateGrupo = async (id, dados) => {
  const contexto = ctx('updateGrupo');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => grupoAtividadePort.update(id, dados), { ...contexto, details: { id } });
};

export const deleteGrupo = async (id) => {
  const contexto = ctx('deleteGrupo');
  assertArgument(isId(id), 'id', contexto);
  return runProviderCall(() => grupoAtividadePort.delete(id), { ...contexto, details: { id } });
};

export const createTipo = async (dados) => {
  const contexto = ctx('createTipo');
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => tipoTarefaPort.create(dados), contexto);
};

export const updateTipo = async (id, dados) => {
  const contexto = ctx('updateTipo');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => tipoTarefaPort.update(id, dados), { ...contexto, details: { id } });
};

export const deleteTipo = async (id) => {
  const contexto = ctx('deleteTipo');
  assertArgument(isId(id), 'id', contexto);
  return runProviderCall(() => tipoTarefaPort.delete(id), { ...contexto, details: { id } });
};

// ── ATIVIDADES-A: cadastro de tipos de atividade (escrita só com internet) ──

export const listTiposAtividade = async () =>
  comoLista(await runProviderCall(() => tipoAtividadePort.list(), ctx('listTiposAtividade')));

export const createTipoAtividade = async (dados) => {
  const contexto = ctx('createTipoAtividade');
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => tipoAtividadePort.create(dados), contexto);
};

export const updateTipoAtividade = async (id, dados) => {
  const contexto = ctx('updateTipoAtividade');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => tipoAtividadePort.update(id, dados), { ...contexto, details: { id } });
};

export const deleteTipoAtividade = async (id) => {
  const contexto = ctx('deleteTipoAtividade');
  assertArgument(isId(id), 'id', contexto);
  return runProviderCall(() => tipoAtividadePort.delete(id), { ...contexto, details: { id } });
};

// ── ATIVIDADES-B: cadastro de modelos de processo (escrita só com internet) ──

export const listModelosProcesso = async () =>
  comoLista(await runProviderCall(() => modeloProcessoPort.list(), ctx('listModelosProcesso')));

export const createModeloProcesso = async (dados) => {
  const contexto = ctx('createModeloProcesso');
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => modeloProcessoPort.create(dados), contexto);
};

export const updateModeloProcesso = async (id, dados) => {
  const contexto = ctx('updateModeloProcesso');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => modeloProcessoPort.update(id, dados), { ...contexto, details: { id } });
};

export const deleteModeloProcesso = async (id) => {
  const contexto = ctx('deleteModeloProcesso');
  assertArgument(isId(id), 'id', contexto);
  return runProviderCall(() => modeloProcessoPort.delete(id), { ...contexto, details: { id } });
};

// ── ATIVIDADES-C: processos na área (só com internet, sem fila) ──

export const listProcessosArea = async (empresaId) => {
  const contexto = ctx('listProcessosArea');
  assertArgument(isId(empresaId), 'empresaId', contexto);
  return comoLista(await runProviderCall(() => processoAreaPort.list(empresaId), contexto));
};

/** D-PROD-874: uma página, com os filtros e a busca feitos no conjunto inteiro. @param {Parameters<typeof processoAreaPort.paginar>[0]} pedido */
export const listPaginaProcessosArea = async (pedido) => {
  const contexto = ctx('listPaginaProcessosArea');
  assertArgument(isId(pedido?.empresaId), 'empresaId', contexto);
  return runProviderCall(() => processoAreaPort.paginar(pedido), contexto);
};

/** D-PROD-874: a lista inteira guardada no aparelho é relida por trás, depois de uma gravação. @param {string} empresaId */
export const renovarCopiaProcessosArea = (empresaId) => processoAreaPort.renovarCopia(empresaId, { gravou: true });

/** Aplica o modelo nas áreas: o servidor devolve a lista dos processos criados (1 por área). */
export const createProcessosArea = async (dados) => {
  const contexto = ctx('createProcessosArea');
  assertArgument(isObjeto(dados), 'dados', contexto);
  return comoLista(await runProviderCall(() => processoAreaPort.create(dados), contexto));
};

export const updateProcessoArea = async (id, dados) => {
  const contexto = ctx('updateProcessoArea');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => processoAreaPort.update(id, dados), { ...contexto, details: { id } });
};

export const cancelarProcessoArea = async (id, motivo) => {
  const contexto = ctx('cancelarProcessoArea');
  assertArgument(isId(id), 'id', contexto);
  return runProviderCall(() => processoAreaPort.cancelar(id, motivo), { ...contexto, details: { id } });
};

export const deleteProcessoArea = async (id) => {
  const contexto = ctx('deleteProcessoArea');
  assertArgument(isId(id), 'id', contexto);
  return runProviderCall(() => processoAreaPort.delete(id), { ...contexto, details: { id } });
};

// ── ATIVIDADES-D: lançar a etapa (só com internet, sem fila). Toda escrita devolve o processo inteiro. ──

// ── ATIVIDADES-G1: lançamento avulso (pasto + tipo, sem planejamento). Lançar, também sem internet (D-PROD-691). ──

export const listarAtividadesAvulsas = async (filtros) => {
  const contexto = ctx('listarAtividadesAvulsas');
  assertArgument(isId(filtros?.empresaId), 'empresaId', contexto);
  return comoLista(await runProviderCall(() => processoAreaPort.listAvulsos(filtros), { ...contexto, details: { empresaId: filtros.empresaId } }));
};

export const lancarAtividadeAvulsa = async (dados) => {
  const contexto = ctx('lancarAtividadeAvulsa');
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => processoAreaPort.lancarAvulso(dados), contexto);
};

/** D-PROD-561: o lançamento sem planejamento em vários pastos de uma vez. */
export const lancarAtividadeAvulsaLote = async (dados) => {
  const contexto = ctx('lancarAtividadeAvulsaLote');
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => processoAreaPort.lancarAvulsoLote(dados), contexto);
};

export const editarAtividadeAvulsa = async (id, dados) => {
  const contexto = ctx('editarAtividadeAvulsa');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => processoAreaPort.editarAvulso(id, dados), { ...contexto, details: { id } });
};

export const excluirAtividadeAvulsa = async (id) => {
  const contexto = ctx('excluirAtividadeAvulsa');
  assertArgument(isId(id), 'id', contexto);
  return runProviderCall(() => processoAreaPort.excluirAvulso(id), { ...contexto, details: { id } });
};

export const lancarApontamentoProcessoArea = async (id, etapaId, dados) => {
  const contexto = ctx('lancarApontamentoProcessoArea');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isId(etapaId), 'etapaId', contexto);
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => processoAreaPort.lancarApontamento(id, etapaId, dados), { ...contexto, details: { id, etapaId } });
};

export const editarApontamentoProcessoArea = async (id, apontamentoId, dados) => {
  const contexto = ctx('editarApontamentoProcessoArea');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isId(apontamentoId), 'apontamentoId', contexto);
  assertArgument(isObjeto(dados), 'dados', contexto);
  return runProviderCall(() => processoAreaPort.editarApontamento(id, apontamentoId, dados), {
    ...contexto,
    details: { id, apontamentoId },
  });
};

export const excluirApontamentoProcessoArea = async (id, apontamentoId) => {
  const contexto = ctx('excluirApontamentoProcessoArea');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isId(apontamentoId), 'apontamentoId', contexto);
  return runProviderCall(() => processoAreaPort.excluirApontamento(id, apontamentoId), {
    ...contexto,
    details: { id, apontamentoId },
  });
};

export const pularEtapaProcessoArea = async (id, etapaId, motivo) => {
  const contexto = ctx('pularEtapaProcessoArea');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isId(etapaId), 'etapaId', contexto);
  assertArgument(isId(motivo), 'motivo', contexto);
  return runProviderCall(() => processoAreaPort.pularEtapa(id, etapaId, motivo), { ...contexto, details: { id, etapaId } });
};

export const desfazerPuloEtapaProcessoArea = async (id, etapaId) => {
  const contexto = ctx('desfazerPuloEtapaProcessoArea');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isId(etapaId), 'etapaId', contexto);
  return runProviderCall(() => processoAreaPort.desfazerPulo(id, etapaId), { ...contexto, details: { id, etapaId } });
};

export const reabrirEtapaProcessoArea = async (id, etapaId) => {
  const contexto = ctx('reabrirEtapaProcessoArea');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isId(etapaId), 'etapaId', contexto);
  return runProviderCall(() => processoAreaPort.reabrirEtapa(id, etapaId), { ...contexto, details: { id, etapaId } });
};

/** Troca a lista inteira de produtos previstos da etapa do planejamento; devolve o processo inteiro. */
export const trocarProdutosPrevistosProcessoArea = async (id, etapaId, produtos) => {
  const contexto = ctx('trocarProdutosPrevistosProcessoArea');
  assertArgument(isId(id), 'id', contexto);
  assertArgument(isId(etapaId), 'etapaId', contexto);
  assertArgument(Array.isArray(produtos), 'produtos', contexto);
  return runProviderCall(() => processoAreaPort.trocarProdutosPrevistos(id, etapaId, produtos), { ...contexto, details: { id, etapaId } });
};

// ── ATIVIDADES-E1: as opções do formulário (produto da fazenda e depósito) para o planejamento e o Lançar. ──

/** @param {string} empresaId */
export const listarOpcoesProdutosProcesso = async (empresaId) => {
  const contexto = ctx('opcoesProdutosProcessoArea');
  assertArgument(isId(empresaId), 'empresaId', contexto);
  return todasAsPaginas((cursor) => runProviderCall(() => processoAreaPort.opcoesProdutos(empresaId, cursor), { ...contexto, details: { empresaId } }));
};

// ── ATIVIDADES-E2: máquinas, implementos e funcionários da fazenda; a leitura da máquina na data. ──

const PAGINAS_MAXIMAS_RECURSOS = 20;

/** @param {'maquinas'|'implementos'|'funcionarios'|'centros-custo'} lista @param {string} empresaId */
export const listarOpcoesRecursosProcesso = async (lista, empresaId) => {
  const contexto = ctx('opcoesRecursosProcessoArea');
  assertArgument(['maquinas', 'implementos', 'funcionarios', 'centros-custo'].includes(lista), 'lista', contexto);
  assertArgument(isId(empresaId), 'empresaId', contexto);
  return todasAsPaginas((cursor) => runProviderCall(() => processoAreaPort.opcoesRecursos(lista, empresaId, cursor), { ...contexto, details: { lista, empresaId } }), PAGINAS_MAXIMAS_RECURSOS);
};

/** @param {string} bemId @param {string} data @param {string|null} [apontamentoId] */
export const lerLeituraMaquinaProcesso = async (bemId, data, apontamentoId = null) => {
  const contexto = ctx('leituraMaquinaProcessoArea');
  assertArgument(isId(bemId), 'bemId', contexto);
  assertArgument(isId(data), 'data', contexto);
  return runProviderCall(() => processoAreaPort.leituraDaMaquina(bemId, data, apontamentoId), { ...contexto, details: { bemId, data } });
};

export const listarOpcoesLocaisProcesso = async () => {
  const contexto = ctx('opcoesLocaisProcessoArea');
  return todasAsPaginas((cursor) => runProviderCall(() => processoAreaPort.opcoesLocais(cursor), contexto));
};

/**
 * Sincroniza referências denormalizadas após renomear um cadastro de tarefa.
 *
 * O nome da entidade vem de um catálogo fechado — o chamador não escreve nome
 * de entidade nem de function.
 */
const ENTIDADES_SINCRONIZAVEIS = Object.freeze({
  GrupoAtividade: 'GrupoAtividade',
  TipoTarefa: 'TipoTarefa',
});

export const sincronizarReferenciasTarefa = async ({ entidade, data, oldData }) => {
  const contexto = ctx('sincronizarReferenciasTarefa');
  const nome = ENTIDADES_SINCRONIZAVEIS[entidade];
  assertArgument(Boolean(nome), 'entidade', contexto);
  assertArgument(isObjeto(data), 'data', contexto);
  return runProviderCall(
    () =>
      sincronizarReferencias({
        event: { type: 'update', entity_name: nome },
        data,
        old_data: oldData ?? null,
      }),
    contexto
  );
};

// ── D-PROD-398: ações, comentários e anexos da tarefa (com e sem internet) ──────────────────────────

/**
 * Consultas que as telas releem depois de uma ação ou comentário que CHEGOU ao servidor (estado 'enviado'). Quem
 * chama invalida (o React Query fica na tela):
 *   for (const chave of CONSULTAS_DAS_TAREFAS) queryClient.invalidateQueries({ queryKey: chave });
 *   queryClient.invalidateQueries({ queryKey: consultaDoHistoricoDaTarefa(id) });
 *   queryClient.invalidateQueries({ queryKey: consultaDosComentariosDaTarefa(id) });
 * Sem internet ('aguardando') as mesmas releituras já mostram o novo estado (a lista junta a fila do aparelho); quando
 * a fila sobe, o motor avisa o mapa ("atualizar-mapa" com `tarefas` e `historicoTarefa`).
 */
export const CONSULTAS_DAS_TAREFAS = Object.freeze([
  Object.freeze(['tarefas-mapa']),
  Object.freeze(['mapa-tarefas']),
  Object.freeze(['gestao-tarefas-unificada']),
]);
/** @param {string} tarefaId */
export const consultaDoHistoricoDaTarefa = (tarefaId) => ['historico-tarefa-detalhe', tarefaId];
/** @param {string} tarefaId */
export const consultaDosComentariosDaTarefa = (tarefaId) => ['comentarios-tarefa', tarefaId];

/**
 * Relê tudo o que a ação ou o comentário mudou (atalho para as consultas acima).
 * @param {{ invalidateQueries: (f: { queryKey: readonly unknown[] }) => unknown }} queryClient @param {string} [tarefaId]
 */
export const relerDepoisDaTarefa = (queryClient, tarefaId) => {
  for (const chave of CONSULTAS_DAS_TAREFAS) queryClient.invalidateQueries({ queryKey: chave });
  if (tarefaId) {
    queryClient.invalidateQueries({ queryKey: consultaDoHistoricoDaTarefa(tarefaId) });
    queryClient.invalidateQueries({ queryKey: consultaDosComentariosDaTarefa(tarefaId) });
  }
};

/** Limites do comentário (os mesmos do servidor). */
export const LIMITES_DO_COMENTARIO = Object.freeze({ anexos: 3, audioSegundos: 180, audioBytes: 2 * 1024 * 1024 });

/**
 * Erro da tarefa feito no aparelho, no mesmo formato da recusa do servidor (`cause.code` e `cause.message`), para a
 * tela mostrar com `mensagemDoErroDaTarefa`.
 * @param {string} codigo @param {string} mensagem @param {string} operation
 */
const erroDaTarefa = (codigo, mensagem, operation) =>
  new ApiError(API_ERROR_CODES.INVALID_ARGUMENT, {
    operation,
    resource: RESOURCE,
    details: { codigo },
    cause: { code: codigo, message: mensagem },
  });

const semInternetAgora = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * O texto para a pessoa, de qualquer erro das ações, comentários e anexos da tarefa: a mensagem do servidor quando
 * ele recusou ("para cancelar a tarefa, escreva o motivo"), a do aparelho nas conferências locais, e "sem internet"
 * quando não houve resposta.
 * @param {unknown} erro
 * @returns {string}
 */
export const mensagemDoErroDaTarefa = (erro) => {
  const causa = /** @type {any} */ (erro)?.cause;
  if (typeof causa?.code === 'string' && typeof causa?.message === 'string' && causa.message.trim()) {
    const t = causa.message.trim();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  const codigo = /** @type {any} */ (erro)?.code;
  if (codigo === API_ERROR_CODES.PROVIDER_UNAVAILABLE) return t("activities.semInternetAgoraTenteDeNovoQuando", "Sem internet agora. Tente de novo quando tiver sinal.");
  if (isApiError(erro)) return getApiErrorMessage(erro, t("activities.naoDeuCertoTenteDeNovo", "Não deu certo. Tente de novo."));
  const texto = /** @type {any} */ (erro)?.message;
  return typeof texto === 'string' && texto.trim() ? texto.trim() : t("activities.naoDeuCertoTenteDeNovo", "Não deu certo. Tente de novo.");
};

/** @param {unknown} v */
const textoOuNull = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Executa uma ação na tarefa (iniciar, pausar, retomar, concluir, reabrir, cancelar).
 *
 * Pelo motor de sincronização (tipo `tarefa.acao`, recurso `tarefa:<id>`): com internet vai direto ao servidor e
 * volta a tarefa como o servidor gravou (`estado: 'enviado'`); sem internet (ou se a rede cair no meio) fica na fila
 * do aparelho e volta a tarefa já com a ação aplicada (`estado: 'aguardando'`, `_isOffline: true`) — a lista também
 * já a mostra assim (`listLancamentos`). Ações da mesma tarefa saem na ordem em que foram feitas. Tarefa criada sem
 * internet que ainda não subiu: a ação espera a criação.
 *
 * Confere no aparelho, antes de gravar, se a ação vale no estado da tarefa e se o texto obrigatório veio (concluir:
 * `observacao`; reabrir e cancelar: `motivo`). Com internet e recusa do servidor (409 transição, 403 sem permissão,
 * 400 texto obrigatório), o erro volta para a tela: use `mensagemDoErroDaTarefa(erro)`.
 *
 * Depois de 'enviado', quem chama relê as consultas (`relerDepoisDaTarefa`).
 *
 * @param {Record<string, any>} tarefa a tarefa como a tela a tem (id, status, titulo, empresa_id…)
 * @param {{ acao: string, motivo?: string|null, observacao?: string|null, fotos_adicionar?: Array<Blob|string> }} dados
 *   `fotos_adicionar`: as fotos para SOMAR às da tarefa (ex.: as fotos da conclusão) — o arquivo (Blob), que fica
 *   guardado como arquivo na fila e vira `data:` só no envio; endereço em texto também vale
 * @returns {Promise<{ estado: 'enviado'|'aguardando', tarefa: Record<string, any>, operationId: string }>}
 */
export const executarAcaoTarefa = async (tarefa, dados) => {
  const contexto = ctx('executarAcaoTarefa');
  assertArgument(isObjeto(tarefa) && isId(tarefa.id), 'tarefa', contexto);
  assertArgument(isObjeto(dados) && ACOES_TAREFA.includes(String(dados.acao)), 'acao', contexto);
  const acao = String(dados.acao);
  // A tarefa criada no aparelho ainda sem estado nasce Pendente (o servidor faz o mesmo).
  const status = normalizarStatus(tarefa.status) || STATUS_TAREFA.PENDENTE;
  if (!transicaoPermitida(status, acao)) {
    throw erroDaTarefa(
      'TAREFA_TRANSICAO_INVALIDA',
      t("activities.naoDaParaUmaTarefa", "não dá para {{acao}} uma tarefa {{status}}", { acao: rotuloDaAcao(acao).toLowerCase(), status: String(status || 'sem situação').toLowerCase() }),
      contexto.operation
    );
  }
  const motivo = textoOuNull(dados.motivo);
  const observacao = textoOuNull(dados.observacao);
  const exige = exigenciaDaAcao(acao);
  if (exige.obrigatorio && exige.campo === 'motivo' && !motivo) {
    throw erroDaTarefa('TAREFA_MOTIVO_OBRIGATORIO', `para ${rotuloDaAcao(acao).toLowerCase()} a tarefa, escreva o motivo`, contexto.operation);
  }
  if (exige.obrigatorio && exige.campo === 'observacao' && !observacao) {
    throw erroDaTarefa('TAREFA_OBSERVACAO_OBRIGATORIA', 'para concluir a tarefa, escreva o que foi feito', contexto.operation);
  }
  const fotos = Array.isArray(dados.fotos_adicionar) ? dados.fotos_adicionar.filter((f) => (typeof f === 'string' && f) || eBlob(f)) : [];
  const payload = {
    tarefa_id: tarefa.id,
    empresa_id: tarefa.empresa_id ?? null,
    titulo: typeof tarefa.titulo === 'string' ? tarefa.titulo : null,
    acao,
    // A hora em que a pessoa tocou no botão (sem internet, a ação sobe depois com a hora certa).
    data_evento: new Date().toISOString(),
    motivo,
    observacao,
    ...(fotos.length ? { fotos_adicionar: fotos } : {}),
  };
  const r = await enviarOuGuardar(TIPO_ACAO_TAREFA, payload, {
    empresaId: tarefa.empresa_id ?? null,
    rotulo: t("activities.tarefa2", "Tarefa {{titulo}}: {{acao}}", { titulo: payload.titulo || t("activities.semTitulo", "sem título"), acao: rotuloDaAcao(acao) }),
  });
  if (r.estado === 'enviado' && isObjeto(r.resultado)) {
    return { estado: 'enviado', tarefa: /** @type {Record<string, any>} */ (r.resultado), operationId: r.operationId };
  }
  // Na tela, as fotos da conclusão aparecem já (a foto guardada vira uma prévia; ver `previaDoArquivo`).
  const fotosNaTela = fotos.map((f, i) => (typeof f === 'string' ? f : previaDoArquivo(`${r.operationId}:${i}`, f))).filter(Boolean);
  const local = { ...aplicarAcaoLocal({ ...tarefa, status }, { ...payload, fotos_adicionar: fotosNaTela }) };
  if (r.estado === 'enviado') return { estado: 'enviado', tarefa: local, operationId: r.operationId };
  return {
    estado: 'aguardando',
    tarefa: { ...local, _isOffline: true, _acoesAguardando: Number(tarefa._acoesAguardando ?? 0) + 1 },
    operationId: r.operationId,
  };
};

/**
 * As ações desta tarefa que ainda não chegaram ao servidor, na ordem (para o histórico mostrar "Aguardando envio").
 * Cada uma: { operationId, acao, evento ('Início', 'Pausa'…), motivo, observacao, data_evento, criado_em, estado }
 * — `estado` 'pendente' (sobe quando tiver internet) ou 'atencao' (o servidor recusou; ver a janela Sincronização).
 * @param {string} tarefaId
 */
export const acoesAguardandoDaTarefa = async (tarefaId) => {
  try {
    return await acoesNaFilaDaTarefa(tarefaId);
  } catch {
    return [];
  }
};

/**
 * @typedef {{ id: string, tipo: 'foto'|'audio', url: string, nome?: string|null, duracao_segundos?: number|null,
 *   tamanho_bytes?: number|null, mime?: string|null }} AnexoDoComentario
 * @typedef {{ id: string, tarefa_id: string, autor_id: string|null, autor_nome: string|null, texto: string|null,
 *   created_date: string, createdAt?: string, anexos: AnexoDoComentario[], _aguardando?: boolean, _atencao?: boolean }} Comentario
 */

/** A leitura falhou por falta de rede ou porque a tarefa ainda não está no servidor (criada sem internet)? @param {unknown} erro */
const leituraSemComoResponder = (erro) => {
  const e = /** @type {any} */ (erro);
  if (e?.code === API_ERROR_CODES.PROVIDER_UNAVAILABLE || e?.code === API_ERROR_CODES.ATTACHMENT_OWNER_INVALID) return true;
  return /(^|_)NOT_FOUND$/.test(String(e?.cause?.code ?? ''));
};

/** @param {any} c */
const dataDoComentario = (c) => String(c?.created_date ?? c?.createdAt ?? '');

/**
 * Os comentários da tarefa, do mais antigo para o mais novo.
 *
 * Com internet, do servidor; a resposta fica guardada no aparelho e volta sem internet (o `nativeRequest` guarda toda
 * leitura: a tarefa aberta uma vez com internet mostra os comentários depois sem internet). Junta os comentários que
 * esperam envio (`_aguardando: true`; recusados também com `_atencao: true`) e os confirmados há pouco que a cópia
 * guardada ainda não tem. Sem internet e sem cópia, volta só os do aparelho.
 * @param {string} tarefaId
 * @returns {Promise<Comentario[]>}
 */
export const listarComentariosTarefa = async (tarefaId) => {
  const contexto = ctx('listarComentariosTarefa');
  assertArgument(isId(tarefaId), 'tarefaId', contexto);
  /** @type {any[]} */
  let doServidor = [];
  try {
    doServidor = comoLista(await runProviderCall(() => operacoesDaTarefa.listarComentarios(tarefaId), { ...contexto, details: { id: tarefaId } }));
  } catch (erro) {
    if (!leituraSemComoResponder(erro)) throw erro;
  }
  let doAparelho = { aguardando: /** @type {any[]} */ ([]), confirmados: /** @type {any[]} */ ([]) };
  try {
    doAparelho = await comentariosDoAparelho(tarefaId);
  } catch {
    // a fila do aparelho não abriu: fica a lista do servidor
  }
  const ids = new Set(doServidor.map((c) => String(c?.id)));
  const extras = [...doAparelho.confirmados, ...doAparelho.aguardando].filter((c) => {
    const id = String(c?.id);
    if (ids.has(id)) return false;
    ids.add(id);
    return true;
  });
  return [...doServidor, ...extras].sort((a, b) => {
    const da = dataDoComentario(a);
    const db = dataDoComentario(b);
    if (da !== db) return da < db ? -1 : 1;
    return String(a?.id) < String(b?.id) ? -1 : 1;
  });
};

/**
 * Comenta na tarefa: texto e/ou até 3 anexos (foto ou áudio; áudio até 180 s e 2 MB).
 *
 * Pelo motor (tipo `tarefa.comentario`, recurso `tarefa:<id>`), com o id do comentário gerado no aparelho (reenviar
 * não duplica). Com internet volta o comentário do servidor (`estado: 'enviado'`); sem internet, o comentário com
 * `_aguardando: true` (`estado: 'aguardando'`). `autor_id`/`autor_nome` (opcionais, de `useAcessoATarefas`) só servem
 * para mostrar o comentário que ainda espera envio; o servidor grava o autor pela sessão.
 *
 * @param {Record<string, any>} tarefa
 * Cada anexo leva o ARQUIVO (`arquivo`: o Blob da foto ou do áudio), que fica guardado como arquivo na fila e vira
 * `data:` só no envio; `url` em texto (endereço pronto) também vale.
 *
 * @param {{ texto?: string|null, anexos?: Array<{ tipo: 'foto'|'audio', arquivo?: Blob, url?: string, nome?: string|null,
 *   duracao_segundos?: number|null, tamanho_bytes?: number|null, mime?: string|null }>,
 *   autor_id?: string|null, autor_nome?: string|null }} dados
 * @returns {Promise<{ estado: 'enviado'|'aguardando', comentario: Comentario, operationId: string }>}
 */
export const comentarTarefa = async (tarefa, dados) => {
  const contexto = ctx('comentarTarefa');
  assertArgument(isObjeto(tarefa) && isId(tarefa.id), 'tarefa', contexto);
  assertArgument(isObjeto(dados), 'dados', contexto);
  const texto = textoOuNull(dados.texto);
  /** @param {unknown} v */
  const inteiroOuNull = (v) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);
  const anexos = (Array.isArray(dados.anexos) ? dados.anexos : [])
    .filter((a) => isObjeto(a) && (a.tipo === 'foto' || a.tipo === 'audio') && (eBlob(a.arquivo) || (typeof a.url === 'string' && a.url)))
    .map((a) => ({
      tipo: a.tipo,
      ...(eBlob(a.arquivo) ? { arquivo: a.arquivo } : { url: a.url }),
      nome: textoOuNull(a.nome),
      duracao_segundos: inteiroOuNull(a.duracao_segundos),
      tamanho_bytes: inteiroOuNull(a.tamanho_bytes) ?? (eBlob(a.arquivo) ? a.arquivo.size : null),
      mime: textoOuNull(a.mime) ?? (eBlob(a.arquivo) ? textoOuNull(a.arquivo.type) : null),
    }));
  if (!texto && anexos.length === 0) {
    throw erroDaTarefa('TAREFA_COMENTARIO_VAZIO', t("activities.escrevaOComentarioOuMandeUmaFoto", "escreva o comentário ou mande uma foto ou um áudio"), contexto.operation);
  }
  if (anexos.length > LIMITES_DO_COMENTARIO.anexos) {
    throw erroDaTarefa('TAREFA_ANEXO_LIMITE', t("activities.oComentarioPodeTerAteAnexos", "o comentário pode ter até {{anexos}} anexos", { anexos: LIMITES_DO_COMENTARIO.anexos }), contexto.operation);
  }
  for (const a of anexos.filter((x) => x.tipo === 'audio')) {
    if ((a.duracao_segundos ?? 0) > LIMITES_DO_COMENTARIO.audioSegundos) {
      throw erroDaTarefa('TAREFA_ANEXO_LIMITE', t("activities.oAudioPassaDe3MinutosGrave", "o áudio passa de 3 minutos; grave um mais curto"), contexto.operation);
    }
    if ((a.tamanho_bytes ?? 0) > LIMITES_DO_COMENTARIO.audioBytes) {
      throw erroDaTarefa('TAREFA_ANEXO_LIMITE', t("activities.oAudioPassaDe2MbGrave", "o áudio passa de 2 MB; grave um mais curto"), contexto.operation);
    }
  }
  const payload = {
    tarefa_id: tarefa.id,
    empresa_id: tarefa.empresa_id ?? null,
    titulo: typeof tarefa.titulo === 'string' ? tarefa.titulo : null,
    // Id do aparelho: reenviar (resposta perdida, app fechado no meio) devolve o mesmo comentário.
    id: novoIdDoAparelho(),
    texto,
    anexos,
    autor_id: textoOuNull(dados.autor_id),
    autor_nome: textoOuNull(dados.autor_nome),
    criado_em: new Date().toISOString(),
  };
  const r = await enviarOuGuardar(TIPO_COMENTARIO_TAREFA, payload, {
    empresaId: tarefa.empresa_id ?? null,
    rotulo: t("activities.tarefaComentario2", "Tarefa {{titulo}}: comentário", { titulo: payload.titulo || t("activities.semTitulo", "sem título") }),
  });
  if (r.estado === 'enviado' && isObjeto(r.resultado)) {
    return { estado: 'enviado', comentario: /** @type {Comentario} */ (r.resultado), operationId: r.operationId };
  }
  const comentario = comentarioDaFila(payload, { operationId: r.operationId, criado_em: payload.criado_em, estado: 'pendente' });
  if (r.estado === 'enviado') {
    const { _aguardando: _a, _operationId: _o, ...semMarca } = comentario;
    return { estado: 'enviado', comentario: /** @type {Comentario} */ (semMarca), operationId: r.operationId };
  }
  return { estado: 'aguardando', comentario: /** @type {Comentario} */ (comentario), operationId: r.operationId };
};

/**
 * Apaga um anexo da tarefa (só o autor ou quem gerencia — o servidor confere). Só com internet: sem internet dá erro
 * claro e nada vai para a fila.
 * @param {string} tarefaId @param {string} anexoId
 */
export const excluirAnexoTarefa = async (tarefaId, anexoId) => {
  const contexto = ctx('excluirAnexoTarefa');
  assertArgument(isId(tarefaId), 'tarefaId', contexto);
  assertArgument(isId(anexoId) && !anexoId.startsWith('aguardando:'), 'anexoId', contexto);
  if (semInternetAgora()) {
    throw new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, {
      operation: contexto.operation,
      resource: RESOURCE,
      details: { id: tarefaId },
      cause: { code: 'TAREFA_ANEXO_SEM_INTERNET', message: 'para apagar o anexo, precisa de internet. Tente de novo quando tiver sinal' },
    });
  }
  await runProviderCall(() => operacoesDaTarefa.excluirAnexo(tarefaId, anexoId), { ...contexto, details: { id: tarefaId, anexoId } });
};
