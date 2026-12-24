/**
 * Repositório do Processo na área e das etapas dele (ATIVIDADES-C). Espelho do de ModeloProcesso.
 * ATIVIDADES-D: a situação da etapa e os apontamentos dela (o que foi feito em cada dia).
 * ATIVIDADES-E1: os produtos previstos da etapa e os produtos gastos em cada apontamento (saída do estoque).
 * ATIVIDADES-E2: as máquinas e a mão de obra de cada apontamento (as linhas em vigor).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { SELECT_CONVERSOES } from '../produtos/produtoUnidadesConversao.js';
import { completarComSaidasDoDiario } from './custoDoDiario.js';
import { completarComOperadores } from './operadorLancamento.js';

const SELECAO_ETAPA = Object.freeze({
  id: true,
  ordem: true,
  tipo_atividade_id: true,
  tipo_atividade_nome: true,
  dias_apos_anterior: true,
  observacao: true,
});

export const SELECAO_APONTAMENTO = Object.freeze({
  id: true,
  processo_area_etapa_id: true,
  data: true,
  quantidade: true,
  medido_em: true,
  concluiu_etapa: true,
  observacao: true,
  usuario_id: true,
  usuario_nome: true,
  createdAt: true,
  // ATIVIDADES-E1: as linhas de produto ainda em vigor (sem estorno), com o valor lido do movimento de saída.
  produtos: {
    where: { movimentacao_estorno_id: null },
    select: {
      id: true,
      ordem: true,
      produto_id: true,
      local_estoque_id: true,
      unidade: true,
      quantidade: true,
      fator: true,
      quantidade_estoque: true,
      movimentacao_estoque_id: true,
      produto: { select: { nome_produto: true, unidade_principal_estoque: true } },
      local: { select: { nome: true } },
      movimento: { select: { valor_total: true, numero_movimentacao: true } },
    },
    orderBy: { ordem: /** @type {const} */ ('asc') },
  },
  // ATIVIDADES-E2: as máquinas e a mão de obra em vigor (sem `excluido_em`), com os nomes.
  maquinas: {
    where: { excluido_em: null },
    select: {
      id: true,
      ordem: true,
      bem_id: true,
      implemento_bem_id: true,
      medidor_tipo: true,
      medidor_unidade: true,
      leitura_inicial: true,
      leitura_final: true,
      uso: true,
      custo_unitario: true,
      bem: { select: { nome: true, codigo_frota: true } },
      implemento: { select: { nome: true } },
    },
    orderBy: { ordem: /** @type {const} */ ('asc') },
  },
  maoObra: {
    where: { excluido_em: null },
    select: { id: true, ordem: true, parceiro_id: true, unidade: true, quantidade: true, custo_unitario: true, parceiro: { select: { nome: true } } },
    orderBy: { ordem: /** @type {const} */ ('asc') },
  },
});

/** ATIVIDADES-E1: o produto previsto na etapa do processo. */
const SELECAO_PRODUTO_PREVISTO = Object.freeze({
  id: true,
  ordem: true,
  produto_id: true,
  produto_nome: true,
  unidade: true,
  dose_por_ha: true,
});

/** A etapa do processo com a situação, a unidade do tipo de atividade e os apontamentos (ATIVIDADES-D). */
const SELECAO_ETAPA_DO_PROCESSO = Object.freeze({
  ...SELECAO_ETAPA,
  situacao: true,
  data_conclusao: true,
  motivo_pulo: true,
  tipoAtividade: { select: { medido_em: true, pede_produto: true, pede_maquina: true, pede_mao_de_obra: true } },
  produtos: { select: SELECAO_PRODUTO_PREVISTO, orderBy: { ordem: /** @type {const} */ ('asc') } },
  apontamentos: {
    // ATIVIDADES-E1: o apontamento excluído (com produto, exclusão lógica) some de tudo.
    where: { excluido_em: null },
    select: SELECAO_APONTAMENTO,
    orderBy: [{ data: /** @type {const} */ ('asc') }, { createdAt: /** @type {const} */ ('asc') }, { id: /** @type {const} */ ('asc') }],
  },
});

const SELECAO = Object.freeze({
  id: true,
  cliente_id: true,
  empresa_id: true,
  area_id: true,
  area_nome: true,
  modelo_processo_id: true,
  modelo_processo_nome: true,
  data_inicio: true,
  area_trabalhada_ha: true,
  situacao: true,
  motivo_cancelamento: true,
  observacao: true,
  createdAt: true,
  updatedAt: true,
  // O setor e o tamanho são lidos da área agora (o setor da lista e o teto da área trabalhada).
  area: { select: { setor_id: true, setor_nome: true, tamanho_hectares: true } },
  etapas: { select: SELECAO_ETAPA_DO_PROCESSO, orderBy: { ordem: /** @type {const} */ ('asc') } },
});

