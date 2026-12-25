/**
 * D-PROD-159 (Patrimônio P1-02), revisto pela D-PROD-162 (SIMPLIFICA-01) —
 * abastecimento de bem patrimonial com baixa FÍSICA real pelo motor de
 * estoque (FIFO), sem lançamento financeiro.
 *
 *  - D-PROD-162: a baixa é EXATAMENTE a quantidade digitada, na unidade de
 *    estoque do Produto (`L` ou `KG`), sem nenhuma conversão; o Produto tem de
 *    estar nos "Produtos aceitos" (ativos) do tanque (`TanqueBemProduto`);
 *  - D-PROD-169: Produto em qualquer unidade (L, KG ou SACO); a unidade do
 *    abastecimento é a EFETIVA do estoque (SACO guarda kg → `KG`);
 *  - prévia: mesma função de plano da confirmação, sem trava, sem escrita e
 *    sem recibo (RepeatableRead só de leitura);
 *  - confirmação: idempotente por `operation_id` (recibo v2 + pré-conferência
 *    da chave + unique, D-PROD-253), travas
 *    na ordem empresa → bem → local → produto → lotes → movimento → sequências,
 *    estado RELIDO sob as travas (TOCTOU) e o MESMO plano. O único escritor de
 *    `TanqueBemProduto` é o PATCH do bem, que também trava o Bem `FOR UPDATE`;
 *    a troca de unidade/fazenda do Produto trava o Produto, que a trava de
 *    estoque também toma: nenhum aceite ou unidade muda entre a leitura e o
 *    commit;
 *  - cancelamento: estorno exato fatia a fatia (`estornarSaida`), CAS por
 *    `versao`, dia do estorno = hoje da fazenda; recusa se a unidade efetiva
 *    do Produto mudou (`unidade_mudou`); nunca toca `BemPatrimonial`. D-PROD-273 (fatia 4): com outro movimento
 *    do produto no depósito depois, recalcula o custo médio do que veio depois (`estoqueExclusaoRecalculo`);
 *
 * A leitura do medidor vive no próprio abastecimento (`medidor_origem =
 * 'ABASTECIMENTO'`): o bem nunca é gravado (nem a `versao`).
 *
 * D-PROD-211 (Fatia 5 do Lançamento de Atividades, contrato
 * `MAIKE-ATIVIDADE-ABASTECIMENTO-CONTRATO.md` §2):
 *  - `origem` EXTERNO (posto de estrada): nenhum movimento de estoque, nenhum
 *    lote, sem trava de estoque nem de local; o custo é o da nota
 *    (`custo_total`), `custo_unitario = total ÷ quantidade`. Cancelar o
 *    EXTERNO só muda o status (não há o que estornar);
 *  - snapshot do medidor (`medidor_leitura_anterior`, `medidor_delta`, `intervalo_confiavel`) e centro de custo
 *    (o do bem) gravados na confirmação. D-PROD-383: o vínculo com a atividade (`apontamento_id`/`atividade_id`) e a
 *    cascata do cancelamento da atividade saíram com as atividades.
 *
 * D-PROD-760 (abastecimento único): o mesmo registro serve ao menu Abastecimentos e ao mapa. O corpo sem `tanque_id` é o
 *   lançamento novo (`abastecimentoVinculos.js`: tanque achado pelo servidor ou nenhum, atividade, responsável, setor e
 *   área opcionais); o diário da máquina grava aqui pelo MESMO comando (`confirmarNaTransacao`); a correção no próprio
 *   registro está em `abastecimentoCorrecao.js`. A versão anterior de um registro corrigido (`versao_de_id`) nunca sai
 *   em lista, detalhe ou soma.
 *
 * ORDEM DAS TRAVAS:
 *   recibo → (com atividade) MaquinaServico → Empresa FOR SHARE (o "hoje") → Bem FOR UPDATE → (ESTOQUE) LocalEstoque FOR KEY SHARE → Produto
 *   (`travarProdutosEstoque`; no EXTERNO só `FOR SHARE` da linha, sem a trava de estoque) → lotes → movimento →
 *   sequências → auditoria.
 * O cancelamento direto: Empresa FOR SHARE → Bem FOR UPDATE → AbastecimentoBem FOR UPDATE → Produto → lotes →
 *   movimentos.
 */

import { randomUUID } from 'node:crypto';

import { getPrismaClient } from '../../database/prismaClient.js';
import { extrasParaGravar } from '../../plataforma/porta/camposExtras.js';
import { aplicarExclusaoComRecalculo, planejarExclusaoComRecalculo } from '../estoqueRecalculo/estoqueExclusaoRecalculo.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { TRANSACAO_CURTA, TRANSACAO_LONGA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { CASAS_CUSTO, CASAS_QUANTIDADE, arredondar, dec, paraBanco, somar } from '../financeiro/decimalFinanceiro.js';
import {
  ORIGEM_ABASTECIMENTO, aplicarSaida, estornarSaida, lotesFifo, numerarMovimentos, numeroMovimentoProvisorio, travarProdutosEstoque,
} from '../estoqueFisico/estoqueFisicoMotor.js';
import { exigirEmpresaDoTenant, invalido, iso } from '../gestao/gestaoComum.js';
import { agoraDoServidor, diaNoFuso, hojeDaEmpresa, normalizarFusoIana } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { ESCOPO_TENANT, reservarNumero } from '../sequencias/entidadeCodigoService.js';
import { consumoDoAbastecimento } from './abastecimentoConsumo.js';
import { ehContador, leituraVigente, pisoOperacional, pontoDoCadastro, pontosIguais, pontosVizinhos } from './abastecimentoMedidor.js';
import {
  ENTIDADE, ORIGEM_ESTOQUE, ORIGEM_EXTERNO, STATUS_CANCELADO, STATUS_CONFIRMADO, TIPO_CANCELAR, TIPO_CONFIRMAR, erroDoBloqueio, fingerprintDaConfirmacao,
  fingerprintDoCancelamento, normalizarCancelamento, normalizarConfirmacao, normalizarPrevia, paraAuditoria, planejarAbastecimento,
} from './abastecimentoPlano.js';
import { abastecimentoParecido, acharTanque, resolverVinculos, tanqueEscolhido, travarMaquinasServico } from './abastecimentoVinculos.js';
import { servicoConcluidoEm, servicoEmVigor } from '../processosArea/servicoComum.js';
import { atualizarComVersao, comoData, diaDe, diaDoCorpo, listarKeyset, termoDeBusca, versaoConflito } from './patrimonioComum.js';
import { UNIDADES_ABASTECIMENTO, UNIDADE_DO_MEDIDOR, unidadeEfetivaDoEstoque } from './patrimonioDominio.js';

/** Leitura consistente sem trava (prévia, detalhe). */
const LEITURA = Object.freeze({ maxWait: 2000, timeout: 9000, isolationLevel: /** @type {const} */ ('RepeatableRead') });

