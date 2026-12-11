/**
 * Serviço do ID Global (MAIKE-ID-GLOBAL).
 *
 * Cada lançamento (ver `entidadesLancamento.js`) recebe um número sequencial por
 * organização (Cliente). Regras:
 *
 *   reserva     a sequência atômica da fundação (`entidade = 'IdGlobal'`,
 *               escopo `tenant`), na MESMA transação do INSERT do lançamento:
 *               create desfeito não deixa número gravado
 *   visível     só depois do commit — quem lê pelas rotas vê o que está no banco
 *   repetição   o mesmo lançamento (entidade + id) nunca ganha um segundo número:
 *               já numerado → não reserva; corrida → a unique decide e a
 *               reserva perdida vira buraco (aceito), nunca número duplicado
 *   rastro      usuário (sessão), aparelho (cabeçalho, opcional) e request_id
 *
 * O tenant e o autor vêm de `contexto.auth`; o aparelho, de `contexto.aparelhoId`
 * (já validado como UUID no `requestContext`). Nada disso é parâmetro livre.
 */

import { AppError, sequenceConflict } from '../../shared/errors/AppError.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { reservarNumeros } from '../sequencias/entidadeCodigoService.js';
import { ENTIDADE_DA_SEQUENCIA, ehCriacaoDeLancamento } from './entidadesLancamento.js';
import {
  buscarNumeradosDaEntidade,
  buscarPorNumero,
  buscarPorRegistro,
  inserirSeAusentes,
} from './idGlobalRepository.js';

/** O maior número que a coluna (INTEGER) guarda. */
const MAIOR_NUMERO = 2147483647;

/**
 * @typedef {{ requestId: string, aparelhoId?: string|null,
 *   auth: import('../../shared/auth/authContext.js').AuthContext | null }} ContextoIdGlobal
 * @typedef {{ entidade: string, registroId: string }} Lancamento
 */

const chaveDe = (/** @type {string} */ entidade, /** @type {string} */ registroId) => `${entidade}\u0000${registroId}`;

/**
 * Numera os lançamentos dados, na transação `tx` de quem os criou.
 *
 * Idempotente por lançamento: o já numerado é deixado como está. Os números
 * novos saem consecutivos, na ordem da lista.
 *
 * @param {ContextoIdGlobal} contexto
 * @param {Lancamento[]} lancamentos
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @returns {Promise<number>} quantos números novos foram gravados
 */
export const numerarLancamentosNaTransacao = async (contexto, lancamentos, tx) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;

  /** @type {Map<string, Lancamento>} */
  const unicos = new Map();
  for (const l of lancamentos) {
    const registroId = String(l.registroId ?? '').trim();
    if (!registroId) continue;
    const chave = chaveDe(l.entidade, registroId);
    if (!unicos.has(chave)) unicos.set(chave, { entidade: l.entidade, registroId });
  }
  if (unicos.size === 0) return 0;

  // Já numerados (o reenvio da mesma criação, ou a mesma linha duas vezes no lote).
  /** @type {Map<string, string[]>} */
  const porEntidade = new Map();
  for (const l of unicos.values()) porEntidade.set(l.entidade, [...(porEntidade.get(l.entidade) ?? []), l.registroId]);
  const jaNumerados = new Set();
  for (const [entidade, ids] of porEntidade) {
    for (const r of await buscarNumeradosDaEntidade(tx, clienteId, entidade, ids)) jaNumerados.add(chaveDe(r.entidade, r.registro_id));
  }
  const pendentes = [...unicos.entries()].filter(([chave]) => !jaNumerados.has(chave)).map(([, l]) => l);
  if (pendentes.length === 0) return 0;

  // Reserva só o que vai gravar: um número por lançamento sem número.
  const numeros = await reservarNumeros(tx, { clienteId, entidade: ENTIDADE_DA_SEQUENCIA }, pendentes.length);
  if (numeros[numeros.length - 1] > MAIOR_NUMERO) {
    throw sequenceConflict('a numeração do ID Global passou do limite da coluna');
  }
  const aparelhoId = idDoAparelhoDe(contexto?.aparelhoId);
  const linhas = pendentes.map((l, i) => ({
    cliente_id: clienteId,
    id_global: numeros[i],
    entidade: l.entidade,
    registro_id: l.registroId,
    usuario_id: auth.usuarioId ?? null,
    aparelho_id: aparelhoId,
    request_id: contexto.requestId,
  }));
  const gravadas = await inserirSeAusentes(tx, linhas);
  if (gravadas === linhas.length) return gravadas;

  // Alguma linha não entrou: só pode ser outra transação que numerou o MESMO
  // lançamento e commitou antes (o índice único esperou por ela). Confere que
  // cada pendente tem número agora; se algum não tem, a recusa veio da unique do
  // número — nunca deve acontecer com a sequência atômica, e não é engolida.
  const agora = new Set();
  for (const [entidade, ids] of porEntidade) {
    for (const r of await buscarNumeradosDaEntidade(tx, clienteId, entidade, ids)) agora.add(chaveDe(r.entidade, r.registro_id));
  }
  const semNumero = pendentes.filter((l) => !agora.has(chaveDe(l.entidade, l.registroId)));
  if (semNumero.length) throw sequenceConflict('não foi possível gravar o ID Global do lançamento');
  return gravadas;
};

