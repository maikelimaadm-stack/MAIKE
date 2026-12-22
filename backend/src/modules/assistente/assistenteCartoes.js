/**
 * MAK IA — o estado de cada cartão de lançamento no servidor (D-PROD-628, P5 do pacote MAK IA).
 *
 * O vale assinado (D-PROD-596) prova o que a pessoa viu, mas uma assinatura antiga continua matematicamente
 * válida por 15 minutos. Este módulo guarda, por operação lógica (o `operation_id` do vale), o que aconteceu com
 * o cartão, num livro só de acréscimos no "AuditLog" (entidade `AssistenteCartao`, sem tabela nova):
 *
 *   - `assistente.cartao.revogar`  o cartão foi substituído por uma correção, cancelado pela pessoa ou a conversa
 *                                  recomeçou: o Confirmar desse vale é recusado para sempre;
 *   - `assistente.cartao.confirmar` a pessoa tocou em Confirmar e a gravação começou (reserva com prazo);
 *   - `assistente.cartao.resultado` como terminou: lançado (com o registro), recusado pela rota ou incerto
 *                                  (a rota não respondeu; repetir usa o MESMO operation_id, então a rota não
 *                                  grava duas vezes).
 *
 * Cada decisão roda numa transação com trava por operação (`pg_advisory_xact_lock`), então dois toques, duas abas
 * ou dois aparelhos ao mesmo tempo dão UMA gravação: o segundo vê a reserva (em andamento) ou o resultado (já
 * lançado, sem chamar a rota de novo). A trava vale entre instâncias da Vercel (é do banco, não da memória).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { travarEscopo } from '../gestao/gestaoComum.js';
import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';

export const ENTIDADE_CARTAO = 'AssistenteCartao';
export const ACOES_CARTAO = Object.freeze({
  revogar: 'assistente.cartao.revogar',
  confirmar: 'assistente.cartao.confirmar',
  resultado: 'assistente.cartao.resultado',
});
/** Quanto tempo uma confirmação em andamento segura o cartão (a função da Vercel tem até 60 s). */
export const RESERVA_MS = 90_000;
/** Por que um cartão deixou de valer. */
export const MOTIVOS_REVOGACAO = Object.freeze(['substituido', 'cancelado', 'conversa_nova']);

const MENSAGEM_REVOGADO = {
  substituido: 'este cartão foi trocado por um mais novo; confirme o cartão novo',
  cancelado: 'este cartão foi cancelado; peça de novo ao assistente se ainda quiser lançar',
  conversa_nova: 'a conversa recomeçou e este cartão não vale mais; peça de novo ao assistente',
};

/**
 * O estado do cartão a partir do livro (linhas de uma operação, em qualquer ordem). Pura.
 * Revogado vence tudo que não foi lançado; lançado é final.
 * @param {Array<{ acao: string, dados_novos: any, createdAt: Date | string }>} linhas
 * @param {number} [agora]
 * @returns {{ estado: 'livre' } | { estado: 'revogado', motivo: string } | { estado: 'executando' } | { estado: 'lancado', registro: any } | { estado: 'incerto' } | { estado: 'recusado' }}
 */
export const estadoDoCartao = (linhas, agora = Date.now()) => {
  const ordem = [...linhas].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const lancado = ordem.find((l) => l.acao === ACOES_CARTAO.resultado && l.dados_novos?.estado === 'lancado');
  if (lancado) return { estado: 'lancado', registro: lancado.dados_novos?.registro ?? null };
  const revogado = ordem.find((l) => l.acao === ACOES_CARTAO.revogar);
  if (revogado) return { estado: 'revogado', motivo: String(revogado.dados_novos?.motivo ?? 'cancelado') };
  const ultima = ordem.filter((l) => l.acao === ACOES_CARTAO.confirmar || l.acao === ACOES_CARTAO.resultado).at(-1);
  if (!ultima) return { estado: 'livre' };
  if (ultima.acao === ACOES_CARTAO.confirmar) {
    return agora - new Date(ultima.createdAt).getTime() < RESERVA_MS ? { estado: 'executando' } : { estado: 'incerto' };
  }
  return ultima.dados_novos?.estado === 'incerto' ? { estado: 'incerto' } : { estado: 'recusado' };
};

/** @param {string} motivo */
export const mensagemDeRevogado = (motivo) => MENSAGEM_REVOGADO[/** @type {keyof typeof MENSAGEM_REVOGADO} */ (motivo)] ?? MENSAGEM_REVOGADO.cancelado;