const TIPO_DETALHADO_SAIDA = 'abastecimento_patrimonio';
const MOTIVO_SAIDA = 'Saída por abastecimento de bem patrimonial';
const TIPO_DETALHADO_ESTORNO = 'estorno_abastecimento';
const MOTIVO_ESTORNO = 'Estorno de abastecimento cancelado';

// ─── erros ──────────────────────────────────────────────────────────────────

export const naoEncontrado = () => new AppError('ABASTECIMENTO_NAO_ENCONTRADO', 'abastecimento não encontrado nesta fazenda');
const bemNaoEncontrado = () =>
  new AppError('BEM_PATRIMONIAL_NAO_ENCONTRADO', 'bem patrimonial não encontrado nesta fazenda', { details: { field: 'bem_id', reason: 'bem_inexistente' } });

const MENSAGENS_BLOQUEIO_CANCELAMENTO = Object.freeze({
  produto_mudou_de_fazenda: 'o produto deste abastecimento mudou de fazenda: o estorno exato não é seguro; nada foi alterado',
  movimento_inexistente: 'o movimento de saída deste abastecimento não existe mais: o estorno exato não é seguro; nada foi alterado',
  movimento_estornado: 'o movimento de saída deste abastecimento já foi estornado; nada foi alterado',
  fatias_inconsistentes: 'as fatias FIFO gravadas não somam a quantidade do abastecimento: o estorno exato não é seguro; nada foi alterado',
  lote_indisponivel_para_devolucao: 'um lote consumido por este abastecimento não pode receber a devolução (lote estornado ou removido); nada foi alterado',
  devolucao_excede_entrada: 'a devolução ultrapassaria a entrada de um lote consumido; nada foi alterado',
  estoque_excede_limite: 'a devolução passaria do limite das colunas de estoque; nada foi alterado',
  unidade_mudou: 'a unidade de estoque do Produto mudou desde o abastecimento: o estorno exato não é seguro; nada foi alterado',
  // P1-02 R1 (M5): dado incoerente no banco; nunca é corrigido nem ignorado pelo cancelamento.
  vinculo_divergente: 'o movimento de saída deste abastecimento é de outro produto ou outra fazenda: o estorno exato não é seguro; nada foi alterado',
  camada_divergente: 'um lote consumido por este abastecimento é de outro produto, outra fazenda ou outro local: o estorno exato não é seguro; nada foi alterado',
});
/** @param {keyof typeof MENSAGENS_BLOQUEIO_CANCELAMENTO} reason @param {Record<string, unknown>} [extra] */
export const cancelamentoBloqueado = (reason, extra = {}) =>
  new AppError('ABASTECIMENTO_CANCELAMENTO_BLOQUEADO', MENSAGENS_BLOQUEIO_CANCELAMENTO[reason], { details: { field: 'abastecimento', reason, ...extra } });


/**
 * `create` do abastecimento. A FK `(cliente_id, tanque_id, produto_id)` →
 * `TanqueBemProduto` é a rede do banco: se mesmo assim falhar (23503/P2003),
 * responde 422 `ABASTECIMENTO_PRODUTO_NAO_ACEITO`, nunca 500 (§4.5).
 * @param {any} tx @param {Record<string, any>} data
 */
const criarAbastecimento = async (tx, data) => {
  try {
    return await tx.abastecimentoBem.create({ data });
  } catch (erro) {
    const e = /** @type {any} */ (erro);
    // Por campo, nunca o `meta` inteiro (D-PROD-253): o P2003 diz a FK em `constraint` mesmo sob RLS.
    const alvo = `${String(e?.meta?.constraint ?? '')} ${String(e?.meta?.field_name ?? '')} ${String(e?.message ?? '')}`;
    if (e?.code === 'P2003' && /tanque_id_produto_id_fkey/.test(alvo)) {
      throw new AppError('ABASTECIMENTO_PRODUTO_NAO_ACEITO', 'o tanque escolhido não aceita este produto: marque-o nos Produtos aceitos do tanque em Bens Patrimoniais; nada foi gravado', {
        details: { field: 'produto_id', reason: 'nao_aceito_pelo_tanque' },
      });
    }
    throw erro;
  }
};

const semFuso = (empresaId) =>
  new AppError('EMPRESA_FUSO_NAO_CONFIGURADO', 'o fuso horário da fazenda não está configurado: o administrador precisa configurá-lo em Empresa → "Fuso horário da fazenda" antes de registrar manejos e lotes. Nada foi gravado.', {
    details: { empresa_id: empresaId },
  });

// ─── formas públicas ────────────────────────────────────────────────────────

const t4 = (v) => (v === null || v === undefined ? null : dec(v).toFixed(CASAS_QUANTIDADE));
const usuarioPublico = (u) => (u ? { id: u.id, login: u.excluido_em ? 'Usuário removido' : u.login } : null);
const MOVIMENTO = Object.freeze({
  select: {
    id: true, numero_movimentacao: true, status: true, tipo_movimentacao: true, tipo_detalhado: true, data_movimentacao: true, quantidade: true, unidade_medida: true,
    valor_unitario: true, valor_total: true,
  },
});
const movimentoPublico = (m) =>
  m
    ? {
        id: m.id,
        numero: m.numero_movimentacao,
        status: m.status,
        tipo_movimentacao: m.tipo_movimentacao,
        tipo_detalhado: m.tipo_detalhado,
        data_movimentacao: iso(m.data_movimentacao),
        quantidade: t4(m.quantidade),
        unidade: m.unidade_medida ?? null,
        valor_unitario: t4(m.valor_unitario),
        valor_total: t4(m.valor_total),
      }
    : null;

/** D-PROD-211 — o centro de custo snapshot (lista e detalhe). D-PROD-383: o vínculo com a atividade saiu. */
const INCLUIR_VINCULO = Object.freeze({
  centroCusto: { select: { id: true, nome: true } },
  // D-PROD-760: o nome da atividade e se ela ainda está em vigor (a excluída não aparece no abastecimento).
  maquinaServico: { select: { tipo_atividade_nome: true, servico: { select: { excluido_em: true } } } },
});

/** D-PROD-760: a máquina sem tanque cadastrado (os apps de antes leem `tanque.identificador` sem conferir). */
const SEM_TANQUE = Object.freeze({ id: null, identificador: '—' });

/** D-PROD-760 — a atividade, quem abasteceu, o setor e a área. @param {any} r */
const vinculosPublicos = (r) => ({
  atividade: r.servico_id && r.maquinaServico && !r.maquinaServico.servico?.excluido_em
    ? { maquina_servico_id: r.maquina_servico_id, servico_id: r.servico_id, nome: r.maquinaServico.tipo_atividade_nome }
    : null,
  responsavel: r.responsavel_id ? { id: r.responsavel_id, nome: r.responsavel_nome } : null,
  setor: r.setor_id ? { id: r.setor_id, nome: r.setor_nome } : null,
  area: r.area_id ? { id: r.area_id, nome: r.area_nome } : null,
});

