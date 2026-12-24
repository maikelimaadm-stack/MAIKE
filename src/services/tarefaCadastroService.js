/**
 * Service de cadastro de tarefas — grupos e tipos (P1.4).
 *
 * As duas telas repetiam o mesmo laço: `ensureDeleteAllowed(base44, …)` seguido
 * de `delete`, tudo dentro de um `try { … } catch { }` vazio. Quem clicava em
 * excluir cinco grupos e via "1 grupo excluído!" não tinha como saber por que os
 * outros quatro ficaram — nem se tinham sido bloqueados ou se a rede caiu.
 *
 * Aqui a exclusão devolve **resultado parcial explícito**: o que saiu, o que
 * ficou e com qual código. A tela decide o que dizer.
 */

import {
  listGrupos,
  listTipos,
  listLancamentos,
  createGrupo,
  updateGrupo,
  deleteGrupo,
  createTipo,
  updateTipo,
  deleteTipo,
  listTiposAtividade,
  createTipoAtividade,
  updateTipoAtividade,
  deleteTipoAtividade,
  listModelosProcesso,
  createModeloProcesso,
  updateModeloProcesso,
  deleteModeloProcesso,
  listProcessosArea,
  listPaginaProcessosArea,
  renovarCopiaProcessosArea,
  createProcessosArea,
  updateProcessoArea,
  cancelarProcessoArea,
  deleteProcessoArea,
  lancarApontamentoProcessoArea,
  listarAtividadesAvulsas,
  lancarAtividadeAvulsa,
  lancarAtividadeAvulsaLote,
  editarAtividadeAvulsa,
  excluirAtividadeAvulsa,
  editarApontamentoProcessoArea,
  excluirApontamentoProcessoArea,
  pularEtapaProcessoArea,
  desfazerPuloEtapaProcessoArea,
  reabrirEtapaProcessoArea,
  trocarProdutosPrevistosProcessoArea,
  listarOpcoesProdutosProcesso,
  listarOpcoesLocaisProcesso,
  listarOpcoesRecursosProcesso,
  lerLeituraMaquinaProcesso,
  sincronizarReferenciasTarefa,
} from '@/apis/tarefas';
import { listAreas } from '@/apis/areas';
import { API_ERROR_CODES } from '@/apis/_core/ApiError';
import { assertExclusaoPermitida } from './deleteGuardService';

export const listarGrupos = () => listGrupos({ order: '-updated_date' });
export const listarGruposSimples = () => listGrupos();
export const listarTipos = () => listTipos({ order: '-updated_date' });

export const criarGrupo = (dados) => createGrupo(dados);

/** Atualiza o grupo e propaga o nome para as referências denormalizadas. */
export const atualizarGrupo = async ({ id, dados, oldData }) => {
  const atualizado = await updateGrupo(id, dados);
  await sincronizarReferenciasTarefa({ entidade: 'GrupoAtividade', data: atualizado, oldData });
  return atualizado;
};

export const criarTipo = (dados) => createTipo(dados);

export const atualizarTipo = async ({ id, dados, oldData }) => {
  const atualizado = await updateTipo(id, dados);
  await sincronizarReferenciasTarefa({ entidade: 'TipoTarefa', data: atualizado, oldData });
  return atualizado;
};

/** `GrupoAtividade` depende de `TipoTarefa`, `LancamentoTarefa` e (ATIVIDADES-A) `TipoAtividade`. */
const carregadoresDeGrupo = {
  TipoTarefa: () => listTipos(),
  LancamentoTarefa: () => listLancamentos(),
  TipoAtividade: () => listTiposAtividade(),
};

/** `TipoTarefa` depende de `LancamentoTarefa`. */
const carregadoresDeTipo = {
  LancamentoTarefa: () => listLancamentos(),
};

/** ATIVIDADES-A: `TipoAtividade` depende de `TipoTarefa` ("Gera atividade"). */
const carregadoresDeTipoAtividade = {
  TipoTarefa: () => listTipos(),
};

