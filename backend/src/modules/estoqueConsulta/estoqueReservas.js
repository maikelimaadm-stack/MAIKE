/**
 * MAIKE-ESTOQUE-RESERVA — reserva de insumos pelo planejamento das atividades (SOMENTE LEITURA: nada é gravado).
 *
 * O planejamento (Processo na área) já guarda, em cada etapa, os produtos previstos com a dose por hectare. A reserva
 * de um produto é o que ainda falta gastar nas etapas em aberto dos processos em aberto da fazenda:
 *
 *   previsto da etapa = dose por ha × área trabalhada do processo, levado à unidade de estoque do produto (a dose pode
 *                       estar numa unidade de conversão: a conta é a mesma do lançamento, `resolverUnidade`);
 *   gasto da etapa    = Σ quantidade de estoque das linhas de produto em vigor (sem estorno) dos apontamentos não
 *                       excluídos daquela etapa, do mesmo produto;
 *   reservado         = previsto − gasto, nunca abaixo de zero.
 *
 * Entram só os processos ABERTO e as etapas PENDENTE ou EM_ANDAMENTO (vazia = PENDENTE). Etapa feita, pulada,
 * processo concluído ou cancelado não reservam nada. A data prevista é a do andamento (reprogramada pelo que já foi
 * feito e pelo hoje da fazenda), a mesma que a tela do planejamento mostra; `ate` corta pela data prevista.
 *
 * O planejamento não escolhe depósito: a reserva é do produto NA FAZENDA, e o disponível é o saldo da fazenda (todas as
 * camadas dos depósitos dela, como o saldo do estoque) menos o reservado. Disponível negativo = vai faltar; `falta`
 * diz quanto. Uma dose cuja unidade não converte mais para a de estoque (conversão tirada do cadastro) não entra na
 * conta e volta marcada `sem_conversao`, para a tela avisar em vez de esconder.
 */
import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { CASAS_QUANTIDADE, arredondar, dec } from '../financeiro/decimalFinanceiro.js';
import { SELECT_CONVERSOES, resolverUnidade, unidadeEstoqueEfetiva } from '../produtos/produtoUnidadesConversao.js';
import { andamentoDoProcesso } from '../processosArea/datasPrevistas.js';
import { hojeParaMostrar } from '../processosArea/processoAreaService.js';
import { exigirEmpresaDoTenant, invalido } from '../gestao/gestaoComum.js';
import { ehDiaValido } from '../patrimonio/patrimonioComum.js';

const LEITURA = Object.freeze({ maxWait: 2000, timeout: 9000, isolationLevel: /** @type {const} */ ('RepeatableRead') });

/** Situações da etapa que ainda reservam (vazia = PENDENTE, como no planejamento). */
export const ETAPAS_QUE_RESERVAM = Object.freeze(['PENDENTE', 'EM_ANDAMENTO']);

const texto = (/** @type {any} */ v) => dec(v ?? 0).toFixed(CASAS_QUANTIDADE);
const dia = (/** @type {any} */ d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ?? null);
const zero = () => dec(0);
const SEM_CONVERSAO = Symbol('sem_conversao');

/**
 * O previsto de uma linha do planejamento, na unidade de estoque do produto, ou `SEM_CONVERSAO`.
 * @param {any} produto com `unidade_principal_estoque`, `peso_por_saco_kg` e `unidadesConversao`
 * @param {{dose_por_ha: any, unidade: string}} linha @param {any} areaHa
 */
export const previstoNaUnidadeDeEstoque = (produto, linha, areaHa) => {
  const bruto = dec(linha.dose_por_ha ?? 0).times(dec(areaHa ?? 0));
  try {
    const unidade = resolverUnidade(produto, String(linha.unidade ?? '').trim().toUpperCase() || unidadeEstoqueEfetiva(produto), {
      uso: null,
      erro: (reason) => Object.assign(new Error(reason), { reason }),
    });
    return unidade.quantidadeEstoque(bruto);
  } catch {
    return SEM_CONVERSAO;
  }
};