const INCLUIR_RESUMO = Object.freeze({
  bem: { select: { id: true, numero: true, codigo_frota: true, nome: true } },
  tanque: { select: { id: true, identificador: true } },
  localEstoque: { select: { id: true, nome: true } },
  produto: { select: { id: true, nome_produto: true, unidade_principal_estoque: true } },
  ...INCLUIR_VINCULO,
});

/** @param {any} l */
const localPublico = (l) => (l ? { id: l.id, nome: l.nome } : null);

/**
 * D-PROD-211 — campos novos da lista e do detalhe: a origem, o `centro_custo` `{id, nome}` e o snapshot do medidor.
 * D-PROD-383: `atividade` e `apontamento` saíram com as atividades.
 * @param {any} r
 */
const camposDaFatia5 = (r) => ({
  origem: r.origem,
  centro_custo: r.centroCusto ? { id: r.centroCusto.id, nome: r.centroCusto.nome } : null,
  medidor_leitura_anterior: t4(r.medidor_leitura_anterior),
  medidor_delta: t4(r.medidor_delta),
  intervalo_confiavel: r.intervalo_confiavel === true,
});

/** Item da lista (A1). @param {any} r */
const comoAbastecimentoResumo = (r) => ({
  id: r.id,
  numero: r.numero,
  status: r.status,
  versao: r.versao,
  data_operacional: diaDe(r.data_operacional),
  bem: { id: r.bem.id, numero: r.bem.numero, codigo_frota: r.bem.codigo_frota ?? null, nome: r.bem.nome },
  tanque: r.tanque ? { id: r.tanque.id, identificador: r.tanque.identificador } : SEM_TANQUE,
  produto: { id: r.produto.id, nome: r.produto.nome_produto },
  local_estoque: localPublico(r.localEstoque),
  quantidade: t4(r.quantidade),
  unidade: r.unidade,
  custo_total: t4(r.custo_total),
  tanque_cheio: r.tanque_cheio,
  medidor: { tipo: r.medidor_tipo, unidade: r.medidor_unidade ?? null, leitura: t4(r.medidor_leitura) },
  referencia_externa: r.referencia_externa ?? null,
  ...camposDaFatia5(r),
  ...vinculosPublicos(r),
  created_date: iso(r.createdAt),
  updated_date: iso(r.updatedAt),
});

const INCLUIR_DETALHE = Object.freeze({
  bem: { select: { id: true, numero: true, codigo_frota: true, nome: true, medidor_tipo: true, medidor_unidade: true, medidor_leitura_atual: true, medidor_data_leitura: true } },
  tanque: { select: { id: true, identificador: true, capacidade_litros: true } },
  localEstoque: { select: { id: true, nome: true } },
  produto: { select: { id: true, nome_produto: true, unidade_principal_estoque: true } },
  movimentacao: MOVIMENTO,
  movimentacaoEstorno: MOVIMENTO,
  consumos: { orderBy: { ordem: /** @type {const} */ ('asc') }, select: { ordem: true, estoque_lote_nota_id: true, quantidade: true, custo_unitario: true, lote: { select: { data_documento: true } } } },
  criadoPor: { select: { id: true, login: true, excluido_em: true } },
  canceladoPor: { select: { id: true, login: true, excluido_em: true } },
  ...INCLUIR_VINCULO,
});

/**
 * Detalhe (A2) — também o corpo das respostas de confirmar/cancelar.
 * @param {any} db @param {string} cli @param {string} empresaId @param {string} id
 */
export const carregarDetalhe = async (db, cli, empresaId, id) => {
  const r = await db.abastecimentoBem.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id, versao_de_id: null }, include: INCLUIR_DETALHE });
  if (!r) throw naoEncontrado();
  const consumo = await consumoDoAbastecimento(db, cli, r);
  let efeito = null;
  if (r.status === STATUS_CONFIRMADO && ehContador(r.medidor_tipo) && r.medidor_leitura !== null) {
    const cadastro = r.bem.medidor_tipo === r.medidor_tipo ? pontoDoCadastro(r.bem) : null;
    const antes = leituraVigente(cadastro, await pisoOperacional(db, cli, r.bem_id, r.medidor_tipo));
    const depois = leituraVigente(cadastro, await pisoOperacional(db, cli, r.bem_id, r.medidor_tipo, { excetoId: r.id }));
    efeito = { muda: !pontosIguais(antes, depois), leitura_operacional_antes: antes, leitura_operacional_depois: depois };
  }
  const contador = ehContador(r.medidor_tipo);
  return {
    id: r.id,
    empresa_id: r.empresa_id,
    numero: r.numero,
    status: r.status,
    versao: r.versao,
    data_operacional: diaDe(r.data_operacional),
    bem: { id: r.bem.id, numero: r.bem.numero, codigo_frota: r.bem.codigo_frota ?? null, nome: r.bem.nome },
    tanque: r.tanque ? { id: r.tanque.id, identificador: r.tanque.identificador, capacidade_litros: t4(r.tanque.capacidade_litros) } : { ...SEM_TANQUE, capacidade_litros: null },
    produto: { id: r.produto.id, nome: r.produto.nome_produto, unidade_principal_estoque: r.produto.unidade_principal_estoque },
    local_estoque: localPublico(r.localEstoque),
    quantidade: t4(r.quantidade),
    unidade: r.unidade,
    custo_total: t4(r.custo_total),
    custo_unitario: t4(r.custo_unitario),
    tanque_cheio: r.tanque_cheio,
    medidor: {
      tipo: r.medidor_tipo,
      unidade: r.medidor_unidade ?? null,
      leitura: contador ? t4(r.medidor_leitura) : null,
      origem: contador ? r.medidor_origem ?? null : null,
    },
    observacao: r.observacao ?? null,
    referencia_externa: r.referencia_externa ?? null,
    movimentacao: movimentoPublico(r.movimentacao),
    estorno: movimentoPublico(r.movimentacaoEstorno),
    fatias: r.consumos.map((f) => ({
      ordem: f.ordem,
      lote_id: f.estoque_lote_nota_id,
      data_lote: diaDe(f.lote?.data_documento ?? null),
      quantidade: t4(f.quantidade),
      custo_unitario: t4(f.custo_unitario),
      valor: arredondar(dec(f.quantidade).times(dec(f.custo_unitario)), CASAS_CUSTO).toFixed(CASAS_CUSTO),
    })),
    cancelamento:
      r.status === STATUS_CANCELADO
        ? { cancelado_em: iso(r.cancelado_em), cancelado_por: usuarioPublico(r.canceladoPor), motivo: r.motivo_cancelamento }
        : null,
    criado_por: usuarioPublico(r.criadoPor),
    ...camposDaFatia5(r),
    ...vinculosPublicos(r),
    consumo,
    efeito_cancelamento_medidor: efeito,
    created_date: iso(r.createdAt),
    updated_date: iso(r.updatedAt),
  };
};

/** O dia anterior (AAAA-MM-DD). @param {string} dia */
const diaAnterior = (dia) => new Date(comoData(dia).getTime() - 86_400_000).toISOString().slice(0, 10);

