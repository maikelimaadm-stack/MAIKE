/**
 * D-PROD-644 — o registro do diário foi excluído (exclusão lógica)? Antes da migration 20270103100000_manutencao_bem a
 * coluna não existe e nenhum registro está excluído (a pergunta nem vai ao banco).
 */

import { bancoTemManutencao } from '../manutencao/manutencaoBanco.js';

/**
 * @param {any} tx @param {string} cli @param {string} id
 * @returns {Promise<boolean>}
 */
export const diarioExcluido = async (tx, cli, id) => {
  if (!(await bancoTemManutencao(tx))) return false;
  const d = await tx.diarioMaquina.findFirst({ where: { cliente_id: cli, id, NOT: { excluido_em: null } }, select: { id: true } });
  return Boolean(d);
};