/**
 * ATIVIDADES-D: situação vazia (etapa criada antes da coluna existir) é PENDENTE.
 * @template {Record<string, any>|null} P @param {P} processo @returns {P}
 */
const comSituacaoDaEtapa = (processo) =>
  processo && Array.isArray(processo.etapas)
    ? { ...processo, etapas: processo.etapas.map((etapa) => ({ ...etapa, situacao: etapa.situacao ?? 'PENDENTE' })) }
    : processo;

/**
 * Máquinas do serviço: o operador de cada apontamento e os campos novos de cada máquina, lidos à parte (só quando o
 * banco já tem as colunas; os selects fixos acima não mudam). E o que saiu pelo diário das máquinas de cada um, para o custo.
 * @param {any} db @param {string} clienteId @param {Array<Record<string, any>|null>} processos
 */
const comOperadores = async (db, clienteId, processos) => {
  const apontamentos = processos.flatMap((p) => (p && Array.isArray(p.etapas) ? p.etapas.flatMap((e) => (Array.isArray(e.apontamentos) ? e.apontamentos : [])) : []));
  await completarComOperadores(db, clienteId, apontamentos);
  await completarComSaidasDoDiario(db, clienteId, apontamentos);
  return processos;
};

/** A ordem da lista inteira, de sempre. */
const ORDEM_DA_LISTA = Object.freeze([{ data_inicio: /** @type {const} */ ('desc') }, { area_nome: /** @type {const} */ ('asc') }, { id: /** @type {const} */ ('asc') }]);

/**
 * D-PROD-874: quantos planejamentos completos por vez. A leitura aninhada vira, no banco, uma condição por lançamento
 * ("(cliente, id) OU (cliente, id)…"): com 3 mil lançamentos numa consulta só, o PostgreSQL gastava segundos só para
 * montar o plano, e com 80 mil desistia ("stack depth limit exceeded"). Em blocos, o custo é o da quantidade lida.
 */
export const PROCESSOS_POR_BLOCO = 40;

/**
 * Os planejamentos completos, na ordem dos ids. O que foi excluído no meio do caminho não vem.
 * @param {string} clienteId @param {string[]} ids
 */
export const lerProcessosArea = async (clienteId, ids) => {
  const prisma = getPrismaClient();
  /** @type {any[]} */
  const lidos = [];
  for (let i = 0; i < ids.length; i += PROCESSOS_POR_BLOCO) {
    const bloco = ids.slice(i, i + PROCESSOS_POR_BLOCO);
    const registros = await prisma.processoArea.findMany({ where: { cliente_id: clienteId, id: { in: bloco } }, select: SELECAO });
    await comOperadores(prisma, clienteId, registros);
    const porId = new Map(registros.map((r) => [r.id, r]));
    for (const id of bloco) {
      const registro = porId.get(id);
      if (registro) lidos.push(comSituacaoDaEtapa(registro));
    }
  }
  return lidos;
};

/** @param {string} clienteId @param {{empresa_id?: string}} [filtros] */
export const listarProcessosArea = async (clienteId, filtros = {}) => {
  const ids = await getPrismaClient().processoArea.findMany({
    where: { cliente_id: clienteId, ...(filtros.empresa_id ? { empresa_id: filtros.empresa_id } : {}) },
    orderBy: [...ORDEM_DA_LISTA],
    select: { id: true },
  });
  return lerProcessosArea(clienteId, ids.map((r) => r.id));
};

/**
 * D-PROD-874: todos os planejamentos da fazenda, só com o que a busca, os filtros e a ordem usam (uma linha curta, sem
 * etapas nem lançamentos), na ordem da lista. O setor é o da área agora, como na lista completa.
 * @param {string} clienteId @param {string} empresaId
 */
export const listarLinhasDosProcessos = async (clienteId, empresaId) => {
  const prisma = getPrismaClient();
  const linhas = await prisma.processoArea.findMany({
    where: { cliente_id: clienteId, empresa_id: empresaId },
    orderBy: [...ORDEM_DA_LISTA],
    select: { id: true, area_id: true, area_nome: true, modelo_processo_id: true, modelo_processo_nome: true, observacao: true, situacao: true, data_inicio: true },
  });
  const areas = await prisma.areaPastagem.findMany({
    where: { cliente_id: clienteId, id: { in: [...new Set(linhas.map((l) => l.area_id))] } },
    select: { id: true, setor_id: true, setor_nome: true },
  });
  const setorDa = new Map(areas.map((a) => [a.id, a]));
  return linhas.map((l) => ({ ...l, setor_id: setorDa.get(l.area_id)?.setor_id ?? null, setor_nome: setorDa.get(l.area_id)?.setor_nome ?? null }));
};

