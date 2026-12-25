/**
 * Service do cadastro de lotes (P1.3, D-PROD-18).
 *
 * Substitui `src/core/repositories/loteRepository.js`, removido nesta slice.
 * O repositório antigo era um objeto único que falava direto com o SDK e
 * misturava leitura de lote com persistência de layout configurável. O cadastro
 * usa apenas campos fixos do schema `Lote`; campos personalizados via `Layout*`
 * saíram do produto (D-PROD-30).
 *
 * O manejo (movimentação, morte, abate, pesagem) **não** está aqui: vive em
 * `loteManejoService`, criado na P1.2, e é reutilizado (QLT-P13-03).
 */

import {
  listLotes,
  createLote,
  updateLote,
  consultarElegibilidadeExclusaoLote,
  consultarElegibilidadeCorrecaoEntradaLote,
  corrigirEntradaLote,
  excluirLoteOnline,
  removerLoteDosCachesOffline,
  pendenciasOfflineLote,
  listMovimentacoes,
  listMovimentacoesPecuarias,
  listFornecedores,
  listCategoriasManejo,
  listSuplementacaoLotes,
} from '@/apis/lotes';
import { listAreas } from '@/apis/mapa';
import { listarLotesOperacionais as listarLotesOperacionaisApi } from '@/apis/movimentacoes-mapa';
import { listLancamentos } from '@/apis/tarefas';
import { listManejosTecnicos } from '@/apis/rebanho';
import { API_ERROR_CODES } from '@/apis/_core/ApiError';
import { updateMapaCachedData } from './mapaCacheService';
import { TIPOS_EXCLUSAO } from '@/domain/lotes/exclusaoLote';

/**
 * Origens geradas pelo próprio sistema.
 *
 * Um lote com essas origens nasceu de um manejo (movimentação, nascimento,
 * mudança de categoria) e não de um cadastro manual. A tela de cadastro os
 * esconde por padrão. Lista preservada do repositório removido.
 */
/** Valores aceitos por POST /lotes (schema Fastify; etapa 2 do rebanho por pasto × categoria). */
export const MOTIVOS_ENTRADA_CANONICOS = Object.freeze(['Compra', 'Saldo inicial', 'Transferência', 'Ajuste', 'Inventário', 'Outros']);

/**
 * Autocomplete legado enviava ids em maiúsculas; o backend exige enum exato.
 * @param {unknown} valor
 * @returns {string|undefined}
 */
export const normalizarMotivoEntrada = (valor) => {
  if (valor === undefined || valor === null) return undefined;
  const bruto = String(valor).trim();
  if (!bruto) return undefined;
  if (MOTIVOS_ENTRADA_CANONICOS.includes(bruto)) return bruto;
  const chave = bruto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const mapa = Object.freeze({
    COMPRA: 'Compra',
    'SALDO INICIAL': 'Saldo inicial',
    TRANSFERENCIA: 'Transferência',
    'TRANSFERENCIA DE OUTRA FAZENDA': 'Transferência',
    AJUSTE: 'Ajuste',
    INVENTARIO: 'Inventário',
    OUTROS: 'Outros',
  });
  return mapa[chave];
};

export const ORIGENS_SISTEMA = Object.freeze([
  'MOVIMENTAÇÃO',
  'REVERSÃO MOVIMENTAÇÃO',
  'Nascimento',
  'Mudança de Categoria',
  'NASCIMENTO',
  'MUDANÇA DE CATEGORIA',
]);

/**
 * @param {any[]} items
 * @param {string} [empresaId]
 * @returns {any[]}
 */
const daEmpresa = (items, empresaId) =>
  empresaId ? items.filter((item) => item.empresa_id === empresaId) : items;

// ── Leitura ───────────────────────────────────────────────────────────────

/**
 * Lotes da empresa.
 *
 * @param {{empresaId?: string, incluirSistema?: boolean, campos?: string|null}} [opcoes] `campos` (D-PROD-881): a assinatura dos campos criados
 * @returns {Promise<any[]>}
 */
