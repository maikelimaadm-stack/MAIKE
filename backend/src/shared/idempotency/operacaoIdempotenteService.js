/**
 * Idempotência persistida por tenant + operation_key (ESTAB-P0-01).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';

import { AppError } from '../errors/AppError.js';

/** @param {unknown} payload */
/**
 * PR174-R2 (D-PROD-107): reserva cujo EFEITO foi desfeito fora do comando
 * (reset controlado de dados de teste). Nunca mais responde replay: o corpo
 * guardado cita registros que não existem. A chave fica bloqueada (409
 * estável); uma nova operação usa chave nova.
 */
export const STATUS_DESFEITO = 'desfeito';
/**
 * D-PROD-110: o fato desta chave foi EXCLUÍDO definitivamente pelo comando
 * oficial de exclusão. O recibo não é apagado: fica como marcador estável para
 * que replay (fila antiga, timeout, dupla confirmação) nunca recrie o fato nem
 * devolva um corpo que cita registros apagados.
 */
export const STATUS_EXCLUIDO = 'excluido';
const recusarSeDesfeito = (registro, operationKey) => {
  if (registro?.status === STATUS_EXCLUIDO) {
    throw new AppError('IDEMPOTENCY_EFEITO_EXCLUIDO', 'o fato desta operação foi excluído definitivamente; lance a operação correta com uma chave nova', {
      details: { operation_id: operationKey },
    });
  }
  if (registro?.status === STATUS_DESFEITO) {
    throw new AppError('IDEMPOTENCY_EFEITO_DESFEITO', 'o efeito desta operação foi desfeito (reset de dados de teste); envie como operação nova', {
      details: { operation_id: operationKey },
    });
  }
};

export const fingerprintDePayload = (payload) =>
  createHash('sha256').update(JSON.stringify(payload ?? {})).digest('hex');

/** @type {AsyncLocalStorage<{ operationKey: string, gravar: (tx: any, corpo: any) => Promise<void> }>} */
const junto = new AsyncLocalStorage();
/**
 * D-PROD-869: grava mais uma coisa na MESMA transação em que o comando desta chave grava o efeito: ou ficam os dois, ou nenhum.
 * Vale só dentro de `fn`, para a rota real chamada por dentro; repetição (replay) não grava de novo.
 * @template T @param {string} operationKey @param {(tx: any, corpo: any) => Promise<void>} gravar @param {() => PromiseLike<T>} fn @returns {Promise<T>}
 */
export const gravandoJunto = (operationKey, gravar, fn) => junto.run({ operationKey, gravar }, async () => await fn());

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{
 *   clienteId: string;
 *   operationKey: string;
 *   tipoOperacao: string;
 *   fingerprint: string;
 *   executar: () => Promise<{ httpStatus: number; body: Record<string, unknown> }>;
 * }} opcoes
 */
export const executarComIdempotencia = async (tx, opcoes) => {
  const { clienteId, operationKey, tipoOperacao, fingerprint, executar } = opcoes;
  const chave = {
    cliente_id_operation_key_tipo_operacao: {
      cliente_id: clienteId,
      operation_key: operationKey,
      tipo_operacao: tipoOperacao,
    },
  };

  const existente = await tx.operacaoIdempotente.findUnique({ where: chave });
  if (existente) {
    recusarSeDesfeito(existente, operationKey);
    if (existente.fingerprint !== fingerprint) {
      throw new AppError('IDEMPOTENCY_CONFLICT', 'operation_id reutilizado com payload diferente', {
        details: { operation_id: operationKey, tipo_operacao: tipoOperacao },
      });
    }
    if (existente.status === 'committed' && existente.response_json) {
      return {
        replay: true,
        httpStatus: existente.http_status ?? 200,
        body: /** @type {Record<string, unknown>} */ (existente.response_json),
      };
    }
    if (existente.status === 'processing') {
      throw new AppError('IDEMPOTENCY_IN_PROGRESS', 'Operação com a mesma chave ainda em processamento', {
        details: { operation_id: operationKey },
      });
    }
  }

  // Reserva da chave com `INSERT ... ON CONFLICT DO NOTHING` (createMany com
  // skipDuplicates), não `create` + captura de P2002: no PostgreSQL, um erro de
  // unique dentro da transação a deixa abortada, e a releitura no `catch` falhava
  // com 500 quando dois pedidos com a mesma chave chegavam juntos (D-PROD-90 R1).
  // Com ON CONFLICT, o segundo pedido espera o primeiro terminar e, sem erro,
  // relê a linha já confirmada: replay (mesmo conteúdo) ou conflito (outro).
  const { count } = await tx.operacaoIdempotente.createMany({
    data: [
      {
        cliente_id: clienteId,
        operation_key: operationKey,
        tipo_operacao: tipoOperacao,
        fingerprint,
        status: 'processing',
      },
    ],
    skipDuplicates: true,
  });
  if (count === 0) {
    const concorrente = await tx.operacaoIdempotente.findUnique({ where: chave });
    recusarSeDesfeito(concorrente, operationKey);
    if (!concorrente || concorrente.fingerprint !== fingerprint) {
      throw new AppError('IDEMPOTENCY_CONFLICT', 'operation_id reutilizado com payload diferente', {
        details: { operation_id: operationKey },
      });
    }
    if (concorrente.status === 'committed' && concorrente.response_json) {
      return {
        replay: true,
        httpStatus: concorrente.http_status ?? 200,
        body: /** @type {Record<string, unknown>} */ (concorrente.response_json),
      };
    }
    throw new AppError('IDEMPOTENCY_IN_PROGRESS', 'Operação com a mesma chave ainda em processamento', {
      details: { operation_id: operationKey },
    });
  }

  const { httpStatus, body } = await executar();
  const puro = corpoJsonPuro(body);
  await tx.operacaoIdempotente.update({
    where: chave,
    data: {
      status: 'committed',
      http_status: httpStatus,
      response_json: /** @type {import('@prisma/client').Prisma.InputJsonValue} */ (puro),
    },
  });
  const mais = junto.getStore();
  if (mais?.operationKey === operationKey) await mais.gravar(tx, puro);
  return { replay: false, httpStatus, body: puro };
};

/**
 * B-03 (MAIKE-ESTOQUE-P1-02, M6): o corpo vira JSON PURO antes de virar recibo,
 * e o 201 devolve ESSE MESMO objeto. Antes, o 201 levava `Decimal` (que o
 * Fastify serializa como string) e o recibo guardava o objeto cru, que o Prisma
 * gravava como NÚMERO: o replay da mesma `operation_id` devolvia `"12.5"` no
 * primeiro envio e `12.5` no segundo. Agora os dois são idênticos
 * (`deepEqual`), com a mesma serialização que o HTTP já fazia (`toJSON`):
 * Decimal → string, Date → ISO, `undefined` some. O fingerprint não muda, e
 * os recibos ANTIGOS continuam respondendo exatamente o que guardaram.
 * @param {unknown} body
 * @returns {Record<string, unknown>}
 */
export const corpoJsonPuro = (body) => JSON.parse(JSON.stringify(body ?? {}));
