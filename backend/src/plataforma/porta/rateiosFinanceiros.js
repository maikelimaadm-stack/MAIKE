/**
 * Fonte calculada: cada parte de um lançamento financeiro confirmado, pela natureza e pelo centro de custo dela (D-PROD-855).
 * O lançamento divide o valor inteiro (rateio geral) OU item a item, nunca os dois: juntar as duas tabelas não conta nada duas
 * vezes. Rascunho, cancelado, excluído e retificado não entram, como nas contas a pagar e a receber.
 */
const dia = (/** @type {Date|null} */ d) => d?.toISOString().slice(0, 10) ?? null;
const DA_NATUREZA = { select: { nome: true, pai: { select: { nome: true } } } };
const DO_LANCAMENTO = { select: { data_emissao: true, numero: true, descricao: true, parceiro_nome: true, moeda: true } };

/** @param {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} pedido */
export const lerRateios = async ({ tx, clienteId, empresaId, periodo, limite, registros = null }) => {
  const where = {
    cliente_id: clienteId, empresa_id: empresaId, ...(registros ? { operacao_id: { in: registros } } : {}),
    operacao: { is: {
      status: 'CONFIRMADO', excluido_em: null, retificado_em: null,
      ...(periodo ? { data_emissao: { ...(periodo.de ? { gte: new Date(`${periodo.de}T00:00:00Z`) } : {}), lte: new Date(`${periodo.ate}T00:00:00Z`) } } : {}),
    } },
  };
  const comum = { id: true, operacao_id: true, operacao_direcao: true, centro_custo_nome: true, centro_resultado_nome: true, valor: true, natureza: DA_NATUREZA, operacao: DO_LANCAMENTO };
  const [gerais, porItem] = [
    await tx.operacaoFinanceiraRateio.findMany({ where, select: comum, orderBy: { id: 'asc' }, take: limite }),
    await tx.operacaoFinanceiraItemRateio.findMany({ where, select: { ...comum, item: { select: { produto_nome: true, descricao: true } } }, orderBy: { id: 'asc' }, take: limite }),
  ];
  return [...gerais, ...porItem].map((/** @type {any} */ r) => ({
    _id: r.id, _registro: r.operacao_id, _numero: r.operacao.numero,
    parte_id: r.id, emissao: dia(r.operacao.data_emissao), direcao: r.operacao_direcao, natureza: r.natureza.nome, grupo: r.natureza.pai?.nome ?? r.natureza.nome,
    centro_custo: r.centro_custo_nome, centro_resultado: r.centro_resultado_nome, parceiro: r.operacao.parceiro_nome, item: r.item?.produto_nome ?? r.item?.descricao ?? null,
    lancamento: r.operacao.numero, descricao: r.operacao.descricao, moeda: r.operacao.moeda, valor: r.valor.toFixed(4),
  }));
};
