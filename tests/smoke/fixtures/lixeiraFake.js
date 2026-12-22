/** A lixeira falsa (D-PROD-735): os itens da imagem aprovada, com a mesma página do servidor. Serve aos testes de tela e às imagens. */

const JOAO = { id: 'u2', nome: 'João do Campo' };
const DONO = { id: 'u1', nome: 'Dono' };
const DIA_MS = 86400000;

const item = (id, tipo, tipo_nome, nome, por, excluido_em, dias_restantes, como_volta = 'volta_igual', porque_nao_volta = null) => ({
  id, tipo, tipo_nome, registro_id: `r-${id}`, nome, empresa_id: 'emp-1', situacao: 'NA_LIXEIRA', como_volta, pode_restaurar: como_volta !== 'sem_volta', porque_nao_volta,
  excluido_em, excluido_por: por, expira_em: new Date(Date.parse(excluido_em) + 30 * DIA_MS).toISOString(), dias_restantes, restaurado_em: null, restaurado_por: null, restaurado_como_id: null,
});

export const itensDaLixeira = () => [
  item('x1', 'Produto', 'Produto', 'Sal mineral 30 kg', JOAO, '2026-11-16T12:12:00.000Z', 30),
  item('x2', 'SaidaEstoque', 'Saída de estoque', 'Saída nº 15 · Glifosato', DONO, '2026-11-16T11:40:00.000Z', 30, 'lancado_de_novo'),
  item('x3', 'LancamentoTarefa', 'Tarefa', 'Arrumar cerca do açude', JOAO, '2026-11-15T20:05:00.000Z', 29),
  item('x4', 'AjusteEstoque', 'Ajuste de estoque', 'Ajuste nº 4 · Diesel S10', DONO, '2026-11-15T19:30:00.000Z', 29, 'sem_volta', 'a contagem vale para o dia em que foi feita'),
  item('x5', 'OperacaoFinanceira', 'Lançamento financeiro', 'Compra nº 88 · Cooperativa Mista', DONO, '2026-11-12T17:21:00.000Z', 26, 'lancado_de_novo'),
  item('x6', 'Bebedouro', 'Bebedouro', 'Bebedouro do pasto norte', DONO, '2026-11-12T13:02:00.000Z', 26),
  item('x7', 'BemPatrimonial', 'Bem', 'Roçadeira costal', DONO, '2026-11-05T14:48:00.000Z', 19),
  item('x8', 'Marca', 'Marca', 'Campo Bom', JOAO, '2026-10-28T10:55:00.000Z', 11),
  item('x9', 'LocalEstoque', 'Depósito', 'Depósito da represa', DONO, '2026-10-20T18:10:00.000Z', 3),
];

/**
 * @param {any[]} itens a lista viva (restaurar muda o item nela)
 * @param {{ method: string, path: string, query: any }} req
 * @param {{ agora?: string }} [p]
 */
export const rotearLixeira = (itens, req, { agora = '2026-11-16T13:00:00.000Z' } = {}) => {
  const q = (/** @type {string} */ k) => (typeof req.query?.get === 'function' ? req.query.get(k) : req.query?.[k]) || null;
  if (req.method === 'GET' && req.path === '/lixeira') {
    const situacao = q('situacao') === 'restaurados' ? 'RESTAURADO' : 'NA_LIXEIRA';
    const daSituacao = itens.filter((i) => i.situacao === situacao);
    const achados = daSituacao.filter((i) => (!q('tipo') || i.tipo === q('tipo')) && (!q('busca') || i.nome.toLowerCase().includes(String(q('busca')).toLowerCase())));
    const tipos = [...new Map(itens.map((i) => [i.tipo, { tipo: i.tipo, nome: i.tipo_nome }])).values()];
    return { status: 200, body: { itens: achados, tipos, proximo_cursor: null, total: achados.length, dias: 30 } };
  }
  const restaurar = req.method === 'POST' ? /^\/lixeira\/([^/]+)\/restaurar$/.exec(req.path) : null;
  if (!restaurar) return null;
  const alvo = itens.find((i) => i.id === restaurar[1]);
  if (!alvo) return { status: 404, body: { code: 'LIXEIRA_ITEM_NOT_FOUND', message: 'item não encontrado', request_id: 'req_teste' } };
  const repetido = alvo.situacao === 'RESTAURADO';
  Object.assign(alvo, { situacao: 'RESTAURADO', pode_restaurar: false, dias_restantes: null, restaurado_em: agora, restaurado_por: DONO });
  return { status: 200, body: { item: alvo, avisos: alvo.id === 'x5' ? ['O pagamento não volta: registre de novo.'] : [], repetido } };
};