export const listarLotes = async ({ empresaId, incluirSistema = true, campos = null } = {}) => {
  const todos = await listLotes({ campos });
  return daEmpresa(todos, empresaId).filter(
    (lote) => incluirSistema || !ORIGENS_SISTEMA.includes(lote.origem)
  );
};

/** @returns {Promise<any[]>} */
export const listarAreasAtivas = async (empresaId) => {
  const todas = await listAreas();
  return daEmpresa(todas, empresaId).filter((area) => area.ativo !== false);
};

/**
 * MAIKE-REBANHO-LOTES-01: lotes operacionais da fazenda para sugestão opcional na tela de Entrada de animais.
 * Em ambiente offline ou sem resposta da rede, devolve lista vazia para não travar a digitação da entrada.
 * @param {string} empresaId
 * @returns {Promise<{ empresa_id: string, itens: Array<{ id: string, empresa_id: string, nome: string, cabecas_total?: number, posicoes_ativas?: number }> }>}
 */
export const listarLotesOperacionais = async (empresaId) => {
  if (!empresaId) return { empresa_id: '', itens: [] };
  if (!estaOnline()) return { empresa_id: empresaId, itens: [] };
  try {
    const resp = /** @type {{ empresa_id?: string, itens?: Array<{ id: string, empresa_id: string, nome: string, cabecas_total?: number, posicoes_ativas?: number }> } | null} */ (
      await listarLotesOperacionaisApi(empresaId)
    );
    return resp && Array.isArray(resp.itens)
      ? { empresa_id: resp.empresa_id || empresaId, itens: resp.itens }
      : { empresa_id: empresaId, itens: [] };
  } catch {
    return { empresa_id: empresaId, itens: [] };
  }
};

/**
 * Ids de lotes da empresa citados por QUALQUER registro que bloqueia excluir
 * (movimentação do mapa, movimentação pecuária, suplementação, tarefa, manejo
 * técnico). Usado para travar editar/excluir no Cadastro (D-PROD-87).
 * @param {string} [empresaId]
 * @returns {Promise<Set<string>>}
 */
export const listarIdsDeLotesComRegistros = async (empresaId) => {
  const listas = await Promise.all(Object.values(CARREGADORES_DE_DEPENDENCIA).map((carregar) => carregar()));
  const ids = listas
    .flatMap((lista) => daEmpresa(Array.isArray(lista) ? lista : [], empresaId))
    .map((registro) => registro?.lote_id)
    .filter(Boolean)
    .map(String);
  return new Set(ids);
};

/** @returns {Promise<any[]>} */
export const listarCategoriasManejoAtivas = async (empresaId) => {
  const todas = await listCategoriasManejo();
  return daEmpresa(todas, empresaId).filter((categoria) => categoria.ativo !== false);
};

/** @returns {Promise<any[]>} */
export const listarFornecedores = async (empresaId) => {
  const todos = await listFornecedores();
  return daEmpresa(todos, empresaId);
};

// ── Escrita ───────────────────────────────────────────────────────────────

/**
 * @param {object} dados
 * @param {{empresaId?: string}} [opcoes]
 */
export const criarLote = async (dados, { empresaId } = {}) => {
  const motivo =
    normalizarMotivoEntrada(dados.tipo) ?? dados.tipo ?? 'Inventário';
  return createLote({
    ...dados,
    empresa_id: empresaId || dados.empresa_id,
    tipo: motivo,
    campos_personalizados: dados.campos_personalizados || {},
  });
};

/**
 * Atualiza o cadastro da entrada. Etapa 3C (D-PROD-413): sem a sincronização do nome (a entrada não tem nome
 * gravado: o rótulo é calculado) e sem o estado esperado do saldo (o saldo não muda por PATCH).
 */
/**
 * @param {string} id
 * @param {object} dados
 * @param {{registroAnterior?: object, versaoVista?: string|null}} [opcoes]
 * `versaoVista` (D-PROD-316): o `updated_date` do lote que a pessoa abriu; sem ela, a do `registroAnterior`. O
 * servidor só grava se o lote ainda está nessa versão (senão diz quem alterou e quando; nada gravado).
 */
