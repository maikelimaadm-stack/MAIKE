/**
 * Serviço de auditoria.
 *
 * O contrato é curto e cada linha dele tem consequência aqui:
 *
 *   ator vem da sessão, nunca do body/query/params/headers
 *   sem senha, credencial, segredo ou conteúdo binário no payload
 *   auditoria não altera o resultado funcional silenciosamente
 *   falha crítica de auditoria é observável
 *
 * A última é a mais fácil de errar. Um `catch {}` em volta da escrita de
 * auditoria transforma perda de rastro em silêncio — o pior dos dois mundos,
 * porque nem o log existe nem alguém sabe que ele não existe. Aqui a falha
 * vira `AUDIT_WRITE_FAILED` e sobe.
 */

import { auditWriteFailed } from '../../shared/errors/AppError.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { inserirAuditLog, inserirAuditLogsEmLote, listarAuditLogs } from './auditRepository.js';
import { metadadosDaTrilha } from './metadadosDaTrilha.js';
import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';
import { numerarCriacoesAuditadas } from '../idGlobal/idGlobalService.js';
import { sanitizarPayload } from './filtroDaTrilha.js';
import { soOQueMudou } from './soOQueMudou.js';

// O filtro (segredo, documento, binário) mora em `filtroDaTrilha.js`; reexportado porque é regra de contrato com teste próprio.
export { sanitizarPayload };

/**
 * Registra um evento de auditoria.
 *
 * O ator NÃO é parâmetro livre: ele vem de `contexto.auth`. Não existe forma de
 * passar `usuario_id` por fora — é por isso que a assinatura não aceita.
 *
 * MAIKE-ID-GLOBAL: a criação de um lançamento (`entidadesLancamento.js`) também
 * reserva o ID Global e grava o `RegistroGlobal`, no MESMO `tx`. Sem `tx`, numa
 * transação própria. Qualquer outro evento segue exatamente como antes.
 *
 * D-PROD-703: a edição das entidades de `soOQueMudou.js` guarda só o que mudou; se nada mudou, não há linha (volta `null`).
 *
 * @param {{requestId: string, aparelhoId?: string|null, origem?: string, operacaoId?: string|null, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{acao: string, entidade: string, entidadeId?: string|null,
 *          dadosAnteriores?: unknown, dadosNovos?: unknown}} eventoPedido
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const registrarEvento = async (contexto, eventoPedido, tx) => {
  const auth = exigirAuthContext(contexto?.auth);
  const [evento] = await soOQueMudou(auth.clienteId, [eventoPedido], tx);
  if (!evento) return null;

  const registro = {
    cliente_id: auth.clienteId,
    usuario_id: auth.usuarioId,
    acao: String(evento.acao),
    entidade: String(evento.entidade),
    entidade_id: evento.entidadeId ? String(evento.entidadeId) : null,
    dados_anteriores:
      evento.dadosAnteriores === undefined ? null : sanitizarPayload(evento.dadosAnteriores, evento.entidade),
    dados_novos: evento.dadosNovos === undefined ? null : sanitizarPayload(evento.dadosNovos, evento.entidade),
    request_id: contexto.requestId,
    ...metadadosDaTrilha(contexto, evento),
  };

  let gravado;
  try {
    gravado = await inserirAuditLog(registro, tx);
  } catch (erro) {
    // Observável, nunca silenciosa.
    throw auditWriteFailed('falha ao registrar auditoria', { cause: erro });
  }
  // Falha da numeração sobe como é (SEQUENCE_CONFLICT, conflito transitório): derruba a transação do lançamento.
  await numerarCriacoesAuditadas(contexto, [evento], tx);
  return gravado;
};

/**
 * Mesmo contrato de `registrarEvento`, para N eventos do mesmo ator numa única
 * ida ao banco (D-PROD-90 R2). Falha de qualquer um derruba a transação.
 * As criações de lançamento do lote ganham o ID Global no mesmo `tx` (números
 * consecutivos, na ordem do lote).
 *
 * @param {{requestId: string, aparelhoId?: string|null, origem?: string, operacaoId?: string|null, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{acao: string, entidade: string, entidadeId?: string|null, dadosAnteriores?: unknown, dadosNovos?: unknown}[]} eventosPedidos
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 */
export const registrarEventosEmLote = async (contexto, eventosPedidos, tx) => {
  const auth = exigirAuthContext(contexto?.auth);
  const eventos = await soOQueMudou(auth.clienteId, eventosPedidos, tx);
  if (eventos.length === 0) return { count: 0 };
  const registros = eventos.map((evento) => ({
    cliente_id: auth.clienteId,
    usuario_id: auth.usuarioId,
    acao: String(evento.acao),
    entidade: String(evento.entidade),
    entidade_id: evento.entidadeId ? String(evento.entidadeId) : null,
    dados_anteriores: evento.dadosAnteriores === undefined ? null : sanitizarPayload(evento.dadosAnteriores, evento.entidade),
    dados_novos: evento.dadosNovos === undefined ? null : sanitizarPayload(evento.dadosNovos, evento.entidade),
    request_id: contexto.requestId,
    ...metadadosDaTrilha(contexto, evento),
  }));
  let gravados;
  try {
    gravados = await inserirAuditLogsEmLote(registros, tx);
  } catch (erro) {
    throw auditWriteFailed('falha ao registrar auditoria', { cause: erro });
  }
  await numerarCriacoesAuditadas(contexto, eventos, tx);
  return gravados;
};

/**
 * Evento de sistema — sem ator humano.
 *
 * `usuario_id` fica nulo, e o contrato admite isso **somente** aqui. O
 * `cliente_id` continua obrigatório: log sem tenant não é auditável.
 *
 * D-PROD-703: a origem é a do contexto (automação, administração…) ou, sem ela, `sistema`.
 *
 * @param {{requestId: string, aparelhoId?: string|null, origem?: string, operacaoId?: string|null}} contexto
 * @param {string} clienteId
 * @param {{acao: string, entidade: string, entidadeId?: string|null, dadosAnteriores?: unknown, dadosNovos?: unknown}} evento
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const registrarEventoDeSistema = async (contexto, clienteId, evento, tx) => {
  if (!clienteId) {
    throw auditWriteFailed('evento de sistema exige cliente_id');
  }

  const registro = {
    cliente_id: clienteId,
    usuario_id: null,
    acao: String(evento.acao),
    entidade: String(evento.entidade),
    entidade_id: evento.entidadeId ? String(evento.entidadeId) : null,
    dados_anteriores: evento.dadosAnteriores === undefined ? null : sanitizarPayload(evento.dadosAnteriores, evento.entidade),
    dados_novos: evento.dadosNovos === undefined ? null : sanitizarPayload(evento.dadosNovos, evento.entidade),
    request_id: contexto.requestId,
    ...metadadosDaTrilha({ ...contexto, origem: contexto.origem ?? ORIGENS.SISTEMA }, evento),
  };

  try {
    return await inserirAuditLog(registro, tx);
  } catch (erro) {
    throw auditWriteFailed('falha ao registrar auditoria de sistema', { cause: erro });
  }
};

/**
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{entidade?: string, entidadeId?: string, limite?: number}} [filtro]
 */
export const listarEventos = async (contexto, filtro) => {
  const auth = exigirAuthContext(contexto?.auth);
  return listarAuditLogs(auth.clienteId, filtro);
};