// ─── estado (o MESMO na prévia e na confirmação) ────────────────────────────

/**
 * Lê tudo o que o plano precisa. Na confirmação, chamada DEPOIS das travas
 * (as leituras valem até o commit); na prévia, sem trava nenhuma.
 * D-PROD-760: sem `tanque_id`, acha o tanque, lê a série por dia e procura o abastecimento parecido.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {any} entrada @param {{hoje: string, fuso: string}} tempo
 * @param {{ id: string, tanque_id: string|null }|null} [corrigido] o registro que está sendo corrigido (sai da conta)
 */
export const carregarEstado = async (tx, cli, empresaId, entrada, { hoje, fuso }, corrigido = null) => {
  const bem = await tx.bemPatrimonial.findFirst({
    where: { cliente_id: cli, empresa_id: empresaId, id: entrada.bem_id },
    select: {
      id: true, empresa_id: true, numero: true, codigo_frota: true, nome: true, natureza: true, ativo: true, medidor_tipo: true, medidor_unidade: true, medidor_leitura_atual: true,
      medidor_data_leitura: true, centroCusto: { select: { id: true, nome: true } }, tipo: { select: { salto_maximo_medidor: true } },
    },
  });
  if (!bem) throw bemNaoEncontrado();
  const unico = !entrada.tanque_id;
  const { tanque, aceitar } = unico
    ? await acharTanque(tx, cli, bem.id, entrada.produto_id, corrigido?.tanque_id ?? null)
    : { tanque: await tanqueEscolhido(tx, cli, bem.id, entrada.tanque_id), aceitar: false };
  // D-PROD-211: o EXTERNO não tem local nem lotes (nenhum efeito de estoque).
  const local = entrada.origem === ORIGEM_EXTERNO
    ? null
    : await tx.localEstoque.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: entrada.local_estoque_id } }, select: { id: true, nome: true, ativo: true } });
  const produto = await tx.produto.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: entrada.produto_id } } });
  const lotes = produto && local ? await lotesFifo(tx, cli, empresaId, produto.id, local.id) : [];
  const tipoMedidor = /** @type {string} */ (bem.medidor_tipo);
  const fora = { excetoAbastecimento: corrigido?.id ?? null };
  const vizinhos = ehContador(tipoMedidor) ? await pontosVizinhos(tx, cli, bem.id, tipoMedidor, entrada.data_operacional, fora) : { anterior: null, posterior: null };
  const vespera = unico && ehContador(tipoMedidor) ? (await pontosVizinhos(tx, cli, bem.id, tipoMedidor, diaAnterior(entrada.data_operacional), fora)).anterior : null;
  const repetido = unico && dec(entrada.quantidade).gt(0) ? await abastecimentoParecido(tx, cli, empresaId, entrada, corrigido?.id ?? null) : null;
  const vinculo = carregarVinculo(bem);
  return { hoje, fuso, bem, tanque, aceitar, repetido, local, produto, lotes, vinculo, medidor: { cadastro: pontoDoCadastro(bem), ...vizinhos, vespera, saltoMaximo: bem.tipo?.salto_maximo_medidor ?? null } };
};

/**
 * D-PROD-211 — o centro de custo snapshot do abastecimento: o do bem. D-PROD-383: o vínculo com o lançamento da
 * atividade (`apontamento_id`) saiu com as atividades.
 * @param {{ centroCusto?: { id: string, nome: string }|null }} bem
 */
const carregarVinculo = (bem) => ({ centro_custo: bem.centroCusto ?? null });

// ─── leitura ────────────────────────────────────────────────────────────────

/**
 * Lista keyset (createdAt desc, id desc) dos abastecimentos da empresa (A1).
 * @param {any} contexto @param {Record<string, any>} [query]
 */
export const listar = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const cli = auth.clienteId;
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  const de = diaDoCorpo(query.data_de, 'data_de') ?? null;
  const ate = diaDoCorpo(query.data_ate, 'data_ate') ?? null;
  if (de && ate && de > ate) throw invalido('o período está invertido: data_de é posterior a data_ate', { field: 'data_ate', reason: 'periodo_invertido' });
  /** @type {Record<string, any>} */
  const where = { cliente_id: cli, empresa_id: empresaId, versao_de_id: null };
  for (const campo of ['bem_id', 'tanque_id', 'produto_id', 'status', 'operation_id', 'origem']) {
    if (typeof query[campo] === 'string' && query[campo]) where[campo] = query[campo];
  }
  if (de || ate) where.data_operacional = { ...(de ? { gte: comoData(de) } : {}), ...(ate ? { lte: comoData(ate) } : {}) };
  const q = termoDeBusca(query.q);
  const busca = q ? [{ numero: { contains: q } }, { referencia_externa: { contains: q, mode: 'insensitive' } }] : [];
  const pagina = await listarKeyset(prisma.abastecimentoBem, { where, busca, query, include: INCLUIR_RESUMO, mapItem: comoAbastecimentoResumo });
  // D-PROD-567: total dos confirmados com os MESMOS filtros (todas as páginas), só na primeira página.
  if (typeof query.cursor === 'string' && query.cursor) return pagina;
  return { ...pagina, totais: await totaisConfirmadosDaListagem(prisma, where, busca) };
};

/**
 * Quantidade e soma (por unidade, L antes de KG) dos abastecimentos CONFIRMADOS que atendem aos filtros da listagem.
 * @param {any} prisma @param {Record<string, any>} where @param {any[]} busca
 * @returns {Promise<{ quantidade: number, totais: Array<{ unidade: string, total: string }> }>}
 */
const totaisConfirmadosDaListagem = async (prisma, where, busca) => {
  if (where.status && where.status !== 'CONFIRMADO') return { quantidade: 0, totais: [] };
  const grupos = await prisma.abastecimentoBem.groupBy({
    by: ['unidade'],
    where: { ...where, status: 'CONFIRMADO', ...(busca.length ? { AND: [{ OR: busca }] } : {}) },
    _sum: { quantidade: true },
    _count: { _all: true },
  });
  let quantidade = 0;
  /** @type {Array<{ unidade: string, total: string }>} */
  const totais = [];
  for (const unidade of UNIDADES_ABASTECIMENTO) {
    const g = grupos.find((/** @type {any} */ x) => x.unidade === unidade);
    if (!g) continue;
    quantidade += g._count?._all ?? 0;
    totais.push({ unidade, total: /** @type {string} */ (t4(g._sum?.quantidade ?? 0)) });
  }
  return { quantidade, totais };
};

/** Detalhe (A2), numa leitura consistente. @param {any} contexto @param {string} id @param {Record<string, any>} [query] */
export const detalhar = async (contexto, id, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  return emTransacao(LEITURA, async (tx) => {
    const empresaId = await exigirEmpresaDoTenant(tx, cli, query.empresa_id);
    return carregarDetalhe(tx, cli, empresaId, id);
  });
};

// ─── prévia (A3): sem trava, sem escrita, sem recibo ────────────────────────