/**
 * A conta da reserva, pura (o serviço lê o banco e entrega aqui).
 * @param {{processos: any[], produtos: Map<string, any>, saldos: Map<string, any>, hoje: string|null, ate?: string|null, produtoId?: string|null}} entrada
 */
export const calcularReservas = ({ processos, produtos, saldos, hoje, ate = null, produtoId = null }) => {
  /** @type {Map<string, {reservado: any, linhas: any[]}>} */
  const porProduto = new Map();
  for (const processo of processos) {
    if (processo.situacao !== 'ABERTO') continue;
    const etapas = (processo.etapas ?? []).map((e) => ({ ...e, situacao: e.situacao ?? 'PENDENTE', data_conclusao: dia(e.data_conclusao) }));
    const andamento = andamentoDoProcesso(dia(processo.data_inicio), etapas, hoje, processo.situacao);
    etapas.forEach((etapa, indice) => {
      if (!ETAPAS_QUE_RESERVAM.includes(etapa.situacao)) return;
      const dataPrevista = andamento.etapas[indice]?.data_prevista ?? null;
      if (ate && dataPrevista && dataPrevista > ate) return;
      for (const linha of etapa.produtos ?? []) {
        if (produtoId && linha.produto_id !== produtoId) continue;
        const produto = produtos.get(linha.produto_id);
        if (!produto) continue;
        const gasto = (etapa.apontamentos ?? [])
          .flatMap((a) => a.produtos ?? [])
          .filter((l) => l.produto_id === linha.produto_id)
          .reduce((soma, l) => soma.plus(dec(l.quantidade_estoque ?? 0)), zero());
        const previsto = previstoNaUnidadeDeEstoque(produto, linha, processo.area_trabalhada_ha);
        const semConversao = previsto === SEM_CONVERSAO;
        const resto = semConversao ? null : /** @type {any} */ (previsto).minus(gasto);
        const reservado = resto === null ? null : arredondar(resto.lt(0) ? zero() : resto, CASAS_QUANTIDADE);
        if (!semConversao && reservado.lte(0)) continue;
        const grupo = porProduto.get(linha.produto_id) ?? { reservado: zero(), linhas: [] };
        if (!semConversao) grupo.reservado = grupo.reservado.plus(reservado);
        grupo.linhas.push({
          processo_area_id: processo.id,
          area_id: processo.area_id,
          area_nome: processo.area_nome,
          modelo_processo_nome: processo.modelo_processo_nome,
          etapa_id: etapa.id,
          etapa_ordem: etapa.ordem,
          tipo_atividade_nome: etapa.tipo_atividade_nome,
          situacao_etapa: etapa.situacao,
          data_prevista: dataPrevista,
          atrasada: Boolean(andamento.etapas[indice]?.atraso_dias),
          dose_por_ha: texto(linha.dose_por_ha),
          unidade_dose: linha.unidade,
          area_trabalhada_ha: texto(processo.area_trabalhada_ha),
          previsto: semConversao ? null : texto(previsto),
          gasto: texto(gasto),
          reservado: semConversao ? null : texto(reservado),
          sem_conversao: semConversao,
        });
        porProduto.set(linha.produto_id, grupo);
      }
    });
  }
  const items = [...porProduto.entries()].map(([id, grupo]) => {
    const produto = produtos.get(id);
    const saldo = dec(saldos.get(id) ?? 0);
    const disponivel = saldo.minus(grupo.reservado);
    const linhas = grupo.linhas.sort((a, b) => String(a.data_prevista ?? '9999').localeCompare(String(b.data_prevista ?? '9999')) || a.area_nome.localeCompare(b.area_nome) || a.etapa_ordem - b.etapa_ordem);
    return {
      produto_id: id,
      produto_nome: produto.nome_produto,
      produto_codigo: produto.codigo_interno ?? null,
      unidade: unidadeEstoqueEfetiva(produto),
      saldo: texto(saldo),
      reservado: texto(grupo.reservado),
      disponivel: texto(disponivel),
      falta: texto(disponivel.lt(0) ? disponivel.negated() : 0),
      linhas_sem_conversao: linhas.filter((l) => l.sem_conversao).length,
      proxima_data: linhas.find((l) => l.data_prevista)?.data_prevista ?? null,
      reservas: linhas,
    };
  });
  // Primeiro o que vai faltar (maior falta), depois pelo nome.
  items.sort((a, b) => dec(b.falta).comparedTo(dec(a.falta)) || a.produto_nome.localeCompare(b.produto_nome));
  return items;
};

