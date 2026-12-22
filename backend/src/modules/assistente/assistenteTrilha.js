/**
 * D-PROD-703 — a única porta do MAK IA para a trilha (cartões, cotações, conversa ao vivo e extrato).
 *
 * Os quatro usam a AuditLog como livro de acréscimos: gravam uma linha por fato e leem de volta. Passam pelo mesmo
 * serviço das telas (filtro de segredo, documento e binário; falha de trilha derruba a operação) e levam o `request_id`
 * da chamada que os causou e a origem `ia`. `usuarioId` nulo é o servidor agindo sozinho (o agendador entregando uma cotação).
 */

import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';
import { registrarEvento, registrarEventoDeSistema, registrarEventosEmLote } from '../auditoria/auditService.js';

/**
 * @typedef {{ clienteId: string, usuarioId: string|null, requestId: string, operacaoId?: string }} QuemGrava
 * @typedef {{ entidade: string, id: string, acao: string, dados: any }} Fato
 */

/** @param {QuemGrava} quem */
const rotulosDe = (quem) => ({ requestId: quem.requestId, origem: ORIGENS.IA, operacaoId: quem.operacaoId ?? null });
/** @param {QuemGrava} quem */
const contextoDe = (quem) => ({ ...rotulosDe(quem), auth: { clienteId: quem.clienteId, usuarioId: String(quem.usuarioId), login: '' } });
/** @param {Fato} f */
const eventoDe = (f) => ({ acao: f.acao, entidade: f.entidade, entidadeId: f.id, dadosNovos: f.dados });

/** @param {QuemGrava} quem @param {Fato} fato @param {any} [tx] */
export const gravarNaTrilha = (quem, fato, tx) =>
  quem.usuarioId
    ? registrarEvento(contextoDe(quem), eventoDe(fato), tx)
    : registrarEventoDeSistema(rotulosDe(quem), quem.clienteId, eventoDe(fato), tx);

/** Vários fatos da mesma pessoa, numa ida só. @param {QuemGrava} quem @param {Fato[]} fatos @param {any} tx */
export const gravarVariosNaTrilha = (quem, fatos, tx) => registrarEventosEmLote(contextoDe(quem), fatos.map(eventoDe), tx);
