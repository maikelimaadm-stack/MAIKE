/**
 * D-PROD-760 — corrigir o abastecimento no PRÓPRIO registro (o mesmo id e o mesmo número), sem estorno à vista, como no
 * diário da máquina.
 *
 * - Quando muda o que saiu do estoque (o produto, o depósito, a quantidade, a data ou os lotes), a saída antiga é
 *   devolvida por dentro (`devolverSaida`, com o recálculo do que veio depois) e a nova entra na mesma transação. A
 *   saída antiga, o estorno e as fatias dela ficam numa linha de histórico (`versao_de_id`), sempre CANCELADA e fora de
 *   toda lista e soma: o estoque continua podendo provar cada movimento.
 * - O que não mexe no estoque (a leitura, o responsável, a atividade, o setor, a área, a observação) só atualiza a linha.
 * - As conferências são as do lançamento novo (`planejarAbastecimento` sem `tanque_id`), sem o próprio registro na conta.
 * - Não se corrigem: o cancelado, o de atividade concluída e o de posto externo (cancele e lance de novo).
 * - D-PROD-875: quando só mudam os campos criados no MAK Studio, grava só eles (`corrigirSoExtras`): nada de estoque, medidor,
 *   vínculo ou atividade é lido nem escrito, e por isso valem também no posto externo e na atividade concluída.
 * - Quem alterou e o antes/depois ficam na auditoria.
 * - Travas: MaquinaServico → Empresa → bens (por id) → o registro → LocalEstoque → produtos → lotes → movimentos.
 */

import { randomUUID } from 'node:crypto';

import { extrasCrus, extrasParaGravar, porExtrasCrus } from '../../plataforma/porta/camposExtras.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { TRANSACAO_LONGA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { CASAS_CUSTO, CASAS_QUANTIDADE, dec, paraBanco } from '../financeiro/decimalFinanceiro.js';
import { numerarMovimentos, travarProdutosEstoque } from '../estoqueFisico/estoqueFisicoMotor.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { ehContador } from './abastecimentoMedidor.js';
import { ENTIDADE, ORIGEM_ESTOQUE, STATUS_CANCELADO, STATUS_CONFIRMADO, TIPO_CORRIGIR, erroDoBloqueio, normalizarConfirmacao, paraAuditoria, planejarAbastecimento } from './abastecimentoPlano.js';
import { aceitarNoTanque, carregarDetalhe, carregarEstado, devolverSaida, fatiasDaSaida, naoEncontrado, sairDoEstoque, travarAtividadeDoRegistro } from './abastecimentoService.js';
import { resolverVinculos } from './abastecimentoVinculos.js';
import { atualizarComVersao, comoData, diaDe, versaoConflito } from './patrimonioComum.js';
import { UNIDADE_DO_MEDIDOR } from './patrimonioDominio.js';

const MOTIVO_VERSAO = 'Corrigido no próprio registro';

/** @param {any} v */
const texto = (v) => (v === null || v === undefined ? null : dec(v).toFixed(CASAS_QUANTIDADE));

/** O registro gravado no formato do corpo do lançamento novo (a base que a correção sobrescreve). @param {any} r */
export const corpoDoRegistro = (r) => ({
  empresa_id: r.empresa_id,
  bem_id: r.bem_id,
  produto_id: r.produto_id,
  local_estoque_id: r.local_estoque_id,
  data_operacional: diaDe(r.data_operacional),
  quantidade: texto(r.quantidade),
  medidor_leitura: texto(r.medidor_leitura),
  tanque_cheio: r.tanque_cheio,
  observacao: r.observacao,
  referencia_externa: r.referencia_externa,
  maquina_servico_id: r.maquina_servico_id,
  responsavel_id: r.responsavel_id,
  setor_id: r.setor_id,
  area_id: r.area_id,
});