const excluirEmLote = async ({ ids, registros, entityName, carregadores, blockedCode, operation, remover }) => {
  const excluidos = [];
  const bloqueados = [];

  for (const id of Array.isArray(ids) ? ids : [ids]) {
    const atual = (registros || []).find((item) => item.id === id) || null;
    try {
      await assertExclusaoPermitida({
        entityName,
        id,
        currentRecord: atual,
        carregadores,
        blockedCode,
        operation,
      });
      await remover(id);
      excluidos.push(id);
    } catch (erro) {
      bloqueados.push({ id, code: erro?.code ?? API_ERROR_CODES.OPERATION_FAILED });
    }
  }

  return { excluidos, bloqueados };
};

export const excluirGrupos = (ids, { grupos = [] } = {}) =>
  excluirEmLote({
    ids,
    registros: grupos,
    entityName: 'GrupoAtividade',
    carregadores: carregadoresDeGrupo,
    blockedCode: API_ERROR_CODES.GRUPO_ATIVIDADE_DELETE_BLOCKED,
    operation: 'excluirGrupos',
    remover: deleteGrupo,
  });

export const excluirTipos = (ids, { tipos = [] } = {}) =>
  excluirEmLote({
    ids,
    registros: tipos,
    entityName: 'TipoTarefa',
    carregadores: carregadoresDeTipo,
    blockedCode: API_ERROR_CODES.TIPO_TAREFA_DELETE_BLOCKED,
    operation: 'excluirTipos',
    remover: deleteTipo,
  });

// ── ATIVIDADES-A: tipos de atividade ──────────────────────────────────────
// O servidor leva o nome novo aos tipos de tarefa: aqui não há sincronização de referências.

export const listarTiposAtividade = () => listTiposAtividade();
export const criarTipoAtividade = (dados) => createTipoAtividade(dados);
export const atualizarTipoAtividade = ({ id, dados }) => updateTipoAtividade(id, dados);

export const excluirTiposAtividade = (ids, { tiposAtividade = [] } = {}) =>
  excluirEmLote({
    ids,
    registros: tiposAtividade,
    entityName: 'TipoAtividade',
    carregadores: carregadoresDeTipoAtividade,
    blockedCode: API_ERROR_CODES.TIPO_ATIVIDADE_DELETE_BLOCKED,
    operation: 'excluirTiposAtividade',
    remover: deleteTipoAtividade,
  });

// ── ATIVIDADES-B: modelos de processo ─────────────────────────────────────
// Ninguém depende do modelo de processo (as etapas saem junto com ele): a exclusão não tem o que conferir antes.

export const listarModelosProcesso = () => listModelosProcesso();
export const criarModeloProcesso = (dados) => createModeloProcesso(dados);
export const atualizarModeloProcesso = ({ id, dados }) => updateModeloProcesso(id, dados);

export const excluirModelosProcesso = (ids, { modelosProcesso = [] } = {}) =>
  excluirEmLote({
    ids,
    registros: modelosProcesso,
    entityName: 'ModeloProcesso',
    carregadores: {},
    blockedCode: API_ERROR_CODES.OPERATION_FAILED,
    operation: 'excluirModelosProcesso',
    remover: deleteModeloProcesso,
  });

// ── ATIVIDADES-C: processos na área ───────────────────────────────────────
// Só com internet. Ninguém depende do processo (as etapas saem junto): a exclusão não tem o que conferir antes.

/** @param {string} empresaId */
export const listarProcessosArea = (empresaId) => listProcessosArea(empresaId);
/** D-PROD-874: a lista em páginas. A resposta traz `total`, `total_sem_busca` e, na primeira, o `resumo` da fazenda. */
export const paginarProcessosArea = (pedido) => listPaginaProcessosArea(pedido);
/** @param {string} empresaId */
export const renovarCopiaDosProcessos = (empresaId) => renovarCopiaProcessosArea(empresaId);
/** Aplica 1 modelo em N áreas: devolve os processos criados (1 por área). */
export const criarProcessosArea = (dados) => createProcessosArea(dados);
export const atualizarProcessoArea = ({ id, dados }) => updateProcessoArea(id, dados);
export const cancelarProcesso = ({ id, motivo }) => cancelarProcessoArea(id, motivo);