/** @param {any} contexto @param {Record<string, any>} corpo */
export const previa = async (contexto, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const entrada = normalizarPrevia(corpo);
  return emTransacao(LEITURA, async (tx) => {
    const empresaId = await exigirEmpresaDoTenant(tx, cli, entrada.empresa_id);
    // C5: o "hoje" sem FOR SHARE (a prévia não trava nada).
    const e = await tx.empresa.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: empresaId } }, select: { fuso_horario: true } });
    const fuso = normalizarFusoIana(e?.fuso_horario);
    if (!fuso) throw semFuso(empresaId);
    const hoje = diaNoFuso(agoraDoServidor(), fuso);
    const estado = await carregarEstado(tx, cli, empresaId, entrada, { hoje, fuso });
    const r = planejarAbastecimento(entrada, estado);
    const { responsavel_id, responsavel_nome, setor_id, setor_nome, area_id, area_nome, maquina_servico_id, servico_id } = await resolverVinculos(tx, cli, empresaId, entrada);
    return { ...r, plano: { ...r.plano, vinculos: { responsavel_id, responsavel_nome, setor_id, setor_nome, area_id, area_nome, maquina_servico_id, servico_id } } };
  });
};

// ─── confirmação (A4) ───────────────────────────────────────────────────────

/** D9: o reenvio conflitante é auditado numa transação própria, best-effort (a resposta segue 409; nada foi gravado). */
const auditarReenvioConflitante = async (contexto, operationId, tipoOperacao) => {
  try {
    await registrarEvento(contexto, { acao: 'abastecimento_bem.reenvio_conflitante', entidade: ENTIDADE, entidadeId: null, dadosNovos: { operation_id: operationId, tipo_operacao: tipoOperacao } });
  } catch {
    // best-effort documentado (D9): a auditoria do conflito não muda a resposta 409.
  }
};

const conflitoDeChave = (operationId) => () =>
  new AppError('IDEMPOTENCY_CONFLICT', 'operation_id reutilizado com payload diferente', { details: { operation_id: operationId } });

/**
 * D-PROD-253: a unique `(cliente_id, operation_id)` do abastecimento, conferível
 * sem o alvo do P2002 (o molde da D-PROD-193, hoje também nas linhas do
 * Lançamento de Atividades).
 * @param {string} cli @param {string} operationId
 * @returns {import('../../shared/prisma/transacaoConcorrente.js').UniqueDeNegocio}
 */
const chaveDoAbastecimento = (cli, operationId) => ({
  erro: conflitoDeChave(operationId),
  conferir: (tx) => tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, operation_id: operationId }, select: { id: true } }),
});

/** O aceite do produto no tanque que ainda não tinha nenhum (D-PROD-760), sob a trava do bem. */
export const aceitarNoTanque = (/** @type {any} */ tx, /** @type {string} */ cli, /** @type {string} */ tanqueId, /** @type {string} */ produtoId) =>
  tx.tanqueBemProduto.create({ data: { cliente_id: cli, tanque_id: tanqueId, produto_id: produtoId }, select: { id: true } });

/** As linhas de fatia (lote, quantidade, custo) de uma saída. @param {string} cli @param {string} empresaId @param {string} id @param {any} saida */
export const fatiasDaSaida = (cli, empresaId, id, saida) =>
  saida.fatias.map((/** @type {any} */ f, /** @type {number} */ i) => ({
    cliente_id: cli,
    empresa_id: empresaId,
    abastecimento_id: id,
    estoque_lote_nota_id: f.lote_id,
    ordem: i + 1,
    quantidade: paraBanco(f.quantidade, CASAS_QUANTIDADE),
    custo_unitario: paraBanco(f.custo_unitario, CASAS_CUSTO),
  }));

/**
 * A saída do combustível pelo motor (a mesma na confirmação e na correção), sob as travas de quem chama.
 * @param {any} tx @param {any} contexto
 * @param {{ empresaId: string, id: string, entrada: any, estado: any, quantidade: import('decimal.js').Decimal }} p
 */
export const sairDoEstoque = async (tx, contexto, { empresaId, id, entrada, estado, quantidade }) => {
  const saida = await aplicarSaida(tx, contexto, {
    empresaId,
    produto: estado.produto,
    local: { id: estado.local.id, nome: estado.local.nome },
    quantidadeKg: quantidade, // D-PROD-162: na unidade de estoque do Produto (L ou KG), sem conversão
    dia: entrada.data_operacional,
    documento: { numero: entrada.referencia_externa, data: entrada.data_operacional },
    origem: { sistema: ORIGEM_ABASTECIMENTO, operacaoId: id, tipoDetalhado: TIPO_DETALHADO_SAIDA, motivo: MOTIVO_SAIDA },
    numeroMovimento: numeroMovimentoProvisorio(),
    contextoErro: { field: 'quantidade' },
    lotes: entrada.lotes ?? null, // D-PROD-282 em todas as telas: a escolha (sem ela, FEFO)
  }); // R9 lotes (CAS) + R10 movimento
  if (!somar(saida.fatias.map((f) => f.quantidade)).eq(quantidade)) throw new Error('abastecimento: fatias FIFO não somam a quantidade abastecida');
  return saida;
};

/**
 * A confirmação dentro da transação de quem chama (A4 e, desde a D-PROD-760, o diário da máquina e a volta da lixeira):
 * trava, relê, planeja, baixa o estoque e grava. Sem recibo: a idempotência é de quem chama.
 * @param {any} tx @param {any} contexto @param {any} entrada `normalizarConfirmacao`
 * @param {import('../processosArea/dadosParaLixeira.js').Restauracao|null} [restauracao]
 * @returns {Promise<Record<string, any>>} o detalhe do abastecimento gravado
 */
