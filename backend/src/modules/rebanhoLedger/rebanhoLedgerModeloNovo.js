/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — SIMULAÇÃO, ATIVAÇÃO e SITUAÇÃO do modelo novo por fazenda.
 *
 * Desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seções 3 e 4. Rotas em `rebanhoLedgerRoutes.js`.
 *
 *  - `simularModeloNovo`  POST /rebanho/modelo-novo/simulacao — admin do tenant (relido na transação). Roda a MESMA
 *                         rotina da ativação (`migrarNaTransacao`, gravando tudo) e termina numa exceção que força o
 *                         ROLLBACK: nada fica. Sempre liberada (não passa pela trava).
 *  - `ativarModeloNovo`   POST /rebanho/modelo-novo/ativacao — admin; idempotente por `operation_id`; só com a trava
 *                         REBANHO_MODELO_NOVO_ATIVACAO=on (senão 409 REBANHO_MODELO_NOVO_DESLIGADO); grava só com a
 *                         assinatura da simulação conferida e zero diferenças.
 *  - `situacaoModeloNovo` GET /rebanho/modelo-novo/situacao — admin; o modelo da fazenda e as migrações.
 *
 * O núcleo `migrarNaTransacao` é do pacote WP-C (com `rebanhoLedgerMigracaoCalculo.reconstruir` e
 * `rebanhoLedgerConferencia.conferir`); as cascas (transação, tempo, admin, trava, idempotência) já ficam aqui.
 */

import { ativacaoModeloNovoLigada } from '../../config/env.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { exigirAdminTenant } from '../../shared/auth/exigirAdminTenant.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { ativacaoDaEmpresa, invalido, recusa, texto } from './rebanhoLedgerNucleo.js';
import { MODELO_PASTO_CATEGORIA, modeloDaAtivacao } from './rebanhoLedgerGrupo.js';

export const TIPO_OPERACAO_ATIVACAO_MODELO_NOVO = 'rebanho_modelo_novo_ativacao';

/**
 * Transação interativa da migração (Vercel `maxDuration` 60 s): leitura em poucas consultas, conta em memória,
 * escrita em massa.
 */
export const OPCOES_TRANSACAO_MODELO_NOVO = Object.freeze({ timeout: 50_000, maxWait: 5_000 });

/**
 * @typedef {{
 *   pode_ativar: boolean,
 *   assinatura: string,
 *   totais: Record<string, unknown>,
 *   resumo: Record<string, unknown>,
 *   diferencas: Array<Record<string, unknown>>,
 *   avisos: Array<Record<string, unknown>>,
 *   migracao_id?: string|null,
 *   conferencia?: Record<string, unknown>
 * }} RelatorioDaMigracao
 */

/**
 * NÚCLEO da migração de UMA fazenda, na transação do chamador (pacote WP-C):
 *  1. trava `Empresa FOR UPDATE` → áreas → posições (ordem de id); exige o ledger ativo (409 REBANHO_LEDGER_INATIVO)
 *     e o modelo NULL/`por_origem` (409 REBANHO_MODELO_NOVO_JA_ATIVO);
 *  2. lê o instantâneo e chama `reconstruir` (puro);
 *  3. grava (origens NASCIMENTO, `RebanhoMigracaoModelo`, grupos, `RebanhoPosicaoMigrada`, partidas reapontadas ou
 *     divididas, pesos, tarefas, com os `RebanhoMigracaoItem`), `reprojetar`, `modelo = 'pasto_categoria'`;
 *  4. `conferir` na mesma transação; relatório e assinatura.
 * `modo: 'simulacao'` devolve o relatório (quem chama desfaz a transação). `modo: 'ativacao'` exige
 * `assinaturaSimulacao` igual à recalculada (409 REBANHO_MODELO_NOVO_SIMULACAO_DESATUALIZADA) e zero diferenças
 * (409 REBANHO_MIGRACAO_DIVERGENTE, com o relatório em details), grava `modelo_ativado_em/_por_usuario_id` e devolve
 * `migracao_id` e `conferencia`.
 * @param {import('@prisma/client').Prisma.TransactionClient | any} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresaId: string, modo: 'simulacao'|'ativacao', operationKey: string|null, assinaturaSimulacao: string|null }} p
 * @returns {Promise<RelatorioDaMigracao>}
 */
export const migrarNaTransacao = async (tx, contexto, p) => {
  throw new AppError('INTERNAL_ERROR', 'modelo pasto × categoria: migrarNaTransacao ainda não implementado (etapa 3A)', {
    details: { caminho: 'migrarNaTransacao', argumentos: [tx, contexto, p].length },
  });
};

/** Exceção interna que leva o relatório para fora da transação da simulação e força o ROLLBACK. */
class FimDaSimulacao extends Error {
  /** @param {RelatorioDaMigracao} relatorio */
  constructor(relatorio) {
    super('simulação concluída (rollback)');
    this.relatorio = relatorio;
  }
}

/**
 * POST /rebanho/modelo-novo/simulacao — `{empresa_id}` → 200 `{empresa_id, pode_ativar, assinatura, totais, resumo,
 * diferencas[], avisos[]}`. Nada é gravado.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id?: string}} entrada
 */