// ATIVIDADES-D — lançar a etapa (o apontamento do dia). Toda escrita devolve o processo inteiro, atualizado.
export const lancarApontamento = ({ processoId, etapaId, dados }) => lancarApontamentoProcessoArea(processoId, etapaId, dados);

// ATIVIDADES-G1 — lançamento avulso (pasto + tipo, sem planejamento).
export const listarAvulsos = (filtros) => listarAtividadesAvulsas(filtros);
export const lancarAvulso = (dados) => lancarAtividadeAvulsa(dados);
/** D-PROD-561: o mesmo lançamento sem planejamento em vários pastos. */
export const lancarAvulsoLote = (dados) => lancarAtividadeAvulsaLote(dados);
export const editarAvulso = ({ id, dados }) => editarAtividadeAvulsa(id, dados);
export const excluirAvulso = (id) => excluirAtividadeAvulsa(id);
export const editarApontamento = ({ processoId, apontamentoId, dados }) =>
  editarApontamentoProcessoArea(processoId, apontamentoId, dados);
export const excluirApontamento = ({ processoId, apontamentoId }) => excluirApontamentoProcessoArea(processoId, apontamentoId);
export const pularEtapa = ({ processoId, etapaId, motivo }) => pularEtapaProcessoArea(processoId, etapaId, motivo);
export const desfazerPuloEtapa = ({ processoId, etapaId }) => desfazerPuloEtapaProcessoArea(processoId, etapaId);
export const reabrirEtapa = ({ processoId, etapaId }) => reabrirEtapaProcessoArea(processoId, etapaId);
/** Os produtos previstos da etapa do planejamento: troca a lista inteira. */
export const trocarProdutosPrevistos = ({ processoId, etapaId, produtos }) =>
  trocarProdutosPrevistosProcessoArea(processoId, etapaId, produtos);

// ATIVIDADES-E1 — produtos ativos da fazenda (com a unidade de estoque) e depósitos ativos.
/** @param {string} empresaId */
export const listarProdutosParaProcesso = (empresaId) => listarOpcoesProdutosProcesso(empresaId);
export const listarDepositosParaProcesso = () => listarOpcoesLocaisProcesso();

// ATIVIDADES-E2 — máquinas e veículos, implementos e funcionários da fazenda; a leitura inicial da máquina na data.
/** @param {string} empresaId */
export const listarMaquinasParaProcesso = (empresaId) => listarOpcoesRecursosProcesso('maquinas', empresaId);
/** @param {string} empresaId */
export const listarImplementosParaProcesso = (empresaId) => listarOpcoesRecursosProcesso('implementos', empresaId);
/** @param {string} empresaId */
export const listarFuncionariosParaProcesso = (empresaId) => listarOpcoesRecursosProcesso('funcionarios', empresaId);
/** D-PROD-561 — os centros de custo ativos da fazenda, para o lançamento "Sem áreas". @param {string} empresaId */
export const listarCentrosDeCustoParaProcesso = (empresaId) => listarOpcoesRecursosProcesso('centros-custo', empresaId);
/** @param {string} bemId @param {string} data @param {string|null} [apontamentoId] */
export const lerLeituraDaMaquina = (bemId, data, apontamentoId = null) => lerLeituraMaquinaProcesso(bemId, data, apontamentoId);

/** As áreas da fazenda (ativas e inativas: a tela escolhe as que servem). @param {string} empresaId */
export const listarAreasDaFazenda = async (empresaId) => {
  const areas = await listAreas();
  return (Array.isArray(areas) ? areas : []).filter((area) => area?.empresa_id === empresaId);
};

export const excluirProcessosArea = (ids, { processos = [] } = {}) =>
  excluirEmLote({
    ids,
    registros: processos,
    entityName: 'ProcessoArea',
    carregadores: {},
    blockedCode: API_ERROR_CODES.OPERATION_FAILED,
    operation: 'excluirProcessosArea',
    remover: deleteProcessoArea,
  });