export const confirmarNaTransacao = async (tx, contexto, entrada, restauracao = null) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const empresaId = await exigirEmpresaDoTenant(tx, cli, entrada.empresa_id);
  await travarMaquinasServico(tx, cli, [entrada.maquina_servico_id]); // D-PROD-760: antes da Empresa, como no diário
  const tempo = await hojeDaEmpresa(tx, cli, empresaId); // R2 Empresa FOR SHARE
  const bemTravado = /** @type {any[]} */ (
    await tx.$queryRaw`SELECT id FROM "BemPatrimonial" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ${entrada.bem_id} FOR UPDATE`
  ); // R3
  if (!bemTravado.length) throw bemNaoEncontrado();
  const doEstoque = entrada.origem === ORIGEM_ESTOQUE;
  // D-PROD-162: sem R5/R6 (vínculo e tipo de combustível saíram). O aceite do tanque só
  // muda pelo PATCH do bem, que também toma o FOR UPDATE do Bem (R3) acima.
  if (doEstoque) {
    await tx.$queryRaw`SELECT id FROM "LocalEstoque" WHERE cliente_id = ${cli} AND id = ${entrada.local_estoque_id} FOR KEY SHARE`; // R7
    await travarProdutosEstoque(tx, cli, empresaId, [entrada.produto_id]); // R8
  } else {
    // D-PROD-211: EXTERNO sem trava de estoque; a linha do Produto FOR SHARE segura unidade e fazenda até o commit.
    await tx.$queryRaw`SELECT id FROM "Produto" WHERE cliente_id = ${cli} AND id = ${entrada.produto_id} FOR SHARE`; // R8'
  }
  const estado = await carregarEstado(tx, cli, empresaId, entrada, tempo);
  const { plano, bloqueios } = planejarAbastecimento(entrada, estado);
  if (bloqueios.length) throw erroDoBloqueio(bloqueios[0]);
  const vinculos = await resolverVinculos(tx, cli, empresaId, entrada);
  if (estado.aceitar) await aceitarNoTanque(tx, cli, estado.tanque.id, estado.produto.id);
  const quantidade = dec(plano.quantidade);
  const id = randomUUID();
  const extras = await extrasParaGravar(tx, contexto, 'abastecimento', entrada, { empresa_id: empresaId }); // D-PROD-875
  const numeroEVinculo = {
    centro_custo_id: plano.centro_custo?.id ?? null,
    medidor_leitura_anterior: plano.medidor_leitura_anterior,
    medidor_delta: plano.medidor_delta,
    intervalo_confiavel: plano.intervalo_confiavel,
    ...vinculos,
    ...extras.dados,
  };
  if (!doEstoque) {
    const linha = await gravarAbastecimento(tx, cli, empresaId, entrada, estado, plano, auth, {
      id, origem: ORIGEM_EXTERNO, local_estoque_id: null, movimentacao_estoque_id: null,
      custo_total: /** @type {string} */ (plano.custo_total), custo_unitario: /** @type {string} */ (plano.custo_unitario), ...numeroEVinculo,
    });
    await registrarEvento(contexto, { acao: 'abastecimento_bem.confirmar', entidade: ENTIDADE, entidadeId: id, dadosNovos: { ...paraAuditoria(linha, []), ...extras.depois } }, tx); // R13
    await restauracao?.aoGravar(tx, id);
    return carregarDetalhe(tx, cli, empresaId, id);
  }
  const saida = await sairDoEstoque(tx, contexto, { empresaId, id, entrada, estado, quantidade });
  const linha = await gravarAbastecimento(tx, cli, empresaId, entrada, estado, plano, auth, {
    id, origem: ORIGEM_ESTOQUE, local_estoque_id: estado.local.id, movimentacao_estoque_id: saida.movimento.id,
    custo_total: paraBanco(saida.valor_total, CASAS_CUSTO), custo_unitario: paraBanco(saida.valor_unitario, CASAS_CUSTO), ...numeroEVinculo,
  }); // R12a + R11
  const fatias = fatiasDaSaida(cli, empresaId, id, saida);
  await tx.abastecimentoBemConsumoLote.createMany({ data: fatias });
  await numerarMovimentos(tx, cli, [saida.movimento.id]); // R12b
  await registrarEvento(
    contexto,
    { acao: 'abastecimento_bem.confirmar', entidade: ENTIDADE, entidadeId: id, dadosNovos: { ...paraAuditoria(linha, fatias), ...extras.depois } },
    tx
  ); // R13
  // D-PROD-282: lote vencido consumido (pelo FEFO ou escolhido) — aviso na resposta, nunca recusa.
  await restauracao?.aoGravar(tx, id);
  return { ...(await carregarDetalhe(tx, cli, empresaId, id)), ...(saida.avisos?.length ? { avisos: saida.avisos } : {}) };
};

/**
 * @param {any} contexto @param {Record<string, any>} corpo
 * @param {import('../processosArea/dadosParaLixeira.js').Restauracao|null} [restauracao] a volta da lixeira (D-PROD-760)
 * @returns {Promise<{ status: number, body: Record<string, unknown> }>}
 */
export const confirmar = async (contexto, corpo, restauracao = null) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const entrada = normalizarConfirmacao(corpo);
  const fingerprint = fingerprintDePayload(fingerprintDaConfirmacao(entrada));
  const chave = chaveDoAbastecimento(cli, entrada.operation_id);
  try {
    const r = await emTransacao(
      TRANSACAO_CURTA,
      (tx) =>
        executarComIdempotencia(tx, {
          clienteId: cli,
          operationKey: entrada.operation_id,
          tipoOperacao: TIPO_CONFIRMAR,
          fingerprint,
          executar: async () => {
            // D-PROD-253: a chave de um abastecimento JÁ gravado é conflito mesmo sem o recibo dele (apagado,
            // expurgado ou de outro tipo), conferida ANTES de tudo, como o recibo: mesma resposta e mesma auditoria
            // do reenvio conflitante. Em produção o P2002 da unique chega sem alvo (papel não dono + RLS) e, sem
            // esta conferência, virava CONCURRENCY_CONFLICT, que o cliente repete com a mesma chave para sempre.
            // A unique fica como última rede, e o mapa abaixo confere a mesma chave depois do rollback.
            if (await chave.conferir(tx)) throw chave.erro();
            return { httpStatus: 201, body: await confirmarNaTransacao(tx, contexto, entrada, restauracao) };
          },
        }),
      { operation_id: chave }
    );
    return { status: r.replay ? 200 : 201, body: { ...r.body, replay: r.replay } };
  } catch (e) {
    if (/** @type {any} */ (e)?.code === 'IDEMPOTENCY_CONFLICT') await auditarReenvioConflitante(contexto, entrada.operation_id, TIPO_CONFIRMAR);
    throw e;
  }
};

/**
 * Reserva o número (R12a) e grava a linha (R11) — a mesma nas duas origens;
 * `variavel` traz o que depende da origem (local, movimento, custo) e o
 * vínculo/snapshot da D-PROD-211.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {any} entrada @param {any} estado @param {any} plano
 * @param {{ usuarioId?: string|null }} auth @param {Record<string, any>} variavel
 */
const gravarAbastecimento = async (tx, cli, empresaId, entrada, estado, plano, auth, variavel) => {
  const numero = String(await reservarNumero(tx, { clienteId: cli, entidade: ENTIDADE, escopoTipo: ESCOPO_TENANT })); // R12a
  const contador = ehContador(estado.bem.medidor_tipo);
  const tipoMedidor = estado.bem.medidor_tipo ?? 'SEM_MEDIDOR';
  return criarAbastecimento(tx, {
    cliente_id: cli,
    empresa_id: empresaId,
    numero,
    status: STATUS_CONFIRMADO,
    bem_id: estado.bem.id,
    tanque_id: estado.tanque?.id ?? null,
    produto_id: estado.produto.id,
    data_operacional: comoData(entrada.data_operacional),
    quantidade: dec(plano.quantidade).toFixed(CASAS_QUANTIDADE),
    unidade: /** @type {string} */ (plano.unidade), // unidade EFETIVA do estoque do Produto (L | KG; SACO → KG, D-PROD-169)
    tanque_cheio: entrada.tanque_cheio,
    medidor_tipo: tipoMedidor,
    medidor_unidade: contador ? UNIDADE_DO_MEDIDOR[/** @type {'HORIMETRO'} */ (tipoMedidor)] : null,
    medidor_leitura: contador ? entrada.medidor_leitura : null,
    medidor_origem: contador && entrada.medidor_leitura !== null ? 'ABASTECIMENTO' : null,
    observacao: entrada.observacao,
    referencia_externa: entrada.referencia_externa,
    operation_id: entrada.operation_id,
    criado_por_usuario_id: auth.usuarioId ?? null,
    versao: 1,
    ...variavel,
  }); // R11
};