/**
 * As etapas destes planejamentos, só com o que o atraso usa, por planejamento.
 * @param {string} clienteId @param {string[]} processoIds
 */
export const listarEtapasParaOAtraso = async (clienteId, processoIds) => {
  /** @type {Map<string, Array<{ dias_apos_anterior: number, situacao: string, data_conclusao: Date|null }>>} */
  const porProcesso = new Map();
  if (!processoIds.length) return porProcesso;
  const etapas = await getPrismaClient().processoAreaEtapa.findMany({
    where: { cliente_id: clienteId, processo_area_id: { in: processoIds } },
    orderBy: { ordem: 'asc' },
    select: { processo_area_id: true, dias_apos_anterior: true, situacao: true, data_conclusao: true },
  });
  for (const { processo_area_id: id, ...etapa } of etapas) {
    const lista = porProcesso.get(id) ?? [];
    lista.push({ ...etapa, situacao: etapa.situacao ?? 'PENDENTE' });
    porProcesso.set(id, lista);
  }
  return porProcesso;
};

/**
 * @param {string} clienteId @param {string} id @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const buscarProcessoArea = async (clienteId, id, tx) => {
  const cliente = tx || getPrismaClient();
  const registro = await cliente.processoArea.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: SELECAO });
  await comOperadores(cliente, clienteId, [registro]);
  return comSituacaoDaEtapa(registro);
};

/**
 * O modelo com as etapas e o estado do tipo de atividade de cada uma.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id
 */
export const buscarModeloParaAplicar = async (tx, clienteId, id) =>
  tx.modeloProcesso.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    select: {
      id: true,
      nome: true,
      vale_para: true,
      ativo: true,
      etapas: {
        select: {
          ...SELECAO_ETAPA,
          // O modelo é só a atividade: nada de produto previsto vem dele. `pede_produto` diz se a etapa do
          // planejamento aceita os produtos previstos digitados no corpo do criar.
          tipoAtividade: { select: { ativo: true, nome: true, pede_produto: true } },
        },
        orderBy: { ordem: 'asc' },
      },
    },
  });

/** As áreas pedidas, deste cliente. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string[]} ids */
export const buscarAreasParaAplicar = async (tx, clienteId, ids) =>
  tx.areaPastagem.findMany({
    where: { cliente_id: clienteId, id: { in: ids } },
    select: { id: true, nome: true, empresa_id: true, ativo: true, tipo_cultura: true, tamanho_hectares: true },
  });

/** O tamanho atual do pasto. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} areaId */
export const buscarTamanhoDaArea = async (tx, clienteId, areaId) =>
  tx.areaPastagem.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id: areaId } },
    select: { tamanho_hectares: true },
  });

/**
 * Os processos ABERTOS destas áreas (no máximo 1 por área).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string[]} areaIds
 */
export const buscarAbertosDasAreas = async (tx, clienteId, areaIds) =>
  tx.processoArea.findMany({
    where: { cliente_id: clienteId, area_id: { in: areaIds }, situacao: 'ABERTO' },
    select: { id: true, area_id: true, area_nome: true, modelo_processo_nome: true, data_inicio: true },
  });

/**
 * Cria o processo com as etapas (dentro da transação de quem chama).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} dados
 * @param {Array<{ordem: number, tipo_atividade_id: string, tipo_atividade_nome: string, dias_apos_anterior: number, observacao: string|null}>} etapas
 */
export const inserirProcessoArea = async (tx, dados, etapas) => {
  const { id } = await tx.processoArea.create({ data: dados, select: { id: true } });
  for (const { produtos, ...etapa } of /** @type {Array<any>} */ (etapas)) {
    const criada = await tx.processoAreaEtapa.create({
      data: { ...etapa, situacao: 'PENDENTE', cliente_id: dados.cliente_id, processo_area_id: id },
      select: { id: true },
    });
    // Os produtos previstos digitados no planejamento (já conferidos para a fazenda do processo).
    if (Array.isArray(produtos) && produtos.length) {
      await tx.processoAreaEtapaProduto.createMany({
        data: produtos.map((p) => ({ ...p, cliente_id: dados.cliente_id, processo_area_etapa_id: criada.id })),
      });
    }
  }
  return id;
};

/** ATIVIDADES-E1: os produtos (ativos ou não) pelos ids, com a fazenda e a unidade. */
export const buscarProdutosPorId = async (tx, clienteId, ids) =>
  ids.length
    ? tx.produto.findMany({
        where: { cliente_id: clienteId, id: { in: ids } },
        // As conversões conferem a unidade da dose prevista (a de estoque ou uma conversão com uso em saída).
        select: { id: true, empresa_id: true, nome_produto: true, unidade_principal_estoque: true, peso_por_saco_kg: true, ativo: true, unidadesConversao: SELECT_CONVERSOES },
      })
    : [];

