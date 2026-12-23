/**
 * D-PROD-730 — o que cada tipo tem de próprio na volta.
 *
 * `REFAZER[entidade](contexto, item, chave)` lança de novo pelo comando do módulo e devolve `{ id, avisos }`. A `chave` é
 * o `operation_id` fixo do item: repetir devolve o mesmo lançamento. Quem devolve as próprias linhas (sem comando pronto)
 * usa `ajuda` para travar e concluir o item na própria transação.
 * `CONFERENCIAS[entidade](tx, clienteId, item)` recusa a volta que quebraria uma regra que o banco não conhece.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { MAX_AUTOMACOES_POR_EMPRESA } from '../automacoes/automacaoService.js';
import { exigirPeriodoLivreParaVoltar } from '../estacoes/estacaoService.js';
import { criar as criarLeitura } from '../leiturasCocho/leituraCochoService.js';
import { REFAZER_ESTOQUE } from './refazer/estoque.js';
import { REFAZER_FINANCEIRO } from './refazer/financeiro.js';
import { REFAZER_MAQUINAS } from './refazer/maquinas.js';
import { REFAZER_REBANHO } from './refazer/rebanho.js';

/** A linha guardada no item (o documento que saiu do banco). @param {any} db @param {string} clienteId @param {any} item @param {string} tabela */
const linhaGuardada = async (db, clienteId, item, tabela) => {
  const guardado = await db.itemLixeira.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: item.id } }, select: { dados: true } });
  return /** @type {any} */ (guardado?.dados)?.[tabela]?.[0] ?? null;
};

/**
 * @typedef {{ travar: (tx: any, clienteId: string, id: string) => Promise<any|null>, concluir: (contexto: any, tx: any, item: any, comoId: string|null) => Promise<any> }} Ajuda
 * @typedef {(contexto: any, item: any, chave: string, ajuda: Ajuda) => Promise<{ id: string|null, avisos?: string[] }>} Refazer
 */
/** @type {Record<string, Refazer>} */
export const REFAZER = {
  LeituraCocho: async (contexto, item, chave) => {
    const l = await linhaGuardada(getPrismaClient(), contexto.auth.clienteId, item, 'LEITURACOCHO');
    if (!l) return { id: null }; // outro pedido igual acabou de restaurar
    const criada = /** @type {any} */ (await criarLeitura(contexto, {
      operation_id: chave,
      empresa_id: l.empresa_id,
      ponto_suplementacao_id: l.ponto_suplementacao_id,
      data_leitura: String(l.data_leitura).slice(0, 10),
      escore: l.escore,
      estrutura: l.estrutura,
      observacoes: l.observacoes,
      sobra_estimada_kg: l.sobra_estimada_kg,
      sobra_esperada_kg: l.sobra_esperada_kg,
      desvio_percentual: l.desvio_percentual,
      motivo_desvio: l.motivo_desvio,
      cocho_precisa: l.cocho_precisa,
    }));
    return { id: criada.id };
  },
  ...REFAZER_ESTOQUE,
  ...REFAZER_FINANCEIRO,
  ...REFAZER_MAQUINAS,
  ...REFAZER_REBANHO,
};

/** @type {Record<string, (tx: any, clienteId: string, item: any) => Promise<void>>} */
export const CONFERENCIAS = {
  Automacao: async (tx, clienteId, item) => {
    const total = await tx.automacao.count({ where: { cliente_id: clienteId, empresa_id: item.empresa_id } });
    if (total >= MAX_AUTOMACOES_POR_EMPRESA) throw new AppError('LIXEIRA_SEM_VOLTA', `Não dá para restaurar: a fazenda já tem ${MAX_AUTOMACOES_POR_EMPRESA} automações. Exclua uma antes.`);
  },
  CadEstacao: async (tx, clienteId, item) => {
    const estacao = await linhaGuardada(tx, clienteId, item, 'CADESTACOES');
    if (!estacao) return;
    await exigirPeriodoLivreParaVoltar(tx, clienteId, estacao).catch((erro) => {
      if (erro?.code !== 'ESTACAO_PERIODO_SOBREPOSTO') throw erro;
      throw new AppError('LIXEIRA_SEM_VOLTA', `Não dá para restaurar: a estação "${erro.details?.nome}" já ocupa parte desse período. Mude o período dela ou inative-a e restaure de novo.`, { cause: erro, details: erro.details });
    });
  },
  // O mapa mostra um bebedouro por ponto: com outro ativo no lugar, um dos dois sumiria.
  Bebedouro: async (tx, clienteId, item) => {
    const linha = await linhaGuardada(tx, clienteId, item, 'Bebedouro');
    if (!linha?.ponto_referencia_id || linha.ativo === false) return;
    const outro = await tx.bebedouro.findFirst({ where: { cliente_id: clienteId, ponto_referencia_id: linha.ponto_referencia_id, ativo: true }, select: { id: true, nome: true } });
    if (outro) throw new AppError('LIXEIRA_SEM_VOLTA', `Não dá para restaurar: o ponto do mapa já tem outro bebedouro, "${outro.nome}". Exclua ou inative o outro e restaure de novo.`, { details: { bebedouro_id: outro.id } });
  },
  // Um planejamento aberto por pasto (índice `ProcessoArea_area_aberto_key`).
  ProcessoArea: async (tx, clienteId, item) => {
    const linha = await linhaGuardada(tx, clienteId, item, 'ProcessoArea');
    if (!linha || linha.situacao !== 'ABERTO') return;
    const outro = await tx.processoArea.findFirst({ where: { cliente_id: clienteId, area_id: linha.area_id, situacao: 'ABERTO' }, select: { id: true, area_nome: true, modelo_processo_nome: true } });
    if (outro) throw new AppError('LIXEIRA_SEM_VOLTA', `Não dá para restaurar: o pasto "${outro.area_nome}" já tem outro planejamento aberto, "${outro.modelo_processo_nome}". Conclua ou cancele o outro e restaure de novo.`, { details: { processo_area_id: outro.id } });
  },
  // Só o último registro do bebedouro pode ser excluído; só volta se nenhum entrou depois.
  BebedouroHistorico: async (tx, clienteId, item) => {
    const [r] = await tx.$queryRaw`
      SELECT count(*)::int AS depois FROM "BebedouroHistorico" h, "ItemLixeira" i
       WHERE i."cliente_id" = ${clienteId} AND i."id" = ${item.id} AND h."cliente_id" = ${clienteId}
         AND h."dados"->>'bebedouro_id' = i."dados"->'BebedouroHistorico'->0->'dados'->>'bebedouro_id'
         AND h."createdAt" > (i."dados"->'BebedouroHistorico'->0->>'createdAt')::timestamp`;
    if (r?.depois > 0) throw new AppError('LIXEIRA_SEM_VOLTA', 'Não dá para restaurar: o bebedouro já tem registros mais novos.');
  },
};