/**
 * GET /estoque/reservas — a reserva de insumos da fazenda pelo planejamento.
 * @param {any} contexto @param {{empresa_id?: string, produto_id?: string, ate?: string}} query
 */
export const reservas = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  const ate = query.ate || null;
  if (ate && !ehDiaValido(ate)) throw invalido('ate não é uma data válida (AAAA-MM-DD)', { field: 'ate', reason: 'data_invalida' });
  const produtoId = query.produto_id || null;

  const [processos, hoje] = await emTransacao(LEITURA, async (tx) => [
    await tx.processoArea.findMany({
      where: { cliente_id: cli, empresa_id: empresaId, situacao: 'ABERTO' },
      orderBy: [{ data_inicio: 'asc' }, { id: 'asc' }],
      select: {
        id: true, area_id: true, area_nome: true, modelo_processo_nome: true, data_inicio: true, area_trabalhada_ha: true, situacao: true,
        etapas: {
          orderBy: { ordem: 'asc' },
          select: {
            id: true, ordem: true, tipo_atividade_nome: true, dias_apos_anterior: true, situacao: true, data_conclusao: true,
            produtos: {
              where: produtoId ? { produto_id: produtoId } : undefined,
              orderBy: { ordem: 'asc' },
              select: { produto_id: true, unidade: true, dose_por_ha: true },
            },
            apontamentos: {
              where: { excluido_em: null },
              select: { produtos: { where: { movimentacao_estorno_id: null }, select: { produto_id: true, quantidade_estoque: true } } },
            },
          },
        },
      },
    }),
    await hojeParaMostrar(tx, cli, empresaId),
  ]);

  const ids = [...new Set(processos.flatMap((p) => p.etapas.flatMap((e) => e.produtos.map((l) => l.produto_id))))];
  const [lista, somas] = ids.length
    ? await emTransacao(LEITURA, async (tx) => [
      await tx.produto.findMany({
        where: { cliente_id: cli, id: { in: ids } },
        select: { id: true, nome_produto: true, codigo_interno: true, unidade_principal_estoque: true, peso_por_saco_kg: true, unidadesConversao: SELECT_CONVERSOES },
      }),
      await tx.$queryRaw(Prisma.sql`
        SELECT c.produto_id, SUM(c.quantidade_disponivel) AS quantidade
          FROM "EstoqueLoteNota" c
         WHERE c.cliente_id = ${cli} AND c.empresa_id = ${empresaId}
           AND c.status IN ('Disponivel', 'Esgotado')
           AND c.produto_id IN (${Prisma.join(ids)})
         GROUP BY c.produto_id`),
    ])
    : [[], []];

  const items = calcularReservas({
    processos,
    produtos: new Map(lista.map((p) => [p.id, p])),
    saldos: new Map(/** @type {any[]} */ (somas).map((r) => [r.produto_id, r.quantidade])),
    hoje,
    ate,
    produtoId,
  });
  return { empresa_id: empresaId, hoje, ate, items, total: items.length, faltando: items.filter((i) => dec(i.falta).gt(0)).length };
};
