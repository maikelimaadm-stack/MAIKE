/**
 * As leituras que o app faz de verdade, para a medição pela API (D-PROD-701). `peso` = quantas vezes a rota entra no
 * rodízio de cada pessoa: o que abre com o app e com o mapa aparece mais do que uma lista de estoque.
 * @param {{ empresa: string, dia: string, desde: string }} v
 * @returns {Array<{ nome: string, url: string, peso: number }>}
 */
export const rotasDaMedicao = ({ empresa, dia, desde }) => {
  const e = `empresa_id=${encodeURIComponent(empresa)}`;
  return [
    { nome: 'contexto', url: '/auth/contexto', peso: 3 },
    { nome: 'permissoes', url: '/permissoes', peso: 3 },
    { nome: 'rebanho_posicoes', url: `/rebanho/posicoes?${e}`, peso: 3 },
    { nome: 'rebanho_saldos_dia', url: `/rebanho/saldos?${e}&data=${dia}`, peso: 3 },
    { nome: 'areas', url: '/areas-pastagem', peso: 2 },
    { nome: 'icones', url: '/configuracao-icones', peso: 2 },
    { nome: 'cocho_mudancas', url: `/suplementacao-eventos/mudancas?desde=${encodeURIComponent(desde)}`, peso: 2 },
    { nome: 'tarefas_mudancas', url: `/lancamentos-tarefa/mudancas?desde=${encodeURIComponent(desde)}`, peso: 2 },
    { nome: 'avisos', url: `/avisos?${e}`, peso: 2 },
    { nome: 'mapa_movimentacoes_500', url: '/movimentacoes-mapa?limit=500', peso: 1 },
    { nome: 'mapa_historico', url: `/movimentacoes-mapa/historico?${e}`, peso: 1 },
    { nome: 'estoque_saldo', url: `/estoque/saldo?${e}`, peso: 1 },
    { nome: 'estoque_relatorio', url: `/estoque/relatorio/estoque-atual?${e}`, peso: 1 },
    { nome: 'estoque_movimentos', url: `/estoque/movimentos?${e}`, peso: 1 },
    { nome: 'estoque_camadas', url: '/estoque-lotes-nota', peso: 1 },
    { nome: 'financeiro_lista', url: `/operacoes-financeiras?${e}`, peso: 1 },
    { nome: 'abastecimentos', url: `/patrimonio-abastecimentos?${e}`, peso: 1 },
    { nome: 'planejamentos', url: `/processos-area?${e}`, peso: 1 },
  ];
};
