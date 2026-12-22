/**
 * Gravar pelo caminho do MAIKE: uma transação só, com a permissão relida dentro dela, o recibo contra repetição, o
 * histórico e a numeração do sistema. Quem grava por aqui não escolhe cliente nem autor: os dois vêm da sessão.
 */
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { TRANSACAO_CURTA, TRANSACAO_LONGA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { registrarEvento } from '../../modules/auditoria/auditService.js';
import { reservarNumero } from '../../modules/sequencias/entidadeCodigoService.js';
import { lerAcesso } from './acesso.js';
import { lerCadastro } from './leituraCadastros.js';

/** Conteúdo igual → texto igual, em qualquer ordem de chave: o mesmo comando montado de novo no aparelho é o mesmo. @param {any} v @returns {any} */
export const emOrdem = (v) => {
  if (Array.isArray(v)) return v.map(emOrdem);
  if (!v || typeof v !== 'object' || typeof v.toJSON === 'function') return v;
  return Object.fromEntries(Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => [k, emOrdem(v[k])]));
};
const invalido = (/** @type {string} */ mensagem, /** @type {string} */ campo) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { field: campo } });

/**
 * @typedef {{
 *   tx: any, acesso: import('./acesso.js').AcessoDaPorta,
 *   umaVezSo: <T>(tipo: string, operationId: string, conteudo: any, fazer: () => Promise<T>) => Promise<{ repetido: boolean, resposta: T }>,
 *   anotar: (evento: { acao: string, entidade: string, id?: string|null, antes?: any, depois?: any }) => Promise<void>,
 *   proximoNumero: (sequencia: string) => Promise<number>,
 *   lerCadastro: (codigo: string, id: string, empresaId: string, o?: { so_nome?: boolean }) => ReturnType<typeof lerCadastro>,
 * }} Gravacao
 */

/**
 * Tudo ou nada. `demorada` só para comando com `operation_id` que o cliente espera 60 s.
 * @template T @param {any} contexto @param {(g: Gravacao) => Promise<T>} fn
 * @param {{ demorada?: boolean, unicos?: Record<string, import('../../shared/prisma/transacaoConcorrente.js').UniqueDeNegocio> }} [o] @returns {Promise<T>}
 */
export const emGravacao = (contexto, fn, { demorada = false, unicos = {} } = {}) => emTransacao(demorada ? TRANSACAO_LONGA : TRANSACAO_CURTA, async (tx) => {
  const acesso = await lerAcesso(contexto, tx);
  const { clienteId } = acesso;
  return fn(Object.freeze({
    tx, acesso,
    /**
     * O mesmo `operationId` com o mesmo conteúdo devolve a mesma resposta, sem fazer de novo; com outro conteúdo, é
     * recusado. A chave vale para o cliente inteiro, dentro do `tipo`. Não ponha na resposta valor que outra pessoa,
     * no mesmo aparelho, não possa ver: quem repete recebe o que foi guardado.
     */
    umaVezSo: async (tipo, operationId, conteudo, fazer) => {
      if (typeof operationId !== 'string' || !operationId.trim() || operationId.length > 128) throw invalido('operation_id é obrigatório (até 128 caracteres)', 'operation_id');
      if (typeof tipo !== 'string' || !/^[a-z][a-z0-9_.]{2,63}$/.test(tipo)) throw new Error(`tipo de operação inválido: ${tipo}`);
      const r = await executarComIdempotencia(tx, {
        clienteId, operationKey: operationId, tipoOperacao: tipo, fingerprint: fingerprintDePayload(emOrdem(conteudo)),
        executar: async () => ({ httpStatus: 200, body: { resposta: await fazer() } }),
      });
      return { repetido: r.replay, resposta: /** @type {any} */ (r.body).resposta };
    },
    anotar: async ({ acao, entidade, id = null, antes, depois }) => {
      await registrarEvento(contexto, { acao, entidade, entidadeId: id, dadosAnteriores: antes, dadosNovos: depois }, tx);
    },
    /** Sequência do cliente; `sequencia` até 128 caracteres (fazenda e módulo entram no nome). Nunca repete. */
    proximoNumero: (sequencia) => reservarNumero(tx, { clienteId, entidade: sequencia }),
    lerCadastro: (codigo, id, empresaId, o) => lerCadastro(tx, acesso, codigo, id, empresaId, o),
  }));
}, unicos);
