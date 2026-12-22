/**
 * D-PROD-703 — a ação da administração do produto sobre um cliente aparece também na trilha DELE (AuditLog), na mesma
 * transação. O registro completo (quem, IP, justificativa) continua só em `EventoSegurancaAdminMaike`.
 *
 * Do lado do cliente é um evento de sistema: `usuario_id` nulo, porque a administração não é um usuário da fazenda, e a
 * origem dita só como "administração do MAIKE". A justificativa é texto livre de quem opera e pode citar pessoas: aqui
 * fica fora. A senha nunca chega a esta função.
 */

import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';
import { registrarEventoDeSistema } from '../auditoria/auditService.js';

export const POR_ADMINISTRACAO = 'administração do MAIKE';

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{ requestId: string }} ctx
 * @param {string} clienteId
 * @param {{ acao: string, entidade: 'Cliente'|'Usuario', entidadeId: string, antes?: Record<string, unknown>, depois: Record<string, unknown> }} e
 */
export const registrarNaTrilhaDoCliente = (tx, ctx, clienteId, { acao, entidade, entidadeId, antes, depois }) =>
  registrarEventoDeSistema(
    { requestId: ctx.requestId, origem: ORIGENS.ADMINISTRACAO },
    clienteId,
    { acao: `administracao_maike.${acao}`, entidade, entidadeId, dadosAnteriores: antes, dadosNovos: { ...depois, por: POR_ADMINISTRACAO } },
    tx
  );
