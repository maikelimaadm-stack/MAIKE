/**
 * D-PROD-702 — a origem NASCIMENTO (a entrada escondida que rastreia os filhotes) quando o nascimento é excluído de vez.
 *
 * A exclusão definitiva apaga o evento e as partidas; os filhotes saem do pasto e a origem fica sem cabeça nenhuma. Ela
 * sai do cadastro como toda entrada cujo fato foi desfeito no ledger: exclusão LÓGICA (`excluido_em`), na mesma transação
 * e com auditoria. A linha fica, com o evento apagado em `nascimento_evento_id`, só como histórico. Mora aqui, e não no
 * motor do rebanho, porque quem exclui entrada é o cadastro (`gate:rebanho-ssot`).
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { MOTIVO_ORIGEM_NASCIMENTO, desmarcarLoteExcluido, marcarLoteExcluido } from './loteRepository.js';

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx a transação que apagou o evento
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresaId: string, eventoId: string, movimentacaoId: string, motivo: string }} p
 */
export const excluirOrigemDoNascimento = async (tx, contexto, { empresaId, eventoId, movimentacaoId, motivo }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const origens = await tx.entradaAnimais.findMany({
    where: { cliente_id: auth.clienteId, empresa_id: empresaId, tipo: MOTIVO_ORIGEM_NASCIMENTO, nascimento_evento_id: eventoId, excluido_em: null },
    select: { id: true, numero_entrada: true },
  });
  for (const { id, numero_entrada } of origens) {
    const marcada = await marcarLoteExcluido(tx, auth.clienteId, id, auth.usuarioId);
    const comum = { id, empresa_id: empresaId, numero_entrada, tipo: MOTIVO_ORIGEM_NASCIMENTO, nascimento_evento_id: eventoId };
    await registrarEvento(contexto, {
      acao: 'exclusao_logica',
      entidade: 'Lote',
      entidadeId: id,
      dadosAnteriores: { ...comum, excluido_em: null },
      dadosNovos: { ...comum, excluido_em: /** @type {any} */ (marcada).excluido_em, motivo_exclusao: 'nascimento_excluido', movimentacao_id: movimentacaoId, motivo },
    }, tx);
  }
};

/**
 * D-PROD-730 — o nascimento voltou da lixeira: a origem dos filhotes volta ao cadastro, na mesma transação.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresaId: string, eventoId: string, movimentacaoId: string }} p
 */
export const devolverOrigemDoNascimento = async (tx, contexto, { empresaId, eventoId, movimentacaoId }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const origens = await tx.entradaAnimais.findMany({
    where: { cliente_id: auth.clienteId, empresa_id: empresaId, tipo: MOTIVO_ORIGEM_NASCIMENTO, nascimento_evento_id: eventoId, excluido_em: { not: null } },
    select: { id: true, numero_entrada: true, excluido_em: true },
  });
  for (const { id, numero_entrada, excluido_em } of origens) {
    await desmarcarLoteExcluido(tx, auth.clienteId, id);
    const comum = { id, empresa_id: empresaId, numero_entrada, tipo: MOTIVO_ORIGEM_NASCIMENTO, nascimento_evento_id: eventoId };
    await registrarEvento(contexto, {
      acao: 'restaurar', entidade: 'Lote', entidadeId: id, dadosAnteriores: { ...comum, excluido_em }, dadosNovos: { ...comum, excluido_em: null, movimentacao_id: movimentacaoId },
    }, tx);
  }
};