export const atualizarLote = async (id, dados, { registroAnterior, versaoVista } = {}) => {
  const corpo = dados;
  const versao = versaoVista ?? /** @type {any} */ (registroAnterior)?.updated_date ?? null;
  const atualizado = await updateLote(id, {
    ...corpo,
    campos_personalizados: dados.campos_personalizados || {},
    ...(typeof versao === 'string' && versao ? { versao_esperada: versao } : {}),
  });
  return atualizado;
};

/**
 * D-PROD-881: grava só os campos criados no MAK Studio. É o único caminho aberto na entrada que já teve movimentação, por isso
 * nada mais vai junto. @param {string} id @param {{ extras: Record<string, any>, extras_versao?: number }} doStudio @param {string|null} [versaoVista]
 */
export const gravarCamposCriadosDoLote = (id, { extras, extras_versao }, versaoVista = null) =>
  updateLote(id, { extras, extras_versao, ...(versaoVista ? { versao_esperada: versaoVista } : {}) });

/**
 * R1: a entrada original deste lote pode ser corrigida? Resposta do SERVIDOR
 * (`{elegivel, motivo, detalhes, updated_date}`); nunca decidida no navegador.
 * @param {string} id
 */
export const consultarCorrecaoEntrada = (id) => consultarElegibilidadeCorrecaoEntradaLote(id);

/** Mesma tentativa (mesmo lote, campos, motivo e leitura) reusa a mesma operation_id. */
const operacoesDeCorrecaoPendentes = new Map();

/**
 * R1: corrige a ENTRADA original pelo comando do servidor (não pelo PATCH).
 * Retentativa da MESMA correção depois de falha de rede reusa a operation_id:
 * o servidor devolve a resposta guardada em vez de aplicar duas vezes.
 * @param {string} id
 * @param {{campos: Record<string, unknown>, motivo: string, updatedDate: string, extras?: Record<string, any>, extras_versao?: number}} correcao
 */