/** Trocar a máquina ou a atividade solta o que vinha da antiga, a não ser que venha junto. @param {any} base @param {Record<string, any>} mudancas */
const soltarVinculos = (base, mudancas) => {
  const outraMaquina = mudancas.bem_id !== undefined && mudancas.bem_id !== base.bem_id;
  if (outraMaquina && mudancas.maquina_servico_id === undefined) return { maquina_servico_id: null };
  const outraAtividade = mudancas.maquina_servico_id && mudancas.maquina_servico_id !== base.maquina_servico_id;
  if (outraAtividade) return { setor_id: null, area_id: null };
  // Só o setor mudou: a área antiga não vale mais.
  if (mudancas.setor_id !== undefined && mudancas.setor_id !== base.setor_id && mudancas.area_id === undefined) return { area_id: null };
  return {};
};

/** @param {any} antes @param {number|undefined} versao */
const exigirEmVigor = (antes, versao) => {
  if (!antes) throw naoEncontrado();
  if (antes.status !== STATUS_CONFIRMADO) {
    throw new AppError('ABASTECIMENTO_STATUS_INVALIDO', 'o abastecimento já foi cancelado; nada foi alterado', { details: { field: 'status', reason: 'status_invalido', status: antes.status, esperado: STATUS_CONFIRMADO } });
  }
  if (versao !== undefined && antes.versao !== versao) throw versaoConflito(antes.versao, versao);
};

/**
 * D-PROD-875 — só os campos criados no MAK Studio mudaram: grava a coluna deles e a versão, e mais nada. Trava só o registro,
 * que é a última da ordem de sempre.
 * @param {any} tx @param {any} contexto @param {string} id @param {{ cli: string, empresaId: string, mudancas: Record<string, any>, versao?: number }} p
 */
const corrigirSoExtras = async (tx, contexto, id, { cli, empresaId, mudancas, versao }) => {
  await tx.$queryRaw`SELECT id FROM "AbastecimentoBem" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ${id} FOR UPDATE`;
  const antes = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id, versao_de_id: null } });
  exigirEmVigor(antes, versao);
  const extras = await extrasParaGravar(tx, contexto, 'abastecimento', mudancas, { id, empresa_id: empresaId });
  if (Object.keys(extras.dados).length) {
    await atualizarComVersao(tx.abastecimentoBem, { clienteId: cli, id, versao: antes.versao, data: extras.dados });
    const base = { id, empresa_id: empresaId, numero: antes.numero };
    await registrarEvento(
      contexto,
      { acao: 'abastecimento_bem.corrigir', entidade: ENTIDADE, entidadeId: id, dadosAnteriores: { ...base, versao: antes.versao, ...extras.antes }, dadosNovos: { ...base, versao: antes.versao + 1, ...extras.depois } },
      tx
    );
  }
  return carregarDetalhe(tx, cli, empresaId, id);
};
const SO_EXTRAS = Object.freeze(['extras', 'extras_versao']);

/**
 * A correção dentro da transação de quem chama (a rota do abastecimento e a do diário da máquina).
 * @param {any} tx @param {any} contexto @param {string} id
 * @param {{ mudancas: Record<string, any>, versao?: number, operationId: string, empresaId?: string|null }} pedido `mudancas`: só os
 *   campos que mudam, já conferidos pelo schema da rota
 */
