/**
 * Repositório da entrada de animais (P5.1, D-PROD-47; model `EntradaAnimais`, tabela CADANIMAIS desde a etapa 3B-2).
 *
 * Etapa 3B-2: o que entrou mora nas linhas; todo registro devolvido aqui traz os campos da entrada
 * (`quantidade_entrada`, `categoria_entrada`, `categoria_manejo_entrada_*`, `peso_entrada_kg`) calculados delas
 * (`comEntradaDasLinhas`).
 *
 * Etapa 3C: o cabeçalho não guarda saldo (cabeças, categoria, sexo, peso, área atual, situação) nem nome — o saldo é
 * dos grupos (posições e partidas) e o rótulo é calculado (`rotulo`, também lido por quem guardava o nome).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { comEntradaDasLinhas } from './entradaDasLinhas.js';

/** A leitura da entrada (com as linhas): também é a da sincronização incremental do aparelho (`GET /lotes/mudancas`). */
export const SELECAO = Object.freeze({
  id: true,
  cliente_id: true,
  empresa_id: true,
  numero_entrada: true,
  identificador_nome: true,
  identificador_sigla: true,
  identificador_cor: true,
  lote_operacional_id: true,
  loteOperacional: { select: { id: true, nome: true } },
  setor_id: true,
  setor_nome: true,
  area_destino_id: true,
  area_destino_nome: true,
  sistema_produtivo: true,
  data_entrada: true,
  tipo: true,
  origem: true,
  fornecedor_id: true,
  fornecedor_nome: true,
  nota_fiscal: true,
  chave_nfe: true,
  numero_gta: true,
  cidade_origem: true,
  estado_origem: true,
  valor_total_compra: true,
  valor_por_cabeca: true,
  valor_frete: true,
  // Rebanho por pasto × categoria, etapa 2: a compra e as linhas por categoria
  peso_origem_total_kg: true,
  peso_chegada_total_kg: true,
  preco_forma: true,
  preco_valor: true,
  valor_comissao: true,
  valor_outras_despesas: true,
  divisor_arroba: true,
  operacao_financeira_id: true,
  linhas: {
    orderBy: { ordem: /** @type {const} */ ('asc') },
    select: {
      id: true, ordem: true, categoria: true, sexo: true, categoria_manejo_id: true, categoria_manejo_nome: true,
      cabecas: true, peso_medio_kg: true, peso_origem_medio_kg: true, raca: true, idade_media_meses: true, sistema_produtivo: true,
    },
  },
  motivo_ajuste: true,
  motivo_outros: true,
  observacoes: true,
  campos_personalizados: true,
  excluido_em: true,
  excluido_por_usuario_id: true,
  createdAt: true,
  updatedAt: true,
});

/** Motivo da origem NASCIMENTO do modelo pasto × categoria (etapa 3A): nunca aparece na lista de entradas. */
export const MOTIVO_ORIGEM_NASCIMENTO = 'NASCIMENTO';

