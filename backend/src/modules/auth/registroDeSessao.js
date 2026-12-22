/**
 * D-PROD-703 — quem entrou, quando, e as tentativas recusadas em conta que existe.
 *
 * Linhas da AuditLog na entidade `SessaoUsuario` (`entidade_id` = a conta), separadas do cadastro (`Usuario`): são de
 * outra natureza e podem ter outro prazo de guarda.
 *
 *   sessao.entrada            a senha conferiu; o ator é a própria conta
 *   sessao.entrada_recusada   senha errada em conta ativa; SEM ator (não está provado quem tentou), como evento de sistema
 *
 * Nunca entram: a senha, o token, o texto digitado no login e o IP. Login que não existe não gera linha (não há cliente a
 * quem ela pertença). A renovação da sessão também não: o app renova sozinho, e a entrada já diz se a pessoa pediu para
 * continuar conectada.
 *
 * Limite: no máximo `LIMITE_POR_HORA` linhas por conta e ação em uma hora; a última que cabe leva `limite_da_hora: true`,
 * para quem lê saber que pode ter havido mais. Sem ele, quem insiste numa conta encheria a tabela do cliente.
 *
 * Tempo de resposta: a recusa espera sempre `ESPERA_DA_RECUSA_MS` depois de conferir a senha, exista a conta ou não, e a
 * gravação corre dentro dessa espera sem que a resposta dependa dela. Assim nem o relógio diz se o login existe.
 *
 * Falha ao gravar não impede ninguém de entrar nem muda a recusa, mas nunca é silenciosa: vai para o log do servidor.
 */

import { setTimeout as dormir } from 'node:timers/promises';

import { getPrismaClient } from '../../database/prismaClient.js';
import { registrarEvento, registrarEventoDeSistema } from '../auditoria/auditService.js';

export const ENTIDADE_SESSAO = 'SessaoUsuario';
export const ACOES_SESSAO = Object.freeze({ entrada: 'sessao.entrada', recusada: 'sessao.entrada_recusada' });
export const LIMITE_POR_HORA = Object.freeze({ [ACOES_SESSAO.entrada]: 30, [ACOES_SESSAO.recusada]: 10 });
export const ESPERA_DA_RECUSA_MS = 250;
const JANELA_MS = 60 * 60 * 1000;

/** @typedef {{ clienteId: string, usuarioId: string }} Conta */
/** @typedef {{ requestId: string, aparelhoId?: string|null }} Chamada */

/** Quantas linhas ainda cabem nesta hora. @param {any} db @param {Conta} conta @param {string} acao */
const vagas = async (db, { clienteId, usuarioId }, acao) =>
  LIMITE_POR_HORA[acao] -
  (await db.auditLog.count({
    where: { cliente_id: clienteId, entidade: ENTIDADE_SESSAO, entidade_id: usuarioId, acao, createdAt: { gte: new Date(Date.now() - JANELA_MS) } },
  }));

/** @param {Chamada} chamada @param {string} acao @param {Conta} conta @param {number} sobram @param {Record<string, unknown>} dados */
const eventoDe = (chamada, acao, conta, sobram, dados) => ({
  acao,
  entidade: ENTIDADE_SESSAO,
  entidadeId: conta.usuarioId,
  dadosNovos: { ...dados, ...(chamada.aparelhoId ? { aparelho_id: chamada.aparelhoId } : {}), ...(sobram === 1 ? { limite_da_hora: true } : {}) },
});

/**
 * A pessoa entrou. Quem chama espera: a linha existe quando a sessão nasce.
 * @param {Chamada} chamada @param {Conta & { login: string, trocaSenhaPendente: boolean }} identidade
 * @param {{ manterConectado: boolean, log: { error: Function } }} opcoes
 */
export const registrarEntrada = async (chamada, identidade, { manterConectado, log }) => {
  try {
    const prisma = getPrismaClient();
    const sobram = await vagas(prisma, identidade, ACOES_SESSAO.entrada);
    if (sobram <= 0) return;
    await registrarEvento(
      { ...chamada, auth: { clienteId: identidade.clienteId, usuarioId: identidade.usuarioId, login: identidade.login } },
      eventoDe(chamada, ACOES_SESSAO.entrada, identidade, sobram, identidade.trocaSenhaPendente ? { so_troca_de_senha: true } : { manter_conectado: manterConectado })
    );
  } catch (erro) {
    log.error({ err: erro }, 'a entrada não foi registrada na trilha');
  }
};

/** @param {Chamada} chamada @param {Conta} conta @param {{ error: Function }} log */
const gravarRecusa = async (chamada, conta, log) => {
  try {
    await getPrismaClient().$transaction(async (tx) => {
      // Uma gravação por conta de cada vez, sem fila: as tentativas simultâneas não passam do limite nem seguram conexões.
      const [trava] = /** @type {Array<{ livre: boolean }>} */ (
        await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtextextended(${`sessao-recusada|${conta.clienteId}|${conta.usuarioId}`}, 0)) AS livre`
      );
      if (!trava?.livre) return;
      const sobram = await vagas(tx, conta, ACOES_SESSAO.recusada);
      if (sobram <= 0) return;
      await registrarEventoDeSistema(chamada, conta.clienteId, eventoDe(chamada, ACOES_SESSAO.recusada, conta, sobram, { motivo: 'senha_incorreta' }), tx);
    });
  } catch (erro) {
    log.error({ err: erro }, 'a tentativa recusada não foi registrada na trilha');
  }
};

/**
 * A senha não conferiu (ou o login não existe: `conta` nula). Volta depois da mesma espera nos dois casos.
 * @param {Chamada} chamada @param {Conta|null} conta @param {{ error: Function }} log
 */
export const esperarERegistrarRecusa = async (chamada, conta, log) => {
  const espera = dormir(ESPERA_DA_RECUSA_MS); // começa antes da gravação
  if (conta) void gravarRecusa(chamada, conta, log);
  await espera;
};
