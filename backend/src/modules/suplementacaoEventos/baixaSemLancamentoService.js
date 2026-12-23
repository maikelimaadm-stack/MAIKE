/**
 * A baixa do cocho que ficou SEM lançamento volta ao depósito.
 *
 * O formato antigo manda dois pedidos: a baixa do depósito e, depois, o lançamento. Se o servidor recusa o segundo (o
 * cocho mudou, a data é anterior ao último abastecimento), a baixa já está gravada; quando a pessoa descarta o registro
 * no aparelho, os kg sumiam do depósito e nenhum comando os devolvia. O formato novo grava as duas coisas juntas e não
 * deixa baixa solta (`lancamento-com-lotes` com `saida`); isto é para as que já ficaram e para o app antigo.
 *
 * POST /suplementacao-eventos/comandos/devolver-baixa { empresa_id, operation_id }  (o código do lançamento recusado)
 *
 * Só com as provas do servidor, sob a trava do cocho (a MESMA do lançamento e do cancelamento): a baixa é a do recibo
 * `saida_suplementacao` daquele código; não há lançamento gravado com o código nem lançamento ativo que cite a baixa. O
 * estorno é o do cancelamento do lançamento (`estornarSaidaSuplementacao`), com o recálculo do custo do que veio depois.
 * O recibo da baixa fica: o reenvio do código é recusado (`saida_estornada`), nunca baixa de novo nem grava o lançamento.
 * Nada a devolver → 409 `SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO` com `details.reason`: `sem_baixa`, `lancamento_gravado`
 * ou `movimento_estornado`. Idempotente pelo mesmo código. Tenant e ator vêm só do `auth_context` (R11).
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { TRANSACAO_LONGA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { registrarEventosEmLote } from '../auditoria/auditService.js';
import { aplicarExclusaoComRecalculo, planejarExclusaoComRecalculo } from '../estoqueRecalculo/estoqueExclusaoRecalculo.js';
import {
  ORIGEM_SUPLEMENTACAO,
  estornarSaidaSuplementacao,
  exigirLocaisEstoque,
  numerarMovimentos,
  numeroMovimentoProvisorio,
  travarProdutosEstoque,
} from '../estoqueFisico/estoqueFisicoMotor.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { comoPublico as movimentoPublico } from '../movimentacoesEstoque/movimentacaoEstoqueService.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { SITUACAO_CANCELADO, textoOuNulo, travarCocho } from './suplementacaoCocho.js';

const TIPO_OPERACAO = 'devolucao_baixa_cocho';
const TIPO_SAIDA = 'saida_suplementacao';
const TIPO_LANCAMENTO = 'lancamento_suplementacao';
const ENTIDADE = 'MovimentacaoEstoque';
const MOTIVO = 'Baixa do cocho devolvida: o lançamento não foi gravado';

/** @param {string} reason @param {Record<string, unknown>} [extra] */
const nadaADevolver = (reason, extra = {}) =>
  new AppError('SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO', `a baixa não pode ser devolvida ao depósito (${reason}); nada foi alterado`, {
    details: { field: 'operation_id', reason, ...extra },
  });

/** @param {any} tx @param {string} cli @param {string} operationKey @param {string} tipo */
const recibo = (tx, cli, operationKey, tipo) =>
  tx.operacaoIdempotente.findUnique({
    where: { cliente_id_operation_key_tipo_operacao: { cliente_id: cli, operation_key: operationKey, tipo_operacao: tipo } },
    select: { status: true, response_json: true },
  });

/**
 * @param {any} tx @param {any} contexto
 * @param {{ cli: string, empresaId: string, operationKey: string }} a
 */