/**
 * Numera, a partir dos eventos de auditoria, só as criações de lançamento.
 *
 * Com `tx`, na transação de quem criou. Sem `tx` (chamada de auditoria fora de
 * transação), numa transação própria: o número ainda nasce junto do registro
 * gravado, só não volta com ele se a escrita do registro já tiver commitado.
 *
 * @param {ContextoIdGlobal} contexto
 * @param {{acao: string, entidade: string, entidadeId?: string|null}[]} eventos
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const numerarCriacoesAuditadas = async (contexto, eventos, tx) => {
  const lancamentos = eventos
    .filter((e) => e.entidadeId && ehCriacaoDeLancamento(String(e.entidade), String(e.acao)))
    .map((e) => ({ entidade: String(e.entidade), registroId: String(e.entidadeId) }));
  if (lancamentos.length === 0) return 0;
  if (tx) return numerarLancamentosNaTransacao(contexto, lancamentos, tx);
  return getPrismaClient().$transaction((t) => numerarLancamentosNaTransacao(contexto, lancamentos, t));
};

const naoEncontrado = () => new AppError('REGISTRO_GLOBAL_NOT_FOUND', 'lançamento não encontrado');

/**
 * @param {{ id_global: number, entidade: string, registro_id: string, usuario_id: string|null,
 *   aparelho_id: string|null, createdAt: Date }} r
 */
const comoPublico = (r) => ({
  id_global: r.id_global,
  entidade: r.entidade,
  registro_id: r.registro_id,
  usuario_id: r.usuario_id,
  aparelho_id: r.aparelho_id,
  createdAt: r.createdAt.toISOString(),
});

/**
 * O lançamento de um número, neste tenant.
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext | null}} contexto
 * @param {number} idGlobal
 */
export const obterPorNumero = async (contexto, idGlobal) => {
  const auth = exigirAuthContext(contexto?.auth);
  if (!Number.isInteger(idGlobal) || idGlobal < 1 || idGlobal > MAIOR_NUMERO) throw naoEncontrado();
  const r = await buscarPorNumero(auth.clienteId, idGlobal);
  if (!r) throw naoEncontrado();
  return comoPublico(r);
};

/**
 * O número de um lançamento (entidade + id), neste tenant.
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext | null}} contexto
 * @param {string} entidade
 * @param {string} registroId
 */
export const obterPorRegistro = async (contexto, entidade, registroId) => {
  const auth = exigirAuthContext(contexto?.auth);
  const r = await buscarPorRegistro(auth.clienteId, String(entidade), String(registroId));
  if (!r) throw naoEncontrado();
  return comoPublico(r);
};
