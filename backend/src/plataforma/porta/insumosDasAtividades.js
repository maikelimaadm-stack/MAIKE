/**
 * Fonte calculada: cada insumo que saiu do estoque numa atividade (D-PROD-855). Ele sai por dois caminhos: digitado no lançamento
 * da atividade, ou no diário da máquina que trabalhou nela (a calda do pulverizador). O custo da atividade soma os dois
 * (`custoDoDiario.js`), e esta lista também. O combustível fica fora: é o dos abastecimentos.
 */
const DA_ATIVIDADE = {
  select: {
    id: true, data: true, avulsoTipo: { select: { nome: true } }, area_nome: true, centro_custo_nome: true,
    avulsoArea: { select: { nome: true } }, avulsoCentroCusto: { select: { nome: true } },
    etapa: { select: { tipoAtividade: { select: { nome: true } }, processo: { select: { area: { select: { nome: true } } } } } },
  },
};
const DO_ESTOQUE = {
  id: true, produto_id: true, produto: { select: { nome_produto: true, categoria: true } }, local: { select: { nome: true } },
  movimento: { select: { quantidade: true, unidade_medida: true, valor_total: true } },
};
/** O dia inteiro, como o leitor das outras fontes. @param {{ de: string|null, ate: string }} p */
const noPeriodo = (p) => ({ data: { ...(p.de ? { gte: new Date(`${p.de}T00:00:00Z`) } : {}), lte: new Date(`${p.ate}T00:00:00Z`) } });

/** @param {any} linha @param {any} servico a atividade @param {Date} data @param {string|null} maquina */
const emLinha = (linha, servico, data, maquina) => ({
  _id: linha.id, _registro: servico.id, data: data.toISOString().slice(0, 10),
  atividade: servico.avulsoTipo?.nome ?? servico.etapa?.tipoAtividade.nome ?? null,
  pasto: servico.avulsoArea?.nome ?? servico.etapa?.processo.area.nome ?? servico.area_nome ?? null,
  centro_custo: servico.avulsoCentroCusto?.nome ?? servico.centro_custo_nome ?? null, maquina,
  produto_id: linha.produto_id, produto: linha.produto.nome_produto, categoria: linha.produto.categoria, local: linha.local.nome,
  quantidade: linha.movimento.quantidade.toFixed(), unidade: linha.movimento.unidade_medida, custo: linha.movimento.valor_total?.toFixed() ?? null,
});

/** @param {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} pedido */
export const lerInsumosDasAtividades = async ({ tx, clienteId, empresaId, periodo, recorte, limite, registros = null }) => {
  const comum = { cliente_id: clienteId, empresa_id: empresaId, ...(recorte.produto_id ? { produto_id: recorte.produto_id } : {}) };
  const digitados = await tx.apontamentoAtividadeProduto.findMany({
    where: { ...comum, ...(registros ? { apontamento_atividade_id: { in: registros } } : {}), movimentacao_estorno_id: null, apontamento: { is: { excluido_em: null, ...(periodo ? noPeriodo(periodo) : {}) } } },
    select: { ...DO_ESTOQUE, apontamento: DA_ATIVIDADE }, orderBy: { id: 'asc' }, take: limite,
  });
  const doDiario = await tx.diarioMaquinaProduto.findMany({
    where: {
      ...comum, ...(registros ? { servico_id: { in: registros } } : {}), excluido_em: null,
      diario: { is: { excluido_em: null, tipo: { not: 'abastecimento' }, ...(periodo ? noPeriodo(periodo) : {}), maquinaServico: { is: { servico: { is: { excluido_em: null } } } } } },
    },
    select: { ...DO_ESTOQUE, diario: { select: { data: true, maquinaServico: { select: { bem: { select: { nome: true } }, servico: DA_ATIVIDADE } } } } }, orderBy: { id: 'asc' }, take: limite,
  });
  return [
    ...digitados.map((/** @type {any} */ l) => emLinha(l, l.apontamento, l.apontamento.data, null)),
    ...doDiario.map((/** @type {any} */ l) => emLinha(l, l.diario.maquinaServico.servico, l.diario.data, l.diario.maquinaServico.bem.nome)),
  ];
};