// ─── cancelamento (A5) ──────────────────────────────────────────────────────

/** Erros do motor no estorno → recusa do cancelamento (fail-closed). */
const traduzirErroDoEstorno = (erro) => {
  const e = /** @type {any} */ (erro);
  if (!(e instanceof AppError)) return erro;
  if (e.code === 'ESTOQUE_JA_CONSUMIDO') {
    // P1-02 R1 (M5): o original revalidado sob a trava do motor.
    if (e.details?.reason === 'original_ja_estornado' || e.details?.reason === 'original_nao_ativo') return cancelamentoBloqueado('movimento_estornado');
    /** @type {Array<'lote_indisponivel_para_devolucao'|'devolucao_excede_entrada'|'fatias_inconsistentes'|'vinculo_divergente'|'camada_divergente'>} */
    const conhecidos = ['lote_indisponivel_para_devolucao', 'devolucao_excede_entrada', 'fatias_inconsistentes', 'vinculo_divergente', 'camada_divergente'];
    const reason = conhecidos.find((r) => r === e.details?.reason) ?? 'fatias_inconsistentes';
    return cancelamentoBloqueado(reason, e.details?.lote_id ? { lote_id: e.details.lote_id } : {});
  }
  if (e.code === 'MOVIMENTACAO_ESTOQUE_NOT_FOUND') return cancelamentoBloqueado('movimento_inexistente');
  if (e.code === 'OPERACAO_VALORES_INVALIDOS') return cancelamentoBloqueado('estoque_excede_limite');
  return erro;
};

/**
 * Devolve ao estoque a saída de um abastecimento já TRAVADO, fatia a fatia, com o recálculo do que veio depois (o
 * cancelamento e, desde a D-PROD-760, a correção). EXTERNO: nada a devolver.
 * @param {any} tx @param {any} contexto
 * @param {{ cli: string, empresaId: string, antes: any, hoje: string, motivo: string }} pedido
 * @returns {Promise<{ estornoId: string|null, fatias: any[] }>}
 */
export const devolverSaida = async (tx, contexto, { cli, empresaId, antes, hoje, motivo }) => {
  const id = antes.id;
  /** @type {any[]} */
  let fatias = [];
  /** @type {string|null} */
  let estornoId = null;
  if (antes.origem !== ORIGEM_EXTERNO) {
    await travarProdutosEstoque(tx, cli, empresaId, [antes.produto_id]); // R8
    const produto = await tx.produto.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: antes.produto_id } } });
    if (!produto || produto.empresa_id !== empresaId) throw cancelamentoBloqueado('produto_mudou_de_fazenda');
    // D-PROD-162 (achado D7): compara a unidade EFETIVA do estoque (L → L; KG/SACO → kg). KG ↔ SACO
    // guardam estoque em kg e não bloqueiam o estorno exato; só a troca que envolve L (ou para uma
    // unidade fora de L/KG/SACO) bloqueia (defensivo: a troca de unidade do Produto já é recusada com movimento).
    if (unidadeEfetivaDoEstoque(produto.unidade_principal_estoque) !== unidadeEfetivaDoEstoque(antes.unidade)) {
      throw cancelamentoBloqueado('unidade_mudou', { unidade_abastecimento: antes.unidade, unidade_produto: produto.unidade_principal_estoque });
    }
    // Pré-leitura SEM trava, só para responder os motivos que a tela já conhece. A trava do
    // original (R10) é do motor: `estornarSaida` trava as camadas (R9) e DEPOIS o original,
    // a mesma ordem do estorno em lote da Central (P1-02 R1), e revalida tudo sob a trava.
    const orig = antes.movimentacao_estoque_id
      ? await tx.movimentacaoEstoque.findUnique({
          where: { cliente_id_id: { cliente_id: cli, id: antes.movimentacao_estoque_id } },
          select: { id: true, status: true, movimento_filho_id: true },
        })
      : null;
    if (!orig) throw cancelamentoBloqueado('movimento_inexistente');
    if (orig.status !== 'Ativa' || orig.movimento_filho_id) throw cancelamentoBloqueado('movimento_estornado');
    fatias = await tx.abastecimentoBemConsumoLote.findMany({ where: { cliente_id: cli, abastecimento_id: id }, orderBy: { ordem: 'asc' } });
    if (!fatias.length || !somar(fatias.map((f) => f.quantidade)).eq(dec(antes.quantidade))) throw cancelamentoBloqueado('fatias_inconsistentes');
    const local = antes.local_estoque_id
      ? await tx.localEstoque.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: antes.local_estoque_id } }, select: { id: true, nome: true } })
      : null;
    if (!local) throw new Error('abastecimento: local de estoque do abastecimento ausente');
    // D-PROD-273 (fatia 4): com outro movimento do produto no depósito depois do abastecimento, o cancelamento
    // recalcula o custo médio do que veio depois (prova antes do estorno; recálculo e dependentes depois dele).
    const planos = await planejarExclusaoComRecalculo(tx, cli, { empresaId, movimentos: [{ id: orig.id, produtoId: antes.produto_id, localId: local.id }], estornoExatoSeInviavel: true });
    let estorno;
    try {
      estorno = await estornarSaida(tx, contexto, {
        empresaId,
        item: { quantidade_estoque: antes.quantidade, ordem: 1, movimentacao_estoque_id: orig.id },
        consumos: fatias.map((f) => ({ estoque_lote_nota_id: f.estoque_lote_nota_id, quantidade: f.quantidade })),
        produto,
        local: { id: local.id, nome: local.nome },
        dia: hoje,
        documento: { numero: antes.referencia_externa, data: diaDe(antes.data_operacional) },
        origem: { sistema: ORIGEM_ABASTECIMENTO, operacaoId: id, tipoDetalhadoEstorno: TIPO_DETALHADO_ESTORNO, motivoEstorno: MOTIVO_ESTORNO },
        numeroMovimento: numeroMovimentoProvisorio(),
      }); // R9 lotes + R10 movimentos
    } catch (erro) {
      throw traduzirErroDoEstorno(erro);
    }
    estornoId = estorno.movimento.id;
    if (planos.length) {
      await aplicarExclusaoComRecalculo(tx, contexto, planos, {
        empresaId, origem: ORIGEM_ABASTECIMENTO, estornos: new Map([[orig.id, estornoId]]),
        motivo: [...motivo].slice(0, 255).join(''),
      });
    }
  }
  return { estornoId, fatias };
};

