/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — a VOLTA do modelo novo para o modelo por origem.
 *
 * Desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seção 3 (item 7). Rota `POST /rebanho/modelo-novo/volta`
 * (`{operation_id, empresa_id, motivo}` → 200 `{…, replay}`). A volta NUNCA passa pela trava
 * REBANHO_MODELO_NOVO_ATIVACAO. Admin do tenant (relido na transação), idempotente por `operation_id`.
 *
 * O núcleo `voltarNaTransacao` é do pacote WP-E; a casca (transação, tempo, admin, idempotência) já fica aqui.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { exigirAdminTenant } from '../../shared/auth/exigirAdminTenant.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { invalido, texto } from './rebanhoLedgerNucleo.js';
import { OPCOES_TRANSACAO_MODELO_NOVO } from './rebanhoLedgerModeloNovo.js';

export const TIPO_OPERACAO_VOLTA_MODELO_NOVO = 'rebanho_modelo_novo_volta';
/** Limite do motivo (o mesmo do cancelamento: `EventoRebanho.motivo_cancelamento` VarChar(500)). */
export const MOTIVO_VOLTA_MAX = 500;

/**
 * NÚCLEO da volta de UMA fazenda, na transação do chamador (pacote WP-E):
 *  - trava `Empresa FOR UPDATE` → áreas → posições; exige `modelo = 'pasto_categoria'` (409 REBANHO_MODELO_NOVO_INATIVO)
 *    e a migração não desfeita mais recente;
 *  - partidas originais voltam (`posicao_antiga_id`, `delta_original`, `origem_id = NULL`), partes divididas apagadas;
 *    partidas posteriores à ativação vão para a posição antiga por `RebanhoPosicaoMigrada(posicao_nova, marcador)` ou
 *    para uma posição antiga nova (limite: identificador posto no modelo novo vira o da entrada);
 *  - pesos criados apagados, desativados reativados se o evento ainda está ativo, pesos do período novo movidos;
 *    tarefas de volta; `reprojetar`; `modelo = 'por_origem'`; `desfeita_em/_por_usuario_id`, `volta_operation_id`;
 *  - conferência por dia → 409 REBANHO_VOLTA_DIVERGENTE.
 * @param {import('@prisma/client').Prisma.TransactionClient | any} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresaId: string, operationKey: string, motivo: string }} p
 * @returns {Promise<{ empresa_id: string, modelo: 'por_origem', migracao_id: string, resumo: Record<string, unknown>, conferencia: Record<string, unknown> }>}
 */
export const voltarNaTransacao = async (tx, contexto, p) => {
  throw new AppError('INTERNAL_ERROR', 'modelo pasto × categoria: voltarNaTransacao ainda não implementado (etapa 3A)', {
    details: { caminho: 'voltarNaTransacao', argumentos: [tx, contexto, p].length },
  });
};

/**
 * POST /rebanho/modelo-novo/volta.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{operation_id?: string, empresa_id?: string, motivo?: string}} entrada
 */
export const voltarModeloNovo = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const operationKey = texto(entrada?.operation_id);
  const empresaId = texto(entrada?.empresa_id);
  const motivo = texto(entrada?.motivo);
  if (!operationKey || !empresaId || !motivo) throw invalido('operation_id, empresa_id e motivo são obrigatórios');
  if (motivo.length > MOTIVO_VOLTA_MAX) throw invalido(`motivo com no máximo ${MOTIVO_VOLTA_MAX} caracteres`, { field: 'motivo' });
  const fingerprint = fingerprintDePayload({ empresaId, motivo });
  const prisma = getPrismaClient();
  const r = await prisma.$transaction(async (tx) => {
    await exigirAdminTenant(contexto, tx);
    return executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey,
      tipoOperacao: TIPO_OPERACAO_VOLTA_MODELO_NOVO,
      fingerprint,
      executar: async () => ({ httpStatus: 200, body: await voltarNaTransacao(tx, contexto, { empresaId, operationKey, motivo }) }),
    });
  }, OPCOES_TRANSACAO_MODELO_NOVO);
  return { status: r.httpStatus, body: { ...r.body, replay: r.replay === true } };
};