/**
 * Troca a lista inteira de produtos previstos de uma etapa do planejamento (dentro da transação de quem chama, com o
 * processo travado). Os apontamentos já lançados não mudam.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} etapaId
 * @param {Array<{ordem: number, produto_id: string, produto_nome: string, unidade: string, dose_por_ha: string}>} linhas
 */
export const trocarProdutosPrevistosDaEtapa = async (tx, clienteId, etapaId, linhas) => {
  await tx.processoAreaEtapaProduto.deleteMany({ where: { cliente_id: clienteId, processo_area_etapa_id: etapaId } });
  if (linhas.length) {
    await tx.processoAreaEtapaProduto.createMany({
      data: linhas.map((l) => ({ ...l, cliente_id: clienteId, processo_area_etapa_id: etapaId })),
    });
  }
};

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id @param {any} dados */
export const atualizarProcessoAreaPorId = async (tx, clienteId, id, dados) =>
  tx.processoArea.update({ where: { cliente_id_id: { cliente_id: clienteId, id } }, data: dados, select: { id: true } });

/** As etapas saem junto (FK ON DELETE CASCADE). @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id */
export const excluirProcessoAreaPorId = async (tx, clienteId, id) =>
  tx.processoArea.delete({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: { id: true } });

// ---------------------------------------------------------------------------
// ATIVIDADES-D — apontamentos e situação da etapa.
// ---------------------------------------------------------------------------

/**
 * Trava o processo (FOR UPDATE) para os comandos de um mesmo processo serem um de cada vez: a situação das etapas e a
 * do processo são recalculadas a partir do que está gravado, sem corrida.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id
 */
export const travarProcessoArea = async (tx, clienteId, id) => {
  await tx.$queryRaw`SELECT id FROM "ProcessoArea" WHERE cliente_id = ${clienteId} AND id = ${id} FOR UPDATE`;
};

/** O fuso das fazendas, para o "hoje" da lista. @param {string} clienteId @param {string[]} empresaIds */
export const buscarFusosDasEmpresas = async (clienteId, empresaIds) =>
  getPrismaClient().empresa.findMany({ where: { cliente_id: clienteId, id: { in: empresaIds } }, select: { id: true, fuso_horario: true } });

/** O nome de quem lança. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} usuarioId */
export const buscarNomeDoUsuario = async (tx, clienteId, usuarioId) =>
  tx.usuario.findFirst({ where: { cliente_id: clienteId, id: usuarioId }, select: { nome: true, login: true } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} dados */
export const inserirApontamento = async (tx, dados) => tx.apontamentoAtividade.create({ data: dados, select: { id: true } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id @param {any} dados */
export const atualizarApontamentoPorId = async (tx, clienteId, id, dados) =>
  tx.apontamentoAtividade.update({ where: { cliente_id_id: { cliente_id: clienteId, id } }, data: dados, select: { id: true } });

/**
 * Apaga o apontamento SEM produto (nada de custo nele). O que tem produto é excluído de forma lógica
 * (`marcarApontamentoExcluido`): as linhas e os estornos ficam.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id
 */
export const excluirApontamentoPorId = async (tx, clienteId, id) =>
  tx.apontamentoAtividade.delete({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: { id: true } });

/** ATIVIDADES-E1. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id */
export const marcarApontamentoExcluido = async (tx, clienteId, id) =>
  tx.apontamentoAtividade.update({ where: { cliente_id_id: { cliente_id: clienteId, id } }, data: { excluido_em: new Date() }, select: { id: true } });

/** ATIVIDADES-E1: todas as linhas de produto do apontamento (as em vigor e as estornadas). */
export const contarLinhasDoApontamento = async (tx, clienteId, apontamentoId) =>
  tx.apontamentoAtividadeProduto.count({ where: { cliente_id: clienteId, apontamento_atividade_id: apontamentoId } });

/** ATIVIDADES-E1. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} dados */
export const inserirLinhaProduto = async (tx, dados) => tx.apontamentoAtividadeProduto.create({ data: dados, select: { id: true } });

/** ATIVIDADES-E1: a linha ganha o movimento de estorno (nunca é apagada). */
export const marcarLinhaEstornada = async (tx, clienteId, id, estornoId) =>
  tx.apontamentoAtividadeProduto.update({ where: { cliente_id_id: { cliente_id: clienteId, id } }, data: { movimentacao_estorno_id: estornoId }, select: { id: true } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id @param {any} dados */
export const atualizarEtapaPorId = async (tx, clienteId, id, dados) =>
  tx.processoAreaEtapa.update({ where: { cliente_id_id: { cliente_id: clienteId, id } }, data: dados, select: { id: true } });
