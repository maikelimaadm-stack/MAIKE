/**
 * O que o Mapa Geral relê depois de mexer numa tarefa (criar, editar, agir, excluir): só as tarefas e o histórico
 * delas. É o `detail` do evento `atualizar-mapa`; `soEstas` (D-PROD-701) diz ao mapa para não mexer nas outras chaves.
 */
export const AVISO_DA_TAREFA_AO_MAPA = Object.freeze({ cacheKeys: Object.freeze(["tarefas", "historicoTarefa"]), soEstas: true });