export const simularModeloNovo = async (contexto, entrada) => {
  exigirAuthContext(contexto?.auth);
  const empresaId = texto(entrada?.empresa_id);
  if (!empresaId) throw invalido('empresa_id é obrigatório', { field: 'empresa_id' });
  const prisma = getPrismaClient();
  try {
    await prisma.$transaction(async (tx) => {
      await exigirAdminTenant(contexto, tx);
      const relatorio = await migrarNaTransacao(tx, contexto, { empresaId, modo: 'simulacao', operationKey: null, assinaturaSimulacao: null });
      throw new FimDaSimulacao(relatorio);
    }, OPCOES_TRANSACAO_MODELO_NOVO);
  } catch (e) {
    if (e instanceof FimDaSimulacao) {
      const r = e.relatorio;
      return {
        status: 200,
        body: { empresa_id: empresaId, pode_ativar: r.pode_ativar, assinatura: r.assinatura, totais: r.totais, resumo: r.resumo, diferencas: r.diferencas, avisos: r.avisos },
      };
    }
    throw e;
  }
  throw new AppError('INTERNAL_ERROR', 'a simulação terminou sem relatório');
};

/**
 * POST /rebanho/modelo-novo/ativacao — `{operation_id, empresa_id, assinatura_simulacao}` → 201 `{empresa_id, modelo,
 * migracao_id, resumo, conferencia, replay}`.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{operation_id?: string, empresa_id?: string, assinatura_simulacao?: string}} entrada
 */
export const ativarModeloNovo = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const operationKey = texto(entrada?.operation_id);
  const empresaId = texto(entrada?.empresa_id);
  const assinaturaSimulacao = texto(entrada?.assinatura_simulacao);
  if (!operationKey || !empresaId || !assinaturaSimulacao) throw invalido('operation_id, empresa_id e assinatura_simulacao são obrigatórios');
  const fingerprint = fingerprintDePayload({ empresaId, assinaturaSimulacao });
  const prisma = getPrismaClient();
  const r = await prisma.$transaction(async (tx) => {
    await exigirAdminTenant(contexto, tx);
    return executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey,
      tipoOperacao: TIPO_OPERACAO_ATIVACAO_MODELO_NOVO,
      fingerprint,
      executar: async () => {
        if (!ativacaoModeloNovoLigada()) {
          throw recusa('REBANHO_MODELO_NOVO_DESLIGADO', 'a ativação do modelo pasto × categoria está desligada neste ambiente; nada foi gravado', { empresa_id: empresaId });
        }
        const rel = await migrarNaTransacao(tx, contexto, { empresaId, modo: 'ativacao', operationKey, assinaturaSimulacao });
        return {
          httpStatus: 201,
          body: { empresa_id: empresaId, modelo: MODELO_PASTO_CATEGORIA, migracao_id: rel.migracao_id ?? null, resumo: rel.resumo, conferencia: rel.conferencia ?? null },
        };
      },
    });
  }, OPCOES_TRANSACAO_MODELO_NOVO);
  return { status: r.httpStatus, body: { ...r.body, replay: r.replay === true } };
};

/**
 * GET /rebanho/modelo-novo/situacao?empresa_id — `{empresa_id, ledger_ativo, modelo, ativado_em, ativado_por_usuario_id,
 * ativacao_ligada, migracoes[]}` (as migrações da fazenda, a mais recente primeiro, sem o relatório inteiro).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id: string}} query
 */
export const situacaoModeloNovo = async (contexto, { empresa_id: empresaId }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await exigirAdminTenant(contexto, prisma);
  const empresa = await prisma.empresa.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: empresaId } }, select: { id: true } });
  if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada');
  const ativacao = await ativacaoDaEmpresa(prisma, auth.clienteId, empresaId);
  const migracoes = await prisma.rebanhoMigracaoModelo.findMany({
    where: { cliente_id: auth.clienteId, empresa_id: empresaId },
    orderBy: [{ ativada_em: 'desc' }, { id: 'desc' }],
    select: { id: true, operation_id: true, assinatura: true, ativada_em: true, ativada_por_usuario_id: true, desfeita_em: true, desfeita_por_usuario_id: true, volta_operation_id: true },
  });
  return {
    empresa_id: empresaId,
    ledger_ativo: !!ativacao,
    modelo: ativacao ? modeloDaAtivacao(ativacao) : null,
    ativado_em: ativacao?.modelo_ativado_em ? ativacao.modelo_ativado_em.toISOString() : null,
    ativado_por_usuario_id: ativacao?.modelo_ativado_por_usuario_id ?? null,
    ativacao_ligada: ativacaoModeloNovoLigada(),
    migracoes: migracoes.map((m) => ({
      id: m.id,
      operation_id: m.operation_id,
      assinatura: m.assinatura,
      ativada_em: m.ativada_em.toISOString(),
      ativada_por_usuario_id: m.ativada_por_usuario_id ?? null,
      desfeita_em: m.desfeita_em ? m.desfeita_em.toISOString() : null,
      desfeita_por_usuario_id: m.desfeita_por_usuario_id ?? null,
      volta_operation_id: m.volta_operation_id ?? null,
    })),
  };
};