export const corrigirNaTransacao = async (tx, contexto, id, { mudancas, versao, operationId, empresaId: pedida = null }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const base = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, id, versao_de_id: null }, select: { empresa_id: true, bem_id: true } });
  if (!base || (pedida && base.empresa_id !== pedida)) throw naoEncontrado();
  if (!Object.keys(mudancas).length) throw new AppError('REQUEST_VALIDATION_FAILED', 'diga o que muda no abastecimento; nada foi alterado', { details: { field: 'corpo', reason: 'nada_a_corrigir' } });
  const empresaId = base.empresa_id;
  if (mudancas.extras !== undefined && Object.keys(mudancas).every((k) => SO_EXTRAS.includes(k))) return corrigirSoExtras(tx, contexto, id, { cli, empresaId, mudancas, versao });
  await travarAtividadeDoRegistro(tx, cli, id, mudancas.maquina_servico_id ?? null);
  const tempo = await hojeDaEmpresa(tx, cli, empresaId);
  const bens = [...new Set([base.bem_id, mudancas.bem_id ?? base.bem_id])].sort();
  await tx.$queryRaw`SELECT id FROM "BemPatrimonial" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ANY(${bens}::text[]) ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "AbastecimentoBem" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ${id} FOR UPDATE`;
  const antes = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id, versao_de_id: null } });
  exigirEmVigor(antes, versao);
  if (antes.origem !== ORIGEM_ESTOQUE) {
    throw new AppError('ABASTECIMENTO_CORRECAO_BLOQUEADA', 'o abastecimento em posto externo não se corrige aqui: cancele e lance de novo; nada foi alterado', { details: { field: 'id', reason: 'posto_externo' } });
  }

  const gravado = corpoDoRegistro(antes);
  const semLeituraAntes = antes.medidor_leitura === null && mudancas.medidor_leitura === undefined ? { sem_leitura: true } : {};
  /** @type {Record<string, any>} */
  const entrada = normalizarConfirmacao({ ...gravado, ...soltarVinculos(gravado, mudancas), ...semLeituraAntes, ...mudancas, operation_id: operationId });
  const mexeEstoque = Boolean(entrada.lotes) || ['produto_id', 'local_estoque_id', 'quantidade', 'data_operacional'].some((k) => entrada[k] !== /** @type {any} */ (gravado)[k]);

  /** @type {{ estornoId: string|null, fatias: any[] }} */
  let devolvida = { estornoId: null, fatias: [] };
  if (mexeEstoque) {
    const locais = [...new Set([antes.local_estoque_id, entrada.local_estoque_id])].sort();
    await tx.$queryRaw`SELECT id FROM "LocalEstoque" WHERE cliente_id = ${cli} AND id = ANY(${locais}::text[]) ORDER BY id FOR KEY SHARE`;
    await travarProdutosEstoque(tx, cli, empresaId, [antes.produto_id, entrada.produto_id]);
    devolvida = await devolverSaida(tx, contexto, { cli, empresaId, antes, hoje: tempo.hoje, motivo: `Correção do abastecimento ${antes.numero}` });
  }
  const estado = { ...(await carregarEstado(tx, cli, empresaId, entrada, tempo, { id, tanque_id: antes.tanque_id })), mexeEstoque };
  // O que já estava gravado não volta para confirmar: a repetição só interessa quando muda o que a define, e a leitura,
  // quando ela, a data ou a máquina mudam.
  const mudou = (/** @type {string[]} */ campos) => campos.some((k) => entrada[k] !== /** @type {any} */ (gravado)[k]);
  if (!mudou(['bem_id', 'produto_id', 'quantidade', 'data_operacional'])) estado.repetido = null;
  if (!mudou(['bem_id', 'medidor_leitura', 'data_operacional'])) entrada.confirmar_salto = true;
  const { plano, bloqueios } = planejarAbastecimento(entrada, estado);
  if (bloqueios.length) throw erroDoBloqueio(bloqueios[0]);
  const vinculos = await resolverVinculos(tx, cli, empresaId, entrada, antes);
  if (estado.aceitar) await aceitarNoTanque(tx, cli, estado.tanque.id, estado.produto.id);

  const extras = await extrasParaGravar(tx, contexto, 'abastecimento', entrada, { id, empresa_id: empresaId });
  const extrasDeAntes = mexeEstoque ? await extrasCrus(tx, 'abastecimento', { clienteId: cli, id }) : null;

  const saida = mexeEstoque ? await sairDoEstoque(tx, contexto, { empresaId, id, entrada, estado, quantidade: dec(plano.quantidade) }) : null;
  const tipoMedidor = estado.bem.medidor_tipo ?? 'SEM_MEDIDOR';
  const contador = ehContador(tipoMedidor);
  await atualizarComVersao(tx.abastecimentoBem, {
    clienteId: cli,
    id,
    versao: antes.versao,
    data: {
      bem_id: estado.bem.id,
      tanque_id: estado.tanque?.id ?? null,
      produto_id: estado.produto.id,
      data_operacional: comoData(entrada.data_operacional),
      quantidade: plano.quantidade,
      unidade: mexeEstoque ? plano.unidade : antes.unidade,
      tanque_cheio: entrada.tanque_cheio,
      medidor_tipo: tipoMedidor,
      medidor_unidade: contador ? UNIDADE_DO_MEDIDOR[/** @type {'HORIMETRO'} */ (tipoMedidor)] : null,
      medidor_leitura: contador ? entrada.medidor_leitura : null,
      medidor_origem: contador && entrada.medidor_leitura !== null ? 'ABASTECIMENTO' : null,
      medidor_leitura_anterior: plano.medidor_leitura_anterior,
      medidor_delta: plano.medidor_delta,
      intervalo_confiavel: plano.intervalo_confiavel,
      centro_custo_id: entrada.bem_id === antes.bem_id ? antes.centro_custo_id : plano.centro_custo?.id ?? null,
      observacao: entrada.observacao,
      referencia_externa: entrada.referencia_externa,
      ...vinculos,
      ...extras.dados,
      ...(saida
        ? { local_estoque_id: estado.local.id, movimentacao_estoque_id: saida.movimento.id, custo_total: paraBanco(saida.valor_total, CASAS_CUSTO), custo_unitario: paraBanco(saida.valor_unitario, CASAS_CUSTO) }
        : {}),
    },
  });
  /** @type {any[]} */
  let fatias = await tx.abastecimentoBemConsumoLote.findMany({ where: { cliente_id: cli, abastecimento_id: id }, orderBy: { ordem: 'asc' } });
  if (saida) {
    const versaoId = randomUUID();
    await tx.abastecimentoBem.create({
      data: {
        ...antes,
        id: versaoId,
        versao_de_id: id,
        numero: `${antes.numero}.${antes.versao}`,
        operation_id: `versao:${id}:${antes.versao}`,
        status: STATUS_CANCELADO,
        movimentacao_estorno_id: devolvida.estornoId,
        cancelado_em: new Date(),
        cancelado_por_usuario_id: auth.usuarioId ?? null,
        motivo_cancelamento: MOTIVO_VERSAO,
      },
      select: { id: true },
    });
    await porExtrasCrus(tx, 'abastecimento', { clienteId: cli, id: versaoId }, extrasDeAntes);
    await tx.abastecimentoBemConsumoLote.updateMany({ where: { cliente_id: cli, abastecimento_id: id }, data: { abastecimento_id: versaoId } });
    fatias = fatiasDaSaida(cli, empresaId, id, saida);
    await tx.abastecimentoBemConsumoLote.createMany({ data: fatias });
    await numerarMovimentos(tx, cli, [/** @type {string} */ (devolvida.estornoId), saida.movimento.id]);
  }
  const depois = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, id } });
  await registrarEvento(
    contexto,
    { acao: 'abastecimento_bem.corrigir', entidade: ENTIDADE, entidadeId: id, dadosAnteriores: { ...paraAuditoria(antes, devolvida.fatias), ...extras.antes }, dadosNovos: { ...paraAuditoria(depois, fatias), ...extras.depois } },
    tx
  );
  return { ...(await carregarDetalhe(tx, cli, empresaId, id)), ...(saida?.avisos?.length ? { avisos: saida.avisos } : {}) };
};

/**
 * `PATCH /patrimonio-abastecimentos/:id` — idempotente por `operation_id`, com a `versao` que a tela leu.
 * @param {any} contexto @param {string} id @param {Record<string, any>} corpo
 */
export const corrigir = async (contexto, id, corpo) => {
  const cli = exigirAuthContext(contexto?.auth).clienteId;
  const { empresa_id, versao, operation_id, ...mudancas } = corpo;
  const r = await emTransacao(
    TRANSACAO_LONGA,
    (tx) =>
      executarComIdempotencia(tx, {
        clienteId: cli,
        operationKey: operation_id,
        tipoOperacao: TIPO_CORRIGIR,
        fingerprint: fingerprintDePayload({ id, empresa_id, versao, ...mudancas }),
        executar: async () => ({
          httpStatus: 200,
          body: await corrigirNaTransacao(tx, contexto, id, { mudancas, versao, operationId: operation_id, empresaId: await exigirEmpresaDoTenant(tx, cli, empresa_id) }),
        }),
      }),
    {}
  );
  return { ...r.body, replay: r.replay };
};