const devolver = async (tx, contexto, { cli, empresaId, operationKey }) => {
  const movimentoId = textoOuNulo(/** @type {any} */ ((await recibo(tx, cli, operationKey, TIPO_SAIDA))?.response_json)?.movimentacao?.id);
  const previa = movimentoId ? await tx.movimentacaoEstoque.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: movimentoId } } }) : null;
  if (!previa || previa.empresa_id !== empresaId) throw nadaADevolver('sem_baixa');
  const ponto = textoOuNulo(previa.ponto_suplementacao_id);
  if (ponto) await travarCocho(tx, cli, empresaId, ponto);
  // Sob a trava do cocho: o lançamento deste código entrou (outra tentativa) ou alguém cita esta baixa → ela é legítima.
  const [citada] = /** @type {any[]} */ (await tx.$queryRaw`SELECT id FROM "SuplementacaoEvento"
    WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND dados->>'movimentacao_estoque_id' = ${previa.id}
      AND COALESCE(dados->>'situacao', '') <> ${SITUACAO_CANCELADO} LIMIT 1`);
  if (citada || (await recibo(tx, cli, operationKey, TIPO_LANCAMENTO))) throw nadaADevolver('lancamento_gravado', { movimentacao_id: previa.id });

  const locais = await exigirLocaisEstoque(tx, cli, [{ id: previa.local_estoque_origem, field: 'local_origem_id', exigirAtivo: false }]);
  await travarProdutosEstoque(tx, cli, empresaId, [previa.produto_id]);
  const produto = await tx.produto.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: previa.produto_id } });
  const local = locais.get(previa.local_estoque_origem);
  const { hoje } = await hojeDaEmpresa(tx, cli, empresaId);
  if (previa.status !== 'Ativa' || previa.movimento_filho_id) throw nadaADevolver('movimento_estornado', { movimentacao_id: previa.id });
  const planos = await planejarExclusaoComRecalculo(tx, cli, {
    empresaId, movimentos: [{ id: previa.id, produtoId: previa.produto_id, localId: previa.local_estoque_origem }], ignorarParesNeutros: true,
  });
  const estorno = await estornarSaidaSuplementacao(tx, contexto, {
    empresaId,
    movimentoId: previa.id,
    produto,
    local: { id: local.id, nome: local.nome },
    dia: hoje,
    origem: { operacaoId: previa.id, motivoEstorno: MOTIVO },
    numeroMovimento: numeroMovimentoProvisorio(),
    vinculo: { pontoSuplementacaoId: ponto },
    exigirUltimo: planos.length === 0,
  });
  const recalculo = planos.length
    ? await aplicarExclusaoComRecalculo(tx, contexto, planos, {
      empresaId, estornos: new Map([[previa.id, estorno.movimento.id]]), origem: ORIGEM_SUPLEMENTACAO, motivo: MOTIVO,
    })
    : null;
  await numerarMovimentos(tx, cli, [estorno.movimento.id]);
  const entrada = await tx.movimentacaoEstoque.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: estorno.movimento.id } } });
  await registrarEventosEmLote(contexto, [
    { acao: 'create', entidade: ENTIDADE, entidadeId: entrada.id, dadosNovos: movimentoPublico(entrada) },
    { acao: 'estorno', entidade: ENTIDADE, entidadeId: previa.id, dadosAnteriores: { status: 'Ativa', movimento_filho_id: null }, dadosNovos: { status: 'Estornada', movimento_filho_id: entrada.id } },
  ], tx);
  return {
    movimentacao_original_id: previa.id,
    movimentacao_estorno_id: entrada.id,
    numero_movimentacao: entrada.numero_movimentacao,
    quantidade: Number(entrada.quantidade),
    local_estoque_id: local.id,
    produto_id: previa.produto_id,
    recalculo,
  };
};

/**
 * @param {{ requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext }} contexto
 * @param {{ empresa_id: string, operation_id: string }} entrada
 */
export const devolverBaixaSemLancamento = async (contexto, entrada) => {
  const cli = exigirAuthContext(contexto?.auth).clienteId;
  const operationKey = String(entrada.operation_id).trim();
  const empresaInformada = String(entrada.empresa_id).trim();
  const r = await emTransacao(TRANSACAO_LONGA, (tx) => executarComIdempotencia(tx, {
    clienteId: cli,
    operationKey,
    tipoOperacao: TIPO_OPERACAO,
    fingerprint: fingerprintDePayload({ empresa_id: empresaInformada }),
    executar: async () => {
      const empresaId = await exigirEmpresaDoTenant(tx, cli, empresaInformada);
      const estorno = await devolver(tx, contexto, { cli, empresaId, operationKey });
      return { httpStatus: 200, body: { committed: true, operation_id: operationKey, replay: false, estorno } };
    },
  }));
  return { ...r.body, replay: r.replay };
};