const chaveDaTrava = (/** @type {string} */ clienteId, /** @type {string} */ opId) => `assistente-cartao|${clienteId}|${opId}`;

/** @param {any} tx @param {string} clienteId @param {string} opId */
const linhasDa = (tx, clienteId, opId) =>
  tx.auditLog.findMany({
    where: { cliente_id: clienteId, entidade: ENTIDADE_CARTAO, entidade_id: opId },
    select: { acao: true, dados_novos: true, createdAt: true },
  });

/**
 * @typedef {{ clienteId: string, usuarioId: string, requestId?: string }} QuemFaz
 */

/** @param {QuemFaz} quem @param {string} opId @param {string} acao @param {any} dados */
const registro = (quem, opId, acao, dados) => ({
  cliente_id: quem.clienteId,
  usuario_id: quem.usuarioId,
  acao,
  entidade: ENTIDADE_CARTAO,
  entidade_id: opId,
  dados_anteriores: null,
  dados_novos: dados,
  request_id: String(quem.requestId ?? 'assistente').slice(0, 64),
  origem: ORIGENS.IA,
  operacao_id: opId, // o mesmo operation_id do lançamento: a trilha liga o cartão ao que ele gravou
});

/**
 * A pessoa tocou em Confirmar: reserva o cartão para esta gravação, ou diz por que não.
 * `livre`, `incerto` e `recusado` reservam (repetir é seguro: o operation_id é o mesmo); os outros não.
 * @param {QuemFaz} quem
 * @param {string} opId
 * @param {{ empresaId: string, operacao: string }} sobre
 * @returns {Promise<ReturnType<typeof estadoDoCartao> & { reservado: boolean }>}
 */
export const reservarConfirmacao = async (quem, opId, sobre) => {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    await travarEscopo(tx, chaveDaTrava(quem.clienteId, opId));
    const atual = estadoDoCartao(await linhasDa(tx, quem.clienteId, opId));
    if (atual.estado === 'revogado' || atual.estado === 'executando' || atual.estado === 'lancado') return { ...atual, reservado: false };
    await tx.auditLog.create({ data: registro(quem, opId, ACOES_CARTAO.confirmar, { empresa_id: sobre.empresaId, operacao: sobre.operacao, antes: atual.estado }) });
    return { ...atual, reservado: true };
  });
};

/**
 * Como terminou a gravação reservada. `incerto` = a rota não respondeu (prazo, queda): o próximo Confirmar repete
 * com o mesmo operation_id.
 * @param {QuemFaz} quem
 * @param {string} opId
 * @param {{ estado: 'lancado' | 'recusado' | 'incerto', status?: number, registro?: any }} fim
 */
export const registrarResultado = async (quem, opId, fim) => {
  const prisma = getPrismaClient();
  await prisma.auditLog.create({
    data: registro(quem, opId, ACOES_CARTAO.resultado, {
      estado: fim.estado,
      ...(fim.status ? { status: fim.status } : {}),
      ...(fim.registro ? { registro: { id: fim.registro.id ?? null, numero: fim.registro.numero ?? null } } : {}),
    }),
  });
};

/**
 * Revoga cartões (correção, cancelamento, conversa nova). Cartão já lançado, com gravação em andamento ou com
 * resultado incerto não é revogado (a gravação pode ter acontecido: repetir com o mesmo operation_id é o que
 * descobre). Devolve as operações revogadas.
 * @param {QuemFaz} quem
 * @param {Array<{ opId: string, motivo: string, operacao?: string }>} itens
 * @returns {Promise<string[]>}
 */
export const revogarCartoes = async (quem, itens) => {
  const validos = itens.filter((i) => typeof i?.opId === 'string' && i.opId && i.opId.length <= 128 && MOTIVOS_REVOGACAO.includes(i.motivo));
  if (!validos.length) return [];
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    /** @type {string[]} */
    const feitos = [];
    for (const item of [...new Map(validos.map((v) => [v.opId, v])).values()].sort((a, b) => a.opId.localeCompare(b.opId))) {
      await travarEscopo(tx, chaveDaTrava(quem.clienteId, item.opId));
      const atual = estadoDoCartao(await linhasDa(tx, quem.clienteId, item.opId));
      if (atual.estado !== 'livre' && atual.estado !== 'recusado') continue;
      await tx.auditLog.create({ data: registro(quem, item.opId, ACOES_CARTAO.revogar, { motivo: item.motivo, ...(item.operacao ? { operacao: item.operacao } : {}) }) });
      feitos.push(item.opId);
    }
    return feitos;
  });
};