/** @param {string} clienteId */
export const listarLotes = async (clienteId) => {
  const prisma = getPrismaClient();
  // Leitura operacional: lote excluído logicamente (MAIKE-LOTES-R1) fica de fora. Etapa 3A (D-PROD-400): a origem
  // NASCIMENTO do modelo pasto × categoria (criada pelo manejo de nascimento) não é entrada de animais — escondida.
  const registros = await prisma.entradaAnimais.findMany({
    where: { cliente_id: clienteId, excluido_em: null, NOT: { tipo: MOTIVO_ORIGEM_NASCIMENTO } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: SELECAO,
  });
  return registros.map(comEntradaDasLinhas);
};

/**
 * @param {string} clienteId
 * @param {string} id
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const buscarLote = async (clienteId, id, tx) => {
  const cliente = tx || getPrismaClient();
  return comEntradaDasLinhas(await cliente.entradaAnimais.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    select: SELECAO,
  }));
};

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {object} dados */
export const inserirLote = async (tx, dados) => comEntradaDasLinhas(await tx.entradaAnimais.create({ data: dados, select: SELECAO }));

/**
 * Etapa 2: grava as linhas da entrada (uma por categoria) e devolve a entrada relida com elas.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{ cliente_id: string, empresa_id: string, id: string }} entrada
 * @param {Array<Record<string, unknown>>} linhas
 */
export const inserirLinhasDaEntrada = async (tx, entrada, linhas) => {
  if (linhas.length) {
    await tx.entradaAnimaisLinha.createMany({
      data: /** @type {any} */ (linhas.map((l, ordem) => ({ ...l, ordem, cliente_id: entrada.cliente_id, empresa_id: entrada.empresa_id, entrada_id: entrada.id }))),
    });
  }
  return comEntradaDasLinhas(await tx.entradaAnimais.findFirst({ where: { cliente_id: entrada.cliente_id, id: entrada.id }, select: SELECAO }));
};

/**
 * D-PROD-308 — o lote com este id, em qualquer tenant: só para a criação com o id do
 * aparelho decidir entre "repetiu" (mesmo tenant) e "id em uso" (outro). Nada disso vai
 * para a resposta de outro tenant.
 * @param {string} id
 */
export const buscarLotePorIdEmQualquerTenant = async (id) =>
  comEntradaDasLinhas(await getPrismaClient().entradaAnimais.findUnique({ where: { id }, select: SELECAO }));

/** @param {import('@prisma/client').Prisma.TransactionClient} tx */
export const atualizarLotePorId = async (tx, clienteId, id, dados) =>
  comEntradaDasLinhas(await tx.entradaAnimais.update({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    data: dados,
    select: SELECAO,
  }));

/**
 * Exclusão LÓGICA (tombstone): a linha fica; só marca quando e por quem.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 */
export const marcarLoteExcluido = async (tx, clienteId, id, usuarioId) =>
  comEntradaDasLinhas(await tx.entradaAnimais.update({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    data: { excluido_em: new Date(), excluido_por_usuario_id: usuarioId ?? null },
    select: SELECAO,
  }));

/** D-PROD-730 — a entrada volta da lixeira. @param {import('@prisma/client').Prisma.TransactionClient} tx */
export const desmarcarLoteExcluido = async (tx, clienteId, id) =>
  comEntradaDasLinhas(await tx.entradaAnimais.update({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    data: { excluido_em: null, excluido_por_usuario_id: null },
    select: SELECAO,
  }));

/** @param {import('@prisma/client').Prisma.TransactionClient} tx */
export const excluirLotePorId = async (tx, clienteId, id) =>
  comEntradaDasLinhas(await tx.entradaAnimais.delete({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    select: SELECAO,
  }));

/** @param {string} loteId */
const filtroJsonLoteId = (loteId) => ({
  path: ['lote_id'],
  equals: loteId,
});

/**
 * Quatro famílias de vínculo (paridade deleteRules / P1.3; a tarefa saiu na etapa 3C: ela cita o grupo, não a entrada).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string} loteId
 * @returns {Promise<string|null>} motivo ou null se livre
 */
export const motivoBloqueioExclusaoLote = async (tx, clienteId, loteId) => {
  const mapa = await tx.movimentacaoMapa.findFirst({
    where: { cliente_id: clienteId, dados: filtroJsonLoteId(loteId) },
    select: { id: true },
  });
  if (mapa) return 'movimentacoes_mapa';

  const pecuaria = await tx.movimentacaoPecuaria.findFirst({
    where: { cliente_id: clienteId, dados: filtroJsonLoteId(loteId) },
    select: { id: true },
  });
  if (pecuaria) return 'movimentacoes_pecuarias';

  const suplementacao = await tx.suplementacaoLote.findFirst({
    where: { cliente_id: clienteId, dados: filtroJsonLoteId(loteId) },
    select: { id: true },
  });
  if (suplementacao) return 'suplementacao_lote';

  // Etapa 3C: a tarefa cita só o grupo do pasto (`posicao_id`); as colunas `lote_id`/`lote_nome` da tarefa saíram.

  const manejo = await tx.manejoTecnicoRebanho.findFirst({
    where: { cliente_id: clienteId, dados: filtroJsonLoteId(loteId) },
    select: { id: true },
  });
  if (manejo) return 'manejos_tecnicos';

  return null;
};
