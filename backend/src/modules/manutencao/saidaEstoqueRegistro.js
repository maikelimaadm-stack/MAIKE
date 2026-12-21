/**
 * D-PROD-644 — a saída de estoque de um registro que se CORRIGE no próprio lugar (a manutenção do bem e o diário da
 * máquina), sem estorno visível no histórico do registro.
 *
 * É o MESMO mecanismo do lançamento avulso (`apontamentoAvulsoService.editarAvulso`/`excluirAvulso`): a saída é a do
 * processo (`aplicarSaidaDoProcesso`, origem `processo_area`, fatias em `lotes_consumidos`); na correção, cada linha em
 * vigor é devolvida por dentro (`estornarSaidaDoProcesso`) e a linha nova entra; na exclusão, a devolução usa o
 * recálculo quando há movimento depois. O estorno existe só no razão do estoque (é o que mantém o saldo e o custo
 * certos); o registro mostra só as linhas em vigor, e quem alterou fica na auditoria.
 *
 * Quem chama trava o registro (FOR UPDATE) antes de ler as linhas em vigor; os produtos e os depósitos são travados
 * pelo `prepararEstoque` da E1, na ordem canônica.
 */

import { apontamentoProdutoMovimentoPosterior } from '../../shared/errors/AppError.js';
import { aplicarSaidaDoProcesso, estornarSaidaDoProcesso, numeroMovimentoProvisorio } from '../estoqueFisico/estoqueFisicoMotor.js';
import { buscarMovimentoPosterior } from '../estoqueFisico/movimentoPosterior.js';
import { aplicarExclusaoComRecalculo, planejarExclusaoComRecalculo } from '../estoqueRecalculo/estoqueExclusaoRecalculo.js';

/**
 * @typedef {{ id: string, ordem: number, produto_id: string, local_estoque_id: string, quantidade_estoque: any,
 *   movimentacao_estoque_id: string, local?: { nome?: string|null } | null }} LinhaVigente
 */

/**
 * Uma saída por linha nova (mesmo motor do lançamento da atividade). `gravar` grava a linha do registro com o movimento.
 * Devolve os ids dos movimentos (para numerar).
 * @param {any} tx @param {any} contexto
 * @param {{ empresaId: string, operacaoId: string, dia: string, motivo: string, campoErro: string,
 *   novas: Array<Record<string, any>>, preparo: { produtos: Map<string, any>, locais: Map<string, any>, quantidades: any[] },
 *   gravar: (a: { indice: number, linha: Record<string, any>, produto: any, local: any, q: any, movimentoId: string }) => Promise<void> }} a
 */
export const baixarLinhas = async (tx, contexto, { empresaId, operacaoId, dia, motivo, campoErro, novas, preparo, gravar }) => {
  const movimentos = [];
  for (const [indice, linha] of novas.entries()) {
    const produto = preparo.produtos.get(linha.produto_id);
    const local = preparo.locais.get(linha.local_estoque_id);
    const q = preparo.quantidades[indice];
    const r = await aplicarSaidaDoProcesso(tx, contexto, {
      empresaId,
      produto,
      local: { id: local.id, nome: local.nome },
      quantidadeKg: q.quantidadeEstoque,
      dia,
      origem: { operacaoId, motivo: motivo.slice(0, 200) },
      numeroMovimento: numeroMovimentoProvisorio(),
      contextoErro: { field: campoErro, indice },
      lotes: linha.lotes ?? null,
    });
    movimentos.push(r.movimento.id);
    await gravar({ indice, linha, produto, local, q, movimentoId: r.movimento.id });
  }
  return movimentos;
};

/**
 * "Nada mexeu depois" em cada linha em vigor (a regra da saída manual e do avulso), sob a trava dos produtos.
 * @param {any} tx @param {string} cli
 * @param {{ empresaId: string, vigentes: LinhaVigente[], ignorar: string[] }} a
 */