/**
 * Cancela UM abastecimento já TRAVADO por quem chama (Bem FOR UPDATE →
 * AbastecimentoBem FOR UPDATE), CONFIRMADO e com a `versao` conferida: é o
 * ÚNICO caminho do cancelamento — o direto (A5). ESTOQUE: Produto (`travarProdutosEstoque`) → estorno
 * exato fatia a fatia pelo motor (`estornarSaida`: lotes → movimentos), no dia
 * `hoje` da fazenda. EXTERNO: só o status (não há movimento nem lote). Depois:
 * CAS pela `versao`, numeração do estorno e o evento de auditoria
 * (`abastecimento_bem.cancelar`, com `extraAuditoria` — a cascata diz de onde veio).
 * @param {any} tx @param {any} contexto
 * @param {{ cli: string, empresaId: string, antes: any, hoje: string, motivo: string, usuarioId: string|null, extraAuditoria?: Record<string, unknown> }} pedido
 * @returns {Promise<{ leituraAntes: any, leituraDepois: any }>}
 */
export const cancelarAbastecimentoTravado = async (tx, contexto, { cli, empresaId, antes, hoje, motivo, usuarioId, extraAuditoria = {} }) => {
  const id = antes.id;
  const bem = await tx.bemPatrimonial.findFirst({
    where: { cliente_id: cli, id: antes.bem_id },
    select: { id: true, medidor_tipo: true, medidor_leitura_atual: true, medidor_data_leitura: true },
  });
  const cadastro = pontoDoCadastro(bem);
  const leituraAntes = leituraVigente(cadastro, await pisoOperacional(tx, cli, antes.bem_id, bem?.medidor_tipo ?? null));
  const { estornoId, fatias } = await devolverSaida(tx, contexto, { cli, empresaId, antes, hoje, motivo: `Cancelamento do abastecimento ${antes.numero}: ${motivo}` });
  await atualizarComVersao(tx.abastecimentoBem, {
    clienteId: cli,
    id,
    versao: antes.versao,
    data: {
      status: STATUS_CANCELADO,
      movimentacao_estorno_id: estornoId,
      cancelado_em: new Date(),
      cancelado_por_usuario_id: usuarioId ?? null,
      motivo_cancelamento: motivo,
    },
  }); // R11
  const depois = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id } });
  const leituraDepois = leituraVigente(cadastro, await pisoOperacional(tx, cli, antes.bem_id, bem?.medidor_tipo ?? null));
  if (estornoId) await numerarMovimentos(tx, cli, [estornoId]); // R12
  await registrarEvento(
    contexto,
    {
      acao: 'abastecimento_bem.cancelar',
      entidade: ENTIDADE,
      entidadeId: id,
      dadosAnteriores: paraAuditoria(antes, fatias),
      dadosNovos: { ...paraAuditoria(depois, fatias), leitura_operacional_antes: leituraAntes, leitura_operacional_depois: leituraDepois, ...extraAuditoria },
    },
    tx
  ); // R13
  return { leituraAntes, leituraDepois };
};

const MENSAGEM_CONCLUIDA = 'a atividade deste abastecimento já foi concluída: ele não pode mais ser corrigido nem cancelado; nada foi alterado';
/**
 * D-PROD-760 — trava a máquina da atividade do registro (antes da Empresa) e recusa quando a atividade já foi concluída:
 * o custo dela está fechado. A atividade excluída não prende o abastecimento.
 * @param {any} tx @param {string} cli @param {string} id @param {string|null} [outra] a atividade nova, na correção
 */
export const travarAtividadeDoRegistro = async (tx, cli, id, outra = null) => {
  const r = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, id }, select: { maquina_servico_id: true, servico_id: true } });
  await travarMaquinasServico(tx, cli, [r?.maquina_servico_id, outra]);
  if (r?.servico_id && (await servicoConcluidoEm(tx, cli, r.servico_id)) && (await servicoEmVigor(tx, cli, r.servico_id))) {
    throw new AppError('ABASTECIMENTO_CORRECAO_BLOQUEADA', MENSAGEM_CONCLUIDA, { details: { field: 'id', reason: 'atividade_concluida' } });
  }
};

/**
 * @param {any} contexto @param {string} id @param {Record<string, any>} corpo
 */
export const cancelar = async (contexto, id, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const entrada = normalizarCancelamento(id, corpo);
  const fingerprint = fingerprintDePayload(fingerprintDoCancelamento(entrada));
  try {
    const r = await emTransacao(
      // D-PROD-273 (fatia 4): o cancelamento pode recalcular o que veio depois no depósito: a transação longa da exclusão
      // da saída manual (30 s), não a curta (9 s).
      TRANSACAO_LONGA,
      (tx) =>
        executarComIdempotencia(tx, {
          clienteId: cli,
          operationKey: entrada.operation_id,
          tipoOperacao: TIPO_CANCELAR,
          fingerprint,
          executar: async () => {
            const empresaId = await exigirEmpresaDoTenant(tx, cli, entrada.empresa_id);
            await travarAtividadeDoRegistro(tx, cli, id); // D-PROD-760
            const { hoje } = await hojeDaEmpresa(tx, cli, empresaId); // R2 (dia do estorno)
            const base = await tx.abastecimentoBem.findFirst({
              where: { cliente_id: cli, empresa_id: empresaId, id, versao_de_id: null }, select: { bem_id: true, produto_id: true },
            });
            if (!base) throw naoEncontrado();
            const bemTravado = /** @type {any[]} */ (
              await tx.$queryRaw`SELECT id FROM "BemPatrimonial" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ${base.bem_id} FOR UPDATE`
            ); // R3
            if (!bemTravado.length) throw new Error('abastecimento: bem do abastecimento fora da fazenda');
            await tx.$queryRaw`SELECT id FROM "AbastecimentoBem" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ${id} FOR UPDATE`; // R4
            const antes = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id } });
            if (!antes) throw naoEncontrado();
            if (antes.status !== STATUS_CONFIRMADO) {
              throw new AppError('ABASTECIMENTO_STATUS_INVALIDO', 'o abastecimento já foi cancelado; nada foi alterado', {
                details: { field: 'status', reason: 'status_invalido', status: antes.status, esperado: STATUS_CONFIRMADO },
              });
            }
            if (antes.versao !== entrada.versao) throw versaoConflito(antes.versao, entrada.versao);
            const { leituraAntes, leituraDepois } = await cancelarAbastecimentoTravado(tx, contexto, {
              cli, empresaId, antes, hoje, motivo: entrada.motivo, usuarioId: auth.usuarioId ?? null,
            });
            return {
              httpStatus: 200,
              body: { ...(await carregarDetalhe(tx, cli, empresaId, id)), leitura_operacional_antes: leituraAntes, leitura_operacional_depois: leituraDepois },
            };
          },
        }),
      {}
    );
    return { ...r.body, replay: r.replay };
  } catch (e) {
    if (/** @type {any} */ (e)?.code === 'IDEMPOTENCY_CONFLICT') await auditarReenvioConflitante(contexto, entrada.operation_id, TIPO_CANCELAR);
    throw e;
  }
};
