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

/**
 * Chaves cujo valor nunca é persistido, em qualquer profundidade.
 * A comparação é sobre o nome normalizado do campo, não sobre o valor: tentar
 * reconhecer "isto parece uma senha" é heurística, e heurística falha calada.
 */
const CHAVES_PROIBIDAS = [
  'senha',
  'password',
  'passwd',
  'senha_hash',
  'hash',
  'credencial',
  'credential',
  'segredo',
  'secret',
  'token',
  'authorization',
  'cookie',
  'api_key',
  'apikey',
];

const MARCADOR = '[removido]';
const PROFUNDIDADE_MAXIMA = 8;

const ehChaveProibida = (chave) => {
  const normalizada = String(chave).toLowerCase().replace(/[\s-]/g, '_');
  return CHAVES_PROIBIDAS.some(
    (proibida) => normalizada === proibida || normalizada.endsWith(`_${proibida}`)
  );
};

/** Binário não entra no PostgreSQL nem no payload de auditoria. */
const ehConteudoBinario = (valor) =>
  valor instanceof Uint8Array ||
  valor instanceof ArrayBuffer ||
  (typeof Buffer !== 'undefined' && Buffer.isBuffer(valor));

/**
 * Remove segredo e binário de um payload, preservando a forma.
 *
 * Exportada porque é regra de contrato e precisa de teste próprio — não é
 * detalhe interno.
 *
 * @param {unknown} valor
 * @param {number} [profundidade]
 * @returns {unknown}
 */
export const sanitizarPayload = (valor, profundidade = 0) => {
  if (valor === null || valor === undefined) return valor ?? null;
  if (profundidade > PROFUNDIDADE_MAXIMA) return MARCADOR;
  if (ehConteudoBinario(valor)) return MARCADOR;

  if (Array.isArray(valor)) {
    return valor.map((item) => sanitizarPayload(item, profundidade + 1));
  }

  if (valor instanceof Date) return valor.toISOString();
  if (
    typeof valor === 'object' &&
    valor !== null &&
    typeof /** @type {{ toFixed?: unknown, toJSON?: () => unknown }} */ (valor).toFixed === 'function' &&
    typeof /** @type {{ toJSON?: () => unknown }} */ (valor).toJSON === 'function'
  ) {
    return /** @type {{ toJSON: () => unknown }} */ (valor).toJSON();
  }
  if (typeof valor === 'object') {
    /** @type {Record<string, unknown>} */
    const saida = {};
    for (const [chave, conteudo] of Object.entries(valor)) {
      saida[chave] = ehChaveProibida(chave)
        ? MARCADOR
        : sanitizarPayload(conteudo, profundidade + 1);
    }
    return saida;
  }

  return valor;
};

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
 * @param {{requestId: string, aparelhoId?: string|null, origem?: string, operacaoId?: string|null, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{acao: string, entidade: string, entidadeId?: string|null,
 *          dadosAnteriores?: unknown, dadosNovos?: unknown}} evento
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const registrarEvento = async (contexto, evento, tx) => {
  const auth = exigirAuthContext(contexto?.auth);

  const registro = {
    cliente_id: auth.clienteId,
    usuario_id: auth.usuarioId,
    acao: String(evento.acao),
    entidade: String(evento.entidade),
    entidade_id: evento.entidadeId ? String(evento.entidadeId) : null,
    dados_anteriores:
      evento.dadosAnteriores === undefined ? null : sanitizarPayload(evento.dadosAnteriores),
    dados_novos: evento.dadosNovos === undefined ? null : sanitizarPayload(evento.dadosNovos),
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
 * @param {{acao: string, entidade: string, entidadeId?: string|null, dadosAnteriores?: unknown, dadosNovos?: unknown}[]} eventos
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 */
export const registrarEventosEmLote = async (contexto, eventos, tx) => {
  const auth = exigirAuthContext(contexto?.auth);
  if (eventos.length === 0) return { count: 0 };
  const registros = eventos.map((evento) => ({
    cliente_id: auth.clienteId,
    usuario_id: auth.usuarioId,
    acao: String(evento.acao),
    entidade: String(evento.entidade),
    entidade_id: evento.entidadeId ? String(evento.entidadeId) : null,
    dados_anteriores: evento.dadosAnteriores === undefined ? null : sanitizarPayload(evento.dadosAnteriores),
    dados_novos: evento.dadosNovos === undefined ? null : sanitizarPayload(evento.dadosNovos),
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
 * @param {{acao: string, entidade: string, entidadeId?: string|null, dadosNovos?: unknown}} evento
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
    dados_anteriores: null,
    dados_novos: evento.dadosNovos === undefined ? null : sanitizarPayload(evento.dadosNovos),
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