export const corrigirEntradaDoLote = async (id, { campos, motivo, updatedDate, extras, extras_versao }) => {
  const doStudio = extras ? { extras, extras_versao } : {};
  const assinatura = JSON.stringify([id, campos, motivo, updatedDate, ...(extras ? [doStudio] : [])]);
  let operationId = operacoesDeCorrecaoPendentes.get(assinatura);
  if (!operationId) {
    operationId = `correcao-entrada-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
    operacoesDeCorrecaoPendentes.set(assinatura, operationId);
  }
  try {
    const r = await corrigirEntradaLote(id, { operation_id: operationId, motivo, estado_esperado: { updated_date: updatedDate }, campos, ...doStudio });
    operacoesDeCorrecaoPendentes.delete(assinatura);
    return r;
  } catch (erro) {
    // O servidor respondeu (recusa definitiva): a próxima tentativa é outra operação.
    if (typeof (/** @type {any} */ (erro))?.cause?.code === 'string') operacoesDeCorrecaoPendentes.delete(assinatura);
    throw erro;
  }
};

/**
 * Registros que citam o lote e travam editar/excluir no Cadastro (lidos por
 * `listarIdsDeLotesComRegistros`). Quem decide a exclusão é o servidor.
 */
const CARREGADORES_DE_DEPENDENCIA = Object.freeze({
  MovimentacaoMapa: () => listMovimentacoes(),
  MovimentacaoPecuaria: () => listMovimentacoesPecuarias(),
  SuplementacaoLote: () => listSuplementacaoLotes(),
  LancamentoTarefa: () => listLancamentos(),
  ManejoTecnicoRebanho: () => listManejosTecnicos(),
});

/**
 * Elegibilidade de vários lotes (para a confirmação). Só leitura.
 * @param {string[]} ids
 * @returns {Promise<Array<{id: string, tipo: string|null, motivo: string|null, erro?: unknown}>>}
 */
export const consultarExclusaoDeLotes = async (ids) => {
  const saida = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    // Pendência offline do lote (PR167-R2) bloqueia antes da confirmação; o
    // envio (excluirLotes) checa de novo.
    const pendencias = await pendenciasOfflineLote(id).catch(() => ['desconhecida']);
    if (pendencias.length) {
      saida.push({ id, tipo: TIPOS_EXCLUSAO.BLOQUEADO, motivo: pendencias.includes('delete') ? 'exclusao_offline_retida' : 'pendencia_offline' });
      continue;
    }
    try {
      const r = /** @type {any} */ (await consultarElegibilidadeExclusaoLote(id));
      saida.push({ id, tipo: r?.tipo ?? null, motivo: r?.motivo ?? null });
    } catch (erro) {
      saida.push({ id, tipo: null, motivo: null, erro });
    }
  }
  return saida;
};

const estaOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

/**
 * Exclusão em lote com resultado por item (Motor Base1) — MAIKE-LOTES-R1.
 *
 * Sem pré-bloqueio por listas da tela: cada DELETE vai direto ao servidor
 * (nunca à fila offline), que trava o lote, reavalia e decide entre exclusão
 * física, lógica (histórico só cancelado) ou recusa com motivo. Offline: nada
 * é enviado nem enfileirado.
 * @param {string[]} ids
 * @param {{ lotes?: object[] }} [_opcoes]
 */
export const excluirLotes = async (ids, { lotes = [] } = {}) => {
  const listaIds = Array.isArray(ids) ? ids : [];
  /** @type {string[]} */
  const excluidos = [];
  /** @type {Array<{ id: string, code?: string, motivo?: string|null, erro?: unknown }>} */
  const bloqueados = [];

  if (!estaOnline()) {
    for (const id of listaIds) bloqueados.push({ id, code: API_ERROR_CODES.PROVIDER_UNAVAILABLE, motivo: 'offline' });
    return { excluidos, bloqueados };
  }

  for (const id of listaIds) {
    // Alteração deste lote feita sem conexão ainda na fila: excluir agora
    // faria o replay bater num lote que não existe mais (ou a descartaria em
    // silêncio). Recusa explícita; nada é enviado (PR167-R1).
    // PR167-R2: `delete` retido (gravado offline por versão anterior) tem motivo próprio.
    const pendencias = await pendenciasOfflineLote(id).catch(() => ['desconhecida']);
    if (pendencias.length) {
      bloqueados.push({
        id,
        code: API_ERROR_CODES.LOTE_DELETE_BLOCKED,
        motivo: pendencias.includes('delete') ? 'exclusao_offline_retida' : 'pendencia_offline',
      });
      continue;
    }
    try {
      await excluirLoteOnline(id);
      excluidos.push(id);
    } catch (erro) {
      const causa = /** @type {any} */ (erro)?.cause;
      bloqueados.push({
        id,
        code: causa?.code ?? /** @type {{ code?: string }} */ (erro)?.code ?? API_ERROR_CODES.OPERATION_FAILED,
        motivo: causa?.details?.motivo ?? null,
        erro,
      });
    }
  }

  // Só depois de resposta DEFINITIVA (204): o lote sai do cache offline da
  // entidade (todas as fazendas do tenant) e do cache do mapa da fazenda dele.
  // Falha aqui não desfaz a exclusão; a próxima leitura online corrige.
  for (const id of excluidos) {
    try {
      await removerLoteDosCachesOffline(id);
    } catch {
      /* cache é conveniência; a exclusão já foi confirmada */
    }
    const empresaId = /** @type {any} */ ((lotes || []).find((l) => /** @type {any} */ (l)?.id === id))?.empresa_id;
    if (empresaId) {
      try {
        await updateMapaCachedData('lotes', empresaId, (items) => (items || []).filter((l) => l?.id !== id));
      } catch {
        /* idem */
      }
    }
  }

  return { excluidos, bloqueados };
};
