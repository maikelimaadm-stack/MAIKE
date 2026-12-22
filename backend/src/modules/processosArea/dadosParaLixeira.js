/**
 * D-PROD-730 — o que a atividade, o diário e a manutenção guardam na lixeira para poderem ser lançados de novo.
 *
 * O item guarda o CORPO de lançar (as linhas em vigor na hora da exclusão, os decimais em texto) e, à parte, o que o
 * corpo não leva e o cadastro pode ter mudado depois: o custo do dia, o medidor e o valor da saída. Nome de pessoa não
 * entra: só o id. Quem lança de volta é `lixeira/refazer/maquinas.js`.
 */

import { MODO_LOTE } from '../estoqueFisico/estoqueFisicoMotor.js';
import { dataPura } from './servicoComum.js';

/**
 * A volta, para o comando de lançar: `aoGravar` roda na transação dele, com o registro e as linhas já gravados.
 * `linhas`: as saídas do estoque no lugar das do corpo (o diário, cujo corpo não leva lote).
 * @typedef {{ aoGravar: (tx: any, id: string) => Promise<void>, linhas?: any[] }} Restauracao
 */

/** Decimal do banco em texto, ou nulo. @param {any} v */
const texto = (v) => (v === null || v === undefined ? null : v.toString());

/** `Roçada · Pasto 3 · 12/03/2027`: as partes que existem e o dia. @param {Array<string|null|undefined>} partes @param {Date} dia */
export const nomeNaLixeira = (partes, dia) => [...partes, String(dataPura(dia)).split('-').reverse().join('/')].filter(Boolean).join(' · ');

/**
 * As saídas do estoque em vigor, no formato do corpo de lançar: a unidade e a quantidade digitadas, a de estoque para
 * conferir (se o fator do cadastro mudou, a volta é recusada) e os mesmos lotes. Com o valor de cada saída.
 * @param {any} tx @param {string} cli @param {Array<Record<string, any>>} linhas
 */
export const linhasParaRefazer = async (tx, cli, linhas) => {
  if (!linhas.length) return { linhas: [], saidas: [] };
  const movimentos = new Map(
    (
      await tx.movimentacaoEstoque.findMany({
        where: { cliente_id: cli, id: { in: linhas.map((l) => l.movimentacao_estoque_id) } },
        select: { id: true, modo_saida_fifo: true, lotes_consumidos: true, valor_total: true },
      })
    ).map((/** @type {any} */ m) => [m.id, m])
  );
  return {
    linhas: linhas.map((l) => {
      const m = movimentos.get(l.movimentacao_estoque_id);
      const lotes = m?.modo_saida_fifo === MODO_LOTE ? m.lotes_consumidos : null;
      return {
        produto_id: l.produto_id,
        local_estoque_id: l.local_estoque_id,
        unidade_lancamento: l.unidade,
        quantidade_lancamento: texto(l.quantidade),
        quantidade: texto(l.quantidade_estoque),
        ...(lotes ? { lotes: lotes.map((/** @type {any} */ f) => ({ estoque_lote_nota_id: f.lote_id, quantidade: f.quantidade })) } : {}),
      };
    }),
    saidas: linhas.map((l) => ({ produto_nome: l.produto?.nome_produto ?? null, valor: texto(movimentos.get(l.movimentacao_estoque_id)?.valor_total) })),
  };
};

/**
 * O lançamento da atividade (avulso ou de etapa), com as máquinas que a exclusão tirou do serviço.
 * @param {any} tx @param {string} cli @param {Record<string, any>} a o lançamento com as linhas em vigor e os operadores
 * @param {{ onde: Record<string, any>, maquinasEncerradas: string[] }} p `onde`: os campos do corpo que dizem onde foi
 */
export const dadosDoApontamento = async (tx, cli, a, { onde, maquinasEncerradas }) => {
  const { linhas, saidas } = await linhasParaRefazer(tx, cli, a.produtos ?? []);
  const maquinas = /** @type {any[]} */ (a.maquinas ?? []);
  const maoObra = /** @type {any[]} */ (a.maoObra ?? []);
  return {
    corpo: {
      ...onde,
      data: dataPura(a.data),
      quantidade: a.quantidade === null ? null : Number(a.quantidade),
      observacao: a.observacao ?? null,
      operador_id: a.operador_id ?? null,
      produtos: linhas,
      maquinas: maquinas.map((m) => ({
        bem_id: m.bem_id,
        implemento_bem_id: m.implemento_bem_id ?? null,
        leitura_inicial: texto(m.leitura_inicial),
        leitura_final: texto(m.leitura_final),
        confirmar_salto: true, // o salto já foi confirmado no lançamento original
        operador_id: m.operador_id ?? null,
        servico_tipo_id: m.servico_tipo_id ?? null,
        area_feita: texto(m.area_feita),
      })),
      mao_de_obra: maoObra.map((p) => ({ parceiro_id: p.parceiro_id, unidade: p.unidade, quantidade: texto(p.quantidade) })),
    },
    original: {
      usuario_id: a.usuario_id,
      createdAt: a.createdAt,
      medido_em: a.medido_em,
      maquinas: maquinas.map((m) => ({ nome: m.bem?.nome ?? null, medidor_tipo: m.medidor_tipo, medidor_unidade: m.medidor_unidade ?? null, custo_unitario: texto(m.custo_unitario) })),
      mao_de_obra: maoObra.map((p) => ({ custo_unitario: texto(p.custo_unitario) })),
      saidas,
      maquinas_encerradas: maquinasEncerradas,
    },
  };
};