export const exigirNadaDepois = async (tx, cli, { empresaId, vigentes, ignorar }) => {
  for (const linha of vigentes) {
    const [original] = /** @type {any[]} */ (
      await tx.$queryRaw`SELECT id, numero_movimentacao, "createdAt" FROM "MovimentacaoEstoque" WHERE cliente_id = ${cli} AND id = ${linha.movimentacao_estoque_id}`
    );
    const depois = await buscarMovimentoPosterior(tx, cli, {
      empresaId,
      produtoId: linha.produto_id,
      locais: [linha.local_estoque_id],
      ignorarIds: [original.id, ...ignorar],
      desde: { createdAt: original.createdAt, numero: original.numero_movimentacao },
    });
    if (depois) {
      throw apontamentoProdutoMovimentoPosterior({ linha: linha.ordem, produto_id: linha.produto_id, local_estoque_id: linha.local_estoque_id, movimento_numero: depois.numero_movimentacao });
    }
  }
};

/**
 * Devolve por dentro as linhas em vigor (o motor devolve o que saiu, com as mesmas fatias de lote) e marca cada uma
 * com o estorno (`marcar`). A devolução tem a data de hoje na fazenda, como no avulso. Devolve os ids dos estornos.
 * @param {any} tx @param {any} contexto @param {string} cli
 * @param {{ empresaId: string, operacaoId: string, vigentes: LinhaVigente[], produtos: Map<string, any>, hoje: string,
 *   motivoEstorno: string, marcar: (linhaId: string, estornoId: string) => Promise<void> }} a
 */
export const devolverLinhas = async (tx, contexto, cli, { empresaId, operacaoId, vigentes, produtos, hoje, motivoEstorno, marcar }) => {
  const movimentos = new Map(
    (
      await tx.movimentacaoEstoque.findMany({
        where: { cliente_id: cli, id: { in: vigentes.map((l) => l.movimentacao_estoque_id) } },
        select: { id: true, lotes_consumidos: true },
      })
    ).map((/** @type {any} */ m) => [m.id, m])
  );
  const estornos = [];
  for (const linha of vigentes) {
    const fatias = movimentos.get(linha.movimentacao_estoque_id)?.lotes_consumidos;
    if (!Array.isArray(fatias) || !fatias.length) throw apontamentoProdutoMovimentoPosterior({ linha: linha.ordem, reason: 'fatias_ausentes' });
    const r = await estornarSaidaDoProcesso(tx, contexto, {
      empresaId,
      item: { ordem: linha.ordem, quantidade_estoque: linha.quantidade_estoque.toString(), movimentacao_estoque_id: linha.movimentacao_estoque_id },
      consumos: fatias.map((/** @type {any} */ f) => ({ estoque_lote_nota_id: f.lote_id, quantidade: f.quantidade })),
      produto: produtos.get(linha.produto_id),
      local: { id: linha.local_estoque_id, nome: linha.local?.nome ?? null },
      dia: hoje,
      origem: { operacaoId, motivoEstorno: motivoEstorno.slice(0, 255) },
      numeroMovimento: numeroMovimentoProvisorio(),
    });
    estornos.push(r.movimento.id);
    await marcar(linha.id, r.movimento.id);
  }
  return estornos;
};

/**
 * Exclusão do registro: devolve as linhas em vigor com o recálculo quando há movimento depois (o mesmo caminho do
 * avulso). Devolve os ids dos estornos (para numerar) e o resumo do recálculo (para a auditoria).
 * @param {any} tx @param {any} contexto @param {string} cli
 * @param {{ empresaId: string, operacaoId: string, vigentes: LinhaVigente[], produtos: Map<string, any>, hoje: string,
 *   motivoEstorno: string, ignorar: string[], marcar: (linhaId: string, estornoId: string) => Promise<void> }} a
 */
export const devolverNaExclusao = async (tx, contexto, cli, a) => {
  const planos = await planejarExclusaoComRecalculo(tx, cli, {
    empresaId: a.empresaId,
    movimentos: a.vigentes.map((l) => ({ id: l.movimentacao_estoque_id, produtoId: l.produto_id, localId: l.local_estoque_id })),
    ignorarIds: a.ignorar,
  });
  const estornos = await devolverLinhas(tx, contexto, cli, a);
  const recalculo = planos.length
    ? await aplicarExclusaoComRecalculo(tx, contexto, planos, {
        empresaId: a.empresaId,
        motivo: a.motivoEstorno.slice(0, 255),
        origem: 'processo_area',
        estornos: new Map(a.vigentes.map((l, k) => [l.movimentacao_estoque_id, estornos[k]])),
      })
    : null;
  return { estornos, recalculo };
};
