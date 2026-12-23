/**
 * Service de suplementação (P1.4).
 *
 * Recebeu o I/O que estava em `consumoUtils.jsx` (fechamento e reabertura de
 * período) e as leituras que o formulário de lançamento fazia direto no
 * provider — ponto atualizado, áreas, lotes, último evento, produtos, depósito,
 * lotes de nota e movimentações pecuárias.
 *
 * A aritmética continua pura em `consumoUtils` e em `timeWeightedAllocation`.
 */

import {
  listEventos,
  filterEventos,
  updateEvento,
  listLotesSuplementacao,
  updateLoteSuplementacao,
  listProdutos,
  listLotesRebanho,
  listMovimentacoesPecuarias,
  listAreas,
  listPontosSuplementacao,
  listLotesNota,
} from '@/apis/suplementacao';
import {
  calcularConsumo,
  calcularConsumoLotesPonderadoPorTempo,
  calcularFechamentoDePeriodo,
  PATCH_REABERTURA_EVENTO,
  PATCH_REABERTURA_LOTE,
  calcularDiasPeriodo,
} from '@/components/utils/consumoUtils';
import { comandoLancamentoComLotes } from '@/apis/suplementacao-eventos';
import { consultarCabecasNoPeriodoServidor, listarPosicoesRebanhoServidor } from '@/apis/lotes';
import { alocacoesPeloRebanhoDoPasto, alocacoesPelasPassagens } from '@/components/suplementacao/timeWeightedAllocation';
import { linhaTemPassagem } from '@/domain/suplementacao/saldoDoCocho';
import { listFormulacoesOpcoesLancamento } from '@/apis/formulacoes';
import { ApiError, API_ERROR_CODES } from '@/apis/_core/ApiError';
import { contadorDeCopiasDoAparelho } from '@/lib/offline/copiasDoAparelho';
import { getMapaCachedData } from '@/services/mapaCacheService';
import { calcularNivelCocho } from '@/domain/suplementacao/nivelSuplementacao';
import { perdasDoPeriodo } from '@/domain/suplementacao/perdasDoCocho';
import { somarDias } from '@/lib/diaCivil';
import { comEstoqueAguardandoEnvio } from '@/services/estoqueAguardandoEnvioService';
import {
  registrarTipoDeEnvio,
  enviarOuGuardar,
  alterarNaFila,
  situacaoNaFila,
  descartarDaFila,
  dependentesNaFila,
  registroNaFila,
  referenciaAoResultado,
  classificarFalhaDeEnvio,
} from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { comLancamentosAguardandoEnvio, lancamentoAguardandoComoEvento } from '@/services/lancamentoCochoAguardandoService';
import { TIPO_LANCAMENTO_COCHO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { diaNaTela } from '@/lib/regional/formato';
import { t } from '@/lib/i18n';

const novaOperationId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `op-${Date.now()}-${Math.random().toString(16).slice(2)}`;

const exigirConexaoParaComando = () => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(API_ERROR_CODES.INVALID_ARGUMENT, {
      operation: 'registrarLancamento',
      resource: 'Suplementacao',
      details: { motivo: 'offline_comando_composto', mensagem: t("livestock.lancamentoRequerConexaoParaConfirmar", "Lançamento requer conexão para confirmar.") },
    });
  }
};

/**
 * @param {Array<any>} registros
 * @param {string} empresaId
 * @returns {Array<any>}
 */
const daEmpresa = (registros, empresaId) => registros.filter((item) => item.empresa_id === empresaId);

// ── Leituras do formulário de lançamento ──────────────────────────────────

/** Ponto de suplementação recarregado do provider, para pegar o estado atual. */
export const carregarPontoAtualizado = async (pontoId) => {
  const pontos = await listPontosSuplementacao();
  return pontos.find((ponto) => ponto.id === pontoId) || null;
};

export const listarPontosDaEmpresa = async (empresaId) => daEmpresa(await listPontosSuplementacao(), empresaId);
export const listarAreasDaEmpresa = async (empresaId) => daEmpresa(await listAreas(), empresaId);

/**
 * D-PROD-201 — rebanho ATIVO da empresa para o lançamento de suplementação, da
 * MESMA fonte do mapa (D-PROD-107): os grupos do pasto (cabeças atuais por
 * área, com `projecao_peso`). Etapa 3C (D-PROD-413): não existe mais fazenda
 * sem ledger, então não há mais leitura do cadastro de entradas como saldo
 * (o cabeçalho da entrada não tem mais cabeças nem situação). Erro na consulta
 * propaga.
 * @param {string} empresaId
 */
export const listarRebanhoParaSuplementacao = async (empresaId) => {
  const ledger = /** @type {{ativo?: boolean, itens?: any[]}} */ (await listarPosicoesRebanhoServidor(empresaId));
  return ledger?.ativo ? (Array.isArray(ledger.itens) ? ledger.itens : []).filter((p) => p?.status === 'Ativo') : [];
};
export const listarProdutosDaEmpresa = async (empresaId) => daEmpresa(await listProdutos(), empresaId);
/**
 * D-PROD-203 — formulações ATIVAS da fazenda para o lançamento (obrigatório
 * escolher uma): produto que vai ao cocho, %PV padrão e regras por Categoria de
 * Manejo. Rota própria, também liberada a quem só lança suplementação no mapa.
 * @param {string} empresaId
 */
export const listarFormulacoesParaLancamento = async (empresaId) => listFormulacoesOpcoesLancamento(empresaId);
// D-PROD-296: com o efeito do que foi lançado sem internet e espera envio.
/** @param {string} empresaId @param {{ ignorar?: string|null }} [opcoes] o registro em edição não desconta a si mesmo */
export const listarLotesNotaDaEmpresa = async (empresaId, opcoes = {}) =>
  daEmpresa(await comEstoqueAguardandoEnvio(await listLotesNota(), opcoes), empresaId);
export const listarMovimentacoesPecuariasDaEmpresa = async (empresaId) =>
  daEmpresa(await listMovimentacoesPecuarias(), empresaId);

/** Eventos de um ponto, do mais recente para o mais antigo (D-PROD-296: + os que esperam envio). */
export const listarEventosDoPonto = async ({ empresaId, pontoId, limit }) => {
  const eventos = await filterEventos(
    { empresa_id: empresaId, ponto_suplementacao_id: pontoId },
    { order: '-data_lancamento', limit }
  );
  const todos = await comLancamentosAguardandoEnvio(Array.isArray(eventos) ? eventos : [], empresaId, pontoId);
  return typeof limit === 'number' && limit > 0 ? todos.slice(0, limit) : todos;
};

/** Último evento aberto de um ponto, ou `null`. */
export const ultimoEventoDoPonto = async ({ empresaId, pontoId }) => {
  const eventos = await listarEventosDoPonto({ empresaId, pontoId, limit: 1 });
  return eventos[0] || null;
};

export const listarEventosDaEmpresa = async (empresaId) => {
  const eventos = await listEventos({ order: '-data_lancamento' });
  return comLancamentosAguardandoEnvio(daEmpresa(eventos, empresaId), empresaId);
};

/**
 * D-PROD-443 — a perda (descarte da sobra) por cocho e por motivo no período, a partir dos lançamentos da fazenda
 * (`perdasDoPeriodo`). O lançamento que ainda espera envio não tem perda: quem a grava é o servidor.
 * @param {string} empresaId
 * @param {{ de?: string|null, ate?: string|null }} [periodo] dias 'AAAA-MM-DD', inclusive
 */
export const perdasDoCochoNoPeriodo = async (empresaId, periodo = {}) =>
  perdasDoPeriodo(await listarEventosDaEmpresa(empresaId), periodo);

// ── Escrita do lançamento ─────────────────────────────────────────────────

/**
 * Cria evento + lotes rateados em comando transacional único (ESTAB-P0-01).
 *
 * D-PROD-268: `eventoAnteriorId` é o último lançamento ATIVO do cocho que a tela viu (null:
 * nenhum). O servidor recusa com 409 `LANCAMENTO_DESATUALIZADO` quando o cocho mudou (um
 * lançamento foi cancelado ou registrado em outra tela); `undefined` não envia (abas antigas).
 * @param {{ evento: Record<string, unknown>, lotes?: Array<Record<string, unknown>>, operationId?: string, eventoAnteriorId?: string|null }} params
 */
export const registrarLancamento = async ({ evento, lotes, operationId, eventoAnteriorId }) => {
  exigirConexaoParaComando();
  const resposta = await comandoLancamentoComLotes({
    operation_id: operationId || novaOperationId(),
    evento,
    lotes: Array.isArray(lotes) ? lotes : [],
    ...(eventoAnteriorId !== undefined ? { evento_anterior_id: eventoAnteriorId ?? null } : {}),
  });
  return resposta.evento;
};

/**
 * D-PROD-268 — campos de QUEM fechou o período, conferidos pelo servidor no PATCH de fechamento:
 * o lançamento seguinte do cocho (`{ tipo: 'lancamento', eventoId }`) ou a movimentação do gado
 * (`{ tipo: 'movimentacao_gado' }`). Sem `fechadoPor`, nada é acrescentado.
 * @param {{ tipo: 'lancamento' | 'movimentacao_gado', eventoId?: string } | null | undefined} fechadoPor
 */
const camposFechadoPor = (fechadoPor) => {
  if (!fechadoPor) return {};
  if (fechadoPor.tipo === 'lancamento') return { fechado_por_tipo: 'lancamento', fechado_por_evento_id: String(fechadoPor.eventoId ?? '') };
  return { fechado_por_tipo: 'movimentacao_gado' };
};

// ── Fechamento e reabertura de período ────────────────────────────────────

/** @param {unknown} v */
const numeroOuNulo = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * D-PROD-206 — faixa de tolerância do farol de consumo. O lançamento novo grava a da formulação
 * (`faixa_tolerancia_percentual`, null = padrão); evento anterior a esta decisão busca a formulação
 * pelo `formulacao_id` (só as ativas aparecem nas opções); sem ela, null (= 15%).
 * @param {any} evento
 */
const faixaDoEvento = async (evento) => {
  if (Object.prototype.hasOwnProperty.call(evento ?? {}, 'faixa_tolerancia_percentual')) return numeroOuNulo(evento.faixa_tolerancia_percentual);
  if (!evento?.formulacao_id || !evento?.empresa_id) return null;
  try {
    const formulacoes = await listFormulacoesOpcoesLancamento(evento.empresa_id);
    const f = (Array.isArray(formulacoes) ? formulacoes : []).find((item) => String(item?.id) === String(evento.formulacao_id));
    return numeroOuNulo(f?.faixa_tolerancia_percentual);
  } catch {
    return null;
  }
};

/**
 * D-PROD-206 — R$/kg da saída de estoque do lançamento. O lançamento novo grava `custo_unitario_kg`;
 * evento anterior busca o movimento (`movimentacao_estoque_id`) no cache do mapa. Sem nada: null.
 * @param {any} evento
 */
const custoDoEvento = async (evento) => {
  const gravado = numeroOuNulo(evento?.custo_unitario_kg);
  if (gravado !== null) return gravado;
  if (!evento?.movimentacao_estoque_id || !evento?.empresa_id) return null;
  try {
    const movimentos = await getMapaCachedData('movimentacaoEstoque', evento.empresa_id);
    const m = (Array.isArray(movimentos) ? movimentos : []).find((item) => String(item?.id) === String(evento.movimentacao_estoque_id));
    return numeroOuNulo(m?.valor_unitario);
  } catch {
    return null;
  }
};

/**
 * D-PROD-206 — o ciclo é de um cocho COMPARTILHADO (os mesmos animais com o mesmo produto em outro
 * cocho)? Mesma regra do nível do cocho (`calcularNivelCocho`, D-PROD-178), no dia do fechamento,
 * com os eventos e os cochos do cache do mapa. Na dúvida (sem cache, erro), não marca.
 * @param {any} evento
 * @param {number} diasPeriodo
 */
const cicloCompartilhadoNoCache = async (evento, diasPeriodo) => {
  try {
    if (!evento?.empresa_id || !evento?.ponto_suplementacao_id || !evento?.data_lancamento) return false;
    const [eventos, pontos] = await Promise.all([
      getMapaCachedData('eventosSuplementacao', evento.empresa_id),
      getMapaCachedData('pontosSuplementacao', evento.empresa_id),
    ]);
    const ponto = (pontos || []).find((p) => String(p?.id) === String(evento.ponto_suplementacao_id));
    if (!ponto) return false;
    const dia = String(evento.data_lancamento).slice(0, 10);
    const hoje = somarDias(dia, Math.max(0, Math.round(Number(diasPeriodo) || 0)));
    if (!hoje) return false;
    const nivel = calcularNivelCocho({ ponto, eventos: eventos || [], hoje, pontos: pontos || [] });
    return nivel?.confiabilidade === 'compartilhada' && String(nivel?.evento?.id) === String(evento.id);
  } catch {
    return false;
  }
};

/**
 * D-PROD-212 — de onde vem o custo da sobra que o período HERDOU: o fechamento
 * anterior do mesmo cocho (o evento fechado mais recente antes deste). Com as
 * camadas que ele gravou (`sobra_final_camadas`), elas; senão, o custo/kg do
 * lançamento dele (gravado ou achado pelo movimento de estoque). Sem anterior,
 * sem rede ou sem custo: `{}` — o cálculo usa o custo do lançamento atual e
 * marca aproximado. Só leitura; erro de leitura não impede o fechamento.
 * @param {any} evento
 * @returns {Promise<{ camadas?: unknown, custoAnteriorKg?: number|null }>}
 */
const sobraHerdadaDoEvento = async (evento) => {
  try {
    if (!evento?.ponto_suplementacao_id || !evento?.data_lancamento) return {};
    const eventos = await listEventos();
    const dia = String(evento.data_lancamento).slice(0, 10);
    const anteriores = (Array.isArray(eventos) ? eventos : []).filter((item) =>
      item && String(item.id) !== String(evento.id)
      && String(item.ponto_suplementacao_id) === String(evento.ponto_suplementacao_id)
      && (!evento.empresa_id || item.empresa_id === evento.empresa_id)
      && item.dias_periodo !== null && item.dias_periodo !== undefined
      && String(item.data_lancamento ?? '').slice(0, 10) <= dia);
    if (anteriores.length === 0) return {};
    const chave = (item) => `${String(item.data_lancamento ?? '').slice(0, 10)}|${String(item.createdAt ?? item.created_date ?? '')}`;
    const anterior = anteriores.reduce((a, b) => (chave(b) > chave(a) ? b : a));
    if (Array.isArray(anterior.sobra_final_camadas) && anterior.sobra_final_camadas.length > 0) {
      return { camadas: anterior.sobra_final_camadas };
    }
    return { custoAnteriorKg: await custoDoEvento(anterior) };
  } catch {
    return {};
  }
};

/**
 * Alocações ponderadas por tempo, com os dados carregados aqui.
 *
 * Etapa 5 (D-PROD-412): as linhas que citam o grupo do pasto (`posicao_id`) usam as cabeças × dias do REBANHO do pasto
 * no período (`GET /rebanho/periodo`), não o cadastro de entrada congelado. Sem internet (ou com erro na consulta), a
 * lista volta vazia e o fechamento usa o rateio simples pelas cabeças do lançamento (o mesmo de sempre). As linhas
 * antigas (só `lote_id`) seguem o cálculo de antes.
 *
 * D-PROD-440 (fatia 4): o ciclo com PASSAGENS (linhas com `passagem_de`, gravadas pelo servidor na movimentação do
 * gado) é alocado por elas (`alocacoesPelasPassagens`, chave = id da linha), sem consulta ao servidor; as linhas sem
 * passagem seguem o rateio de antes (por lote / pelo rebanho do pasto).
 */
export const calcularAlocacoesDoPeriodo = async ({ evento, diasPeriodo, consumoTotal }) => {
  const todosLotesSupl = await listLotesSuplementacao();
  const doEvento = todosLotesSupl.filter((l) => l.suplementacao_evento_id === evento.id && l.situacao !== 'cancelado');
  const passagens = doEvento.filter(linhaTemPassagem);
  if (passagens.length) {
    const inicio = String(evento.data_lancamento ?? '').slice(0, 10);
    const fim = inicio ? somarDias(inicio, Math.max(1, Math.round(Number(diasPeriodo) || 1))) : '';
    return fim ? alocacoesPelasPassagens({ passagens, inicio, fim, consumoTotalPeriodo: consumoTotal }) : [];
  }
  const posicaoIds = [...new Set(doEvento.map((l) => l.posicao_id).filter((id) => typeof id === 'string' && id))];
  if (posicaoIds.length) {
    const de = String(evento.data_lancamento ?? '').slice(0, 10);
    const ate = de ? somarDias(de, Math.max(1, Math.round(Number(diasPeriodo) || 1))) : null;
    if (!de || !ate || !evento.empresa_id) return [];
    try {
      const resposta = /** @type {{posicoes?: any[]}} */ (await consultarCabecasNoPeriodoServidor({ empresaId: evento.empresa_id, de, ate, posicaoIds }));
      return alocacoesPeloRebanhoDoPasto({ periodos: resposta?.posicoes ?? [], consumoTotalPeriodo: consumoTotal });
    } catch {
      return [];
    }
  }

  const [lotesAtivos, movimentacoes] = await Promise.all([listLotesRebanho(), listMovimentacoesPecuarias()]);
  return calcularConsumoLotesPonderadoPorTempo({
    evento,
    diasPeriodo,
    consumoTotal,
    todosLotesSupl,
    lotesAtivos,
    movimentacoes,
  });
};

/**
 * Calcula o fechamento do período SEM gravar nada (D-PROD-137, SUP-01).
 *
 * Só leituras (lotes do período, lotes, movimentações) e a aritmética pura de
 * `consumoUtils`. Quem fecha o consumo ao MOVER o gado prepara aqui e grava com
 * `aplicarFechamentoPeriodo` só depois de o servidor confirmar a transferência:
 * antes, o fechamento era gravado primeiro e uma transferência recusada,
 * cancelada ou offline deixava o período fechado sem o gado ter saído.
 *
 * @param {object} p
 * @param {any} p.evento
 * @param {number} p.diasPeriodo
 * @param {number} p.sobraFinal
 * @param {number} [p.sobraInicial]
 * @param {boolean|null} [p.sobraInformada] D-PROD-206: a sobra final foi medida? null = não se sabe
 * @param {boolean} [p.compartilhado] D-PROD-206: ciclo de cocho compartilhado; sem ele, confere pelo cache do mapa
 * @param {{ tipo: 'lancamento' | 'movimentacao_gado', eventoId?: string } | null} [p.fechadoPor] D-PROD-268: quem fecha o período
 * @param {number|null} [p.vazioDias] D-PROD-438: dias em que o cocho ficou vazio (`vazio_dias` do lançamento NOVO);
 *   sem ele (a movimentação do gado não tem lançamento novo), 0. As contas por dia usam os dias de consumo.
 */
export const prepararFechamentoPeriodo = async ({ evento, diasPeriodo, sobraFinal, sobraInicial, sobraInformada = null, compartilhado, fechadoPor = null, vazioDias = 0 }) => {
  const lotesSupl = await listLotesSuplementacao();
  const lotesDoEvento = lotesSupl.filter((lote) => lote.suplementacao_evento_id === evento.id);
  // D-PROD-206: faixa da formulação, custo da saída de estoque e cocho compartilhado — o que o fechamento do
  // consumo precisa e que um evento anterior a esta decisão não traz gravado.
  // D-PROD-212: e o custo da sobra herdada (a sobra antiga sai primeiro no custo do período).
  const [faixaPercentual, custoUnitarioKg, cicloCompartilhado, sobraHerdada] = await Promise.all([
    faixaDoEvento(evento),
    custoDoEvento(evento),
    compartilhado === undefined ? cicloCompartilhadoNoCache(evento, diasPeriodo) : Promise.resolve(Boolean(compartilhado)),
    sobraHerdadaDoEvento(evento),
  ]);

  const metricas = calcularConsumo({
    fornecido: evento.quantidade_total_kg,
    sobraFinal,
    sobraInicial: sobraInicial ?? evento.sobra_kg,
    diasPeriodo,
    totalCabecas: evento.total_cabecas_afetadas,
  });

  const alocacoes = await calcularAlocacoesDoPeriodo({
    evento,
    diasPeriodo,
    consumoTotal: metricas.consumoTotal,
  });

  const fechamento = calcularFechamentoDePeriodo({
    evento,
    diasPeriodo,
    sobraFinal,
    sobraInicial,
    lotesDoEvento,
    alocacoes,
    sobraInformada,
    faixaPercentual,
    custoUnitarioKg,
    compartilhado: cicloCompartilhado,
    sobraHerdada,
    vazioDias: vazioDias ?? 0,
  });

  return {
    eventoId: evento.id,
    patchEvento: { ...fechamento.patchEvento, ...camposFechadoPor(fechadoPor) },
    patchesDeLote: fechamento.patchesDeLote,
    consumoTotal: fechamento.consumoTotal,
    consumoDiarioGrupo: fechamento.consumoDiarioGrupo,
    consumoPorCabecaDia: fechamento.consumoPorCabecaDia,
  };
};

/**
 * Grava um fechamento preparado: o evento e depois cada lote do período (a
 * mesma ordem do legado; o `onProgress` marca essa fronteira).
 * @param {Awaited<ReturnType<typeof prepararFechamentoPeriodo>>} preparado
 * @param {{ onProgress?: (mensagem: string) => void }} [opcoes]
 */
export const aplicarFechamentoPeriodo = async (preparado, { onProgress } = {}) => {
  await updateEvento(preparado.eventoId, preparado.patchEvento);
  onProgress?.(t("livestock.atualizandoLotesDoPeriodo", "Atualizando lotes do período..."));
  await Promise.all(preparado.patchesDeLote.map(({ id, patch }) => updateLoteSuplementacao(id, patch)));
};

/**
 * Grava o fechamento preparado só se o período AINDA estiver aberto: entre o
 * preparo (passo do consumo) e a confirmação da transferência, outra pessoa
 * pode ter fechado o mesmo período — não se sobrescreve o fechamento dela.
 * @param {Awaited<ReturnType<typeof prepararFechamentoPeriodo>>} preparado
 * @returns {Promise<{ aplicado: boolean, motivo?: 'ja_fechado' | 'nao_encontrado' }>}
 */
export const aplicarFechamentoSeAindaAberto = async (preparado) => {
  const atual = (await listEventos()).find((evento) => evento.id === preparado.eventoId) || null;
  if (!atual) return { aplicado: false, motivo: 'nao_encontrado' };
  if (atual.dias_periodo !== null && atual.dias_periodo !== undefined) return { aplicado: false, motivo: 'ja_fechado' };
  // D-PROD-268: este caminho é o fechamento pela MOVIMENTAÇÃO DO GADO (`DetalhesLote`): o servidor
  // só aceita fechar o último lançamento ativo do cocho com `fechado_por_tipo: 'movimentacao_gado'`.
  const patchEvento = preparado.patchEvento?.fechado_por_tipo
    ? preparado.patchEvento
    : { ...preparado.patchEvento, ...camposFechadoPor({ tipo: 'movimentacao_gado' }) };
  await aplicarFechamentoPeriodo({ ...preparado, patchEvento });
  return { aplicado: true };
};

/**
 * Fecha o período: calcula e grava o evento e cada lote por PATCH separado.
 *
 * D-PROD-437: o lançamento novo no cocho NÃO passa mais por aqui — o
 * fechamento vai dentro do comando `lancamento-com-lotes`
 * (`fechamento_anterior`, ver `executarLancamentoDoCocho`). Fica para quem
 * ainda fecha por PATCH (o servidor continua aceitando).
 *
 * Mesmos valores do legado. Agora todas as leituras vêm antes da primeira
 * escrita: uma falha de leitura não deixa mais o evento fechado e os lotes não.
 *
 * @param {object} p
 * @param {any} p.evento
 * @param {number} p.diasPeriodo
 * @param {number} p.sobraFinal
 * @param {number} [p.sobraInicial]
 * @param {boolean|null} [p.sobraInformada] D-PROD-206: a sobra final foi medida? null = não se sabe
 * @param {boolean} [p.compartilhado] D-PROD-206: ciclo de cocho compartilhado; sem ele, confere pelo cache do mapa
 * @param {string} [p.fechadoPorEventoId] D-PROD-268: o lançamento novo que fecha este período (prova do cancelamento)
 * @param {(mensagem: string) => void} [p.onProgress]
 */
export const fecharPeriodoSuplementacao = async ({ evento, diasPeriodo, sobraFinal, sobraInicial, sobraInformada = null, compartilhado, fechadoPorEventoId, onProgress }) => {
  const fechadoPor = fechadoPorEventoId ? { tipo: /** @type {const} */ ('lancamento'), eventoId: fechadoPorEventoId } : null;
  const preparado = await prepararFechamentoPeriodo({ evento, diasPeriodo, sobraFinal, sobraInicial, sobraInformada, compartilhado, fechadoPor });
  await aplicarFechamentoPeriodo(preparado, { onProgress });
  return {
    consumoTotal: preparado.consumoTotal,
    consumoDiarioGrupo: preparado.consumoDiarioGrupo,
    consumoPorCabecaDia: preparado.consumoPorCabecaDia,
  };
};

/** Reabre um período: remove as métricas do evento e dos lotes. */
export const reabrirPeriodoSuplementacao = async ({ eventoId, lotesSupl }) => {
  await updateEvento(eventoId, { ...PATCH_REABERTURA_EVENTO });

  const lotesDoEvento = (lotesSupl || []).filter((item) => item.suplementacao_evento_id === eventoId);
  for (const lote of lotesDoEvento) {
    await updateLoteSuplementacao(lote.id, { ...PATCH_REABERTURA_LOTE });
  }
};

// ── D-PROD-296: lançamento do cocho pelo motor de sincronização ───────────

/**
 * Os passos do lançamento, na ordem e seguros para repetir com o MESMO
 * código (o motor reenvia depois de uma queda):
 *  0. D-PROD-437: o fechamento do período anterior é PREPARADO antes de
 *     qualquer escrita, com os dados do servidor (só leituras). Só fecha o que
 *     está aberto; fechado (por outro, ou por este mesmo lançamento numa
 *     tentativa anterior), não manda nada. Sem rede (ou com a cópia do
 *     aparelho) nesta preparação, nada é gravado — nem a baixa — e o motor
 *     tenta tudo de novo;
 *  1. o comando `lancamento-com-lotes` (deduplicado pelo código), numa gravação só no servidor: a baixa do depósito
 *     (`saida`), o lançamento com os lotes e o fechamento preparado (`fechamento_anterior`). Recusado, nada fica
 *     gravado — nem a baixa: o registro continua editável na fila. (O app antigo mandava a baixa antes, num pedido só
 *     dela; o servidor reconhece essa baixa pelo mesmo código e não a repete.)
 *
 * Recusa sai com `mensagemDaFila` (o que fazer, na lista de envio) e, se a baixa já tinha sido gravada pelo app antigo,
 * com `saidaFeita`.
 *
 * @param {any} p payload do lançamento
 * @param {{ operationId: string, registrarProgresso?: (progresso: Record<string, unknown>) => Promise<void> }} ctx
 */
/** Falta de rede no fechamento (o motor guarda e tenta de novo). */
const semRedeNoFechamento = () =>
  new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, {
    operation: 'fecharPeriodoDoLancamento',
    resource: 'SuplementacaoEvento',
  });

/**
 * D-PROD-439 — a sobra com que o ciclo anterior FECHA: a sobra MEDIDA do lançamento novo
 * (`evento.sobra_medida_kg`; descarte e devolução não são consumo), nunca a que fica no cocho
 * (`sobra_kg`). Lançamento antigo, sem a medida: a sobra que veio no fechamento (`sobraFinal`).
 * Todo caminho que monta ou refaz o fechamento do lançamento passa por aqui.
 * @param {any} p payload do lançamento
 * @returns {{ sobraFinal: number, sobraInformada: boolean|null }}
 */
export const sobraDoFechamentoDoLancamento = (p) => {
  const bruta = p?.evento?.sobra_medida_kg;
  const medida = bruta === null || bruta === undefined || bruta === '' ? NaN : Number(bruta);
  if (Number.isFinite(medida) && medida >= 0) return { sobraFinal: medida, sobraInformada: true };
  return { sobraFinal: p?.fechamento?.sobraFinal ?? 0, sobraInformada: p?.fechamento?.sobraInformada ?? null };
};

/**
 * D-PROD-437 — prepara (sem gravar) o fechamento do período anterior que vai dentro do comando.
 * `fechamentoAnterior` null = nada a mandar; `fechamento` diz por quê ('nenhum', 'ja_fechado', 'falhou').
 * @param {any} p payload do lançamento
 * @returns {Promise<{ fechamentoAnterior: null | { evento_id: string, patch_evento: Record<string, unknown>, patches_lote: Array<{ id: string, patch: Record<string, unknown> }> }, fechamento: 'nenhum'|'ja_fechado'|'falhou'|null }>}
 */
const prepararFechamentoDoLancamento = async (p) => {
  if (!p.fechamento || !p.evento_anterior_id) return { fechamentoAnterior: null, fechamento: 'nenhum' };
  // D-PROD-307: o fechamento lê pelo servidor. Sem internet agora, as leituras viriam da cópia do
  // aparelho: o motor tenta tudo de novo (D-PROD-437: antes de qualquer escrita, nem a baixa sai).
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw semRedeNoFechamento();
  const copiasAntes = contadorDeCopiasDoAparelho();
  try {
    const anterior = (await listEventos()).find((e) => e?.id === p.evento_anterior_id) || null;
    // Leu a cópia do aparelho (a rede não respondeu a tempo): ela pode não ter o anterior,
    // ou tê-lo aberto quando já foi fechado. Não decide com ela.
    if (contadorDeCopiasDoAparelho() !== copiasAntes) throw semRedeNoFechamento();
    // D-PROD-437: fechado (por outro, ou por este lançamento numa tentativa que subiu sem a
    // resposta chegar) → não manda fechamento; o servidor devolve o lançamento já gravado.
    const aberto = anterior && (anterior.dias_periodo === null || anterior.dias_periodo === undefined);
    if (!aberto) return { fechamentoAnterior: null, fechamento: 'ja_fechado' };
    const { dataFim: _dataFim, ...paraFechar } = p.fechamento;
    // D-PROD-437: sem `fechadoPor` — o servidor grava a origem (o lançamento novo, que só ele conhece o id).
    // D-PROD-438: os dias em que o cocho ficou vazio vêm do lançamento NOVO (`vazio_dias`, só com a sobra medida 0).
    // D-PROD-439: fecha com a sobra MEDIDA do lançamento novo (o payload antigo, sem ela, com a que veio).
    const preparado = await prepararFechamentoPeriodo({
      evento: anterior,
      ...paraFechar,
      ...sobraDoFechamentoDoLancamento(p),
      fechadoPor: null,
      vazioDias: p.evento?.vazio_dias ?? 0,
    });
    // Os lotes do período também têm de vir do servidor (sem eles, o rateio do fechamento sairia errado).
    if (contadorDeCopiasDoAparelho() !== copiasAntes) throw semRedeNoFechamento();
    const { fechado_por_tipo: _tipo, fechado_por_evento_id: _por, ...patchEvento } = /** @type {Record<string, unknown>} */ (preparado.patchEvento ?? {});
    return {
      fechamentoAnterior: {
        evento_id: String(anterior.id),
        patch_evento: patchEvento,
        patches_lote: (preparado.patchesDeLote ?? []).map(({ id, patch }) => ({ id, patch })),
      },
      fechamento: null,
    };
  } catch (erro) {
    // D-PROD-307: só a RECUSA do servidor (numa leitura) deixa o fechamento para trás e o lançamento
    // segue sem ele (como na tela com internet). Rede, sessão vencida ou erro passageiro: o motor
    // tenta de novo — e nada foi gravado ainda.
    if (classificarFalhaDeEnvio(erro) !== 'recusado') throw erro;
    return { fechamentoAnterior: null, fechamento: 'falhou' };
  }
};

/**
 * O que a pessoa faz com o lançamento recusado, para a lista de envio ("Precisa de atenção").
 * @param {any} erro @param {boolean} baixaGravada a baixa já estava no servidor (gravada pelo app antigo)
 * @returns {string|null}
 */
const orientacaoDaRecusa = (erro, baixaGravada) => {
  const codigo = erro?.cause?.code;
  if (codigo === 'DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO') {
    const data = diaNaTela(erro?.details?.ultima_data) || '—';
    return baixaGravada
      ? t("livestock.jaExisteAbastecimentoDepoisComBaixa", "Este cocho já tem abastecimento em {{data}}, depois da data deste lançamento. A baixa no estoque já foi feita: exclua este registro (o estoque volta ao depósito) e lance de novo com a data certa.", { data })
      : t("livestock.jaExisteAbastecimentoDepoisSemBaixa", "Este cocho já tem abastecimento em {{data}}, depois da data deste lançamento. Nada foi gravado e o estoque não baixou: corrija a data no cocho ou exclua este registro.", { data });
  }
  if (baixaGravada) return t("livestock.aBaixaNoEstoqueJaFoiFeita", "A baixa no estoque já foi feita: toque em \"Tentar de novo\" — o lançamento é refeito com o que o cocho tem agora, e o estoque não baixa outra vez. Se excluir, o estoque volta ao depósito.");
  if (codigo === 'LANCAMENTO_DESATUALIZADO') return t("livestock.oCochoMudouNadaFoiGravado", "O cocho mudou depois deste lançamento. Nada foi gravado e o estoque não baixou: toque em \"Tentar de novo\" para refazer com o que o cocho tem agora.");
  return null;
};

const executarLancamentoDoCocho = async (p, { operationId, registrarProgresso }) => {
  // D-PROD-437: leituras antes de qualquer escrita — o fechamento sai pronto daqui.
  const { fechamentoAnterior, fechamento: semFechamento } = await prepararFechamentoDoLancamento(p);
  let resposta;
  try {
    resposta = await comandoLancamentoComLotes({
      operation_id: operationId,
      // Com baixa, quem põe a movimentação e o custo dela no evento é o servidor; cocho sem depósito não tem nenhum.
      evento: p.saida ? p.evento : { ...p.evento, movimentacao_estoque_id: null, custo_unitario_kg: null },
      lotes: Array.isArray(p.lotes) ? p.lotes : [],
      ...(p.saida ? { saida: p.saida } : {}),
      ...(p.evento_anterior_id !== undefined ? { evento_anterior_id: p.evento_anterior_id ?? null } : {}),
      // D-PROD-437: o fechamento do período anterior na MESMA gravação do lançamento.
      ...(fechamentoAnterior ? { fechamento_anterior: fechamentoAnterior } : {}),
    });
  } catch (erro) {
    // Um envio anterior (app antigo, em dois pedidos) já tinha gravado a baixa: ela só volta se a pessoa excluir o registro.
    const gravada = /** @type {any} */ (erro)?.details?.baixa_gravada;
    if (gravada?.movimentacao_id) {
      await registrarProgresso?.({
        saida_feita: { movimentacao_id: gravada.movimentacao_id, quantidade: gravada.quantidade ?? p.saida?.quantidade, produto_id: p.saida?.produto_id, local_origem_id: p.saida?.local_origem_id },
      });
      /** @type {any} */ (erro).saidaFeita = { id: gravada.movimentacao_id };
    }
    const orientacao = orientacaoDaRecusa(erro, Boolean(gravada?.movimentacao_id));
    if (orientacao) /** @type {any} */ (erro).mensagemDaFila = orientacao;
    throw erro;
  }
  const movimentacao = resposta?.saida?.movimentacao ?? null;
  // D-PROD-300: o aviso de lote vencido da baixa (o servidor nunca recusa; só avisa).
  const avisos = Array.isArray(resposta?.saida?.avisos) ? resposta.saida.avisos : [];
  // D-PROD-437: com fechamento mandado, o que o servidor fez ('feito' | 'ja_fechado' | 'nenhum').
  const fechamento = /** @type {'nenhum'|'feito'|'ja_fechado'|'falhou'} */ (
    fechamentoAnterior ? (typeof resposta?.fechamento === 'string' ? resposta.fechamento : 'nenhum') : semFechamento ?? 'nenhum'
  );
  return { evento: resposta?.evento, movimentacao, fechamento, avisos };
};

/**
 * "Tentar de novo" de um lançamento recusado porque o cocho mudou
 * (`LANCAMENTO_DESATUALIZADO`: outra pessoa lançou ou cancelou nesse meio
 * tempo). Busca no servidor o último lançamento ATIVO do cocho, liga a ele e
 * refaz o fechamento do período dele (dias até a data de fim deste, sobra
 * inicial dele, a sobra medida por quem lançou — D-PROD-439: `sobra_medida_kg`). O código não muda: a
 * baixa que o app antigo já tenha gravado não se repete. Outra recusa: payload
 * sem mudança.
 * @param {any} p
 * @param {{ ultimoErro: any }} ctx
 */
const reajustarLancamentoDoCocho = async (p, { ultimoErro }) => {
  if (ultimoErro?.codigo !== 'LANCAMENTO_DESATUALIZADO') return p;
  const pontoId = p?.evento?.ponto_suplementacao_id;
  const eventos = (await listEventos()).filter(
    (e) => e && e.ponto_suplementacao_id === pontoId && e.empresa_id === p.evento.empresa_id && e.situacao !== 'cancelado'
  );
  const ordem = (/** @type {any} */ e) => `${String(e.data_lancamento ?? '').slice(0, 10)}|${String(e.createdAt ?? e.created_date ?? '')}`;
  const ultimo = eventos.reduce((/** @type {any} */ a, /** @type {any} */ b) => (!a || ordem(b) > ordem(a) ? b : a), null);
  // D-PROD-443: a devolução prevista era da baixa do anterior que a tela viu; com outro anterior, sai da visão
  // (o servidor decide pela baixa do anterior de verdade).
  const { devolucao_previa: _previa, ...semPrevia } = p ?? {};
  if (!ultimo) return { ...semPrevia, evento_anterior_id: null, fechamento: null };
  const aberto = ultimo.dias_periodo === null || ultimo.dias_periodo === undefined;
  const dataFim = p.fechamento?.dataFim ?? p.evento?.data_lancamento;
  const dias = aberto ? calcularDiasPeriodo(ultimo.data_lancamento, dataFim) : 0;
  return {
    ...(ultimo.id === p.evento_anterior_id ? p : semPrevia),
    evento_anterior_id: ultimo.id,
    fechamento:
      aberto && dias > 0
        ? {
            diasPeriodo: dias,
            sobraInicial: ultimo.sobra_kg || 0,
            // D-PROD-439: a sobra MEDIDA do lançamento novo (o antigo, sem ela, a que veio no fechamento).
            ...sobraDoFechamentoDoLancamento(p),
            compartilhado: p.fechamento?.compartilhado,
            dataFim,
          }
        : null,
  };
};

/**
 * D-PROD-440 — os pastos do cocho no lançamento (`area_ids`, ou `area_id`), sem repetir.
 * @param {any} p payload do lançamento
 * @returns {string[]}
 */
const pastosDoLancamento = (p) => {
  const ev = p?.evento ?? {};
  const lista = [...(Array.isArray(ev.area_ids) ? ev.area_ids : []), ev.area_id];
  return [...new Set(lista.filter((a) => typeof a === 'string' && a))];
};

// D-PROD-437: o payload guardado continua o MESMO (versão 1): o fechamento é montado no envio, a partir de
// `fechamento` + `evento_anterior_id` — os registros já na fila sobem com o fechamento dentro do comando.
registrarTipoDeEnvio({
  tipo: TIPO_LANCAMENTO_COCHO,
  versao: 1,
  offline: true,
  // D-PROD-440: + o rebanho de cada pasto do cocho — o motor ordena o lançamento e a movimentação do gado do mesmo
  // pasto (as passagens do ciclo dependem da ordem dos dois).
  recursos: (p) => [
    `cocho:${p?.evento?.ponto_suplementacao_id ?? ''}`,
    ...(p?.saida?.local_origem_id ? [`estoque:${p.saida.local_origem_id}`] : []),
    ...pastosDoLancamento(p).map((a) => `rebanho:area:${a}`),
  ],
  rotulo: (p) => t("livestock.lancamento3", "Lançamento · {{ponto_nome}}", { ponto_nome: p?.evento?.ponto_nome ?? t("livestock.cocho2", "cocho") }),
  atualiza: ['eventosSuplementacao', 'suplementacaoLote', 'movimentacaoEstoque', 'estoqueLotes'],
  enviar: executarLancamentoDoCocho,
  reajustar: reajustarLancamentoDoCocho,
});

/**
 * O id do lançamento anterior para o payload: do servidor, ou a referência ao
 * que ainda espera envio (o motor troca pelo id real antes de enviar).
 * @param {any} evento
 */
const idOuReferenciaDoEvento = (evento) => {
  if (!evento) return null;
  if (evento._aguardandoEnvio && evento._operationId) return referenciaAoResultado(evento._operationId, 'evento.id');
  return evento.id ?? null;
};

/**
 * Registra o lançamento do cocho (com internet, direto; sem internet, no
 * aparelho, e sobe depois).
 *
 * @param {{ saida: Record<string, unknown>|null, evento: Record<string, any>, lotes: Array<Record<string, unknown>>,
 *   eventoAnterior: any, fechamento: null | { diasPeriodo: number, sobraInicial: number, sobraFinal: number,
 *   sobraInformada: boolean|null, compartilhado?: boolean, dataFim?: string }, localDepositoId?: string|null }} dados
 *   `localDepositoId`: o local do depósito do cocho (D-PROD-443: palpite da devolução da sobra, ver `devolucaoPreviaDoLancamento`)
 * @param {{ operationId: string, rotulo?: string }} opcoes
 * @returns {Promise<{ aguardandoEnvio: boolean, evento: any, fechamento: string, avisos: any[] }>}
 */
/** @param {any} dados */
const payloadDoLancamento = (dados) => ({
  saida: dados.saida ?? null,
  evento: dados.evento,
  lotes: Array.isArray(dados.lotes) ? dados.lotes : [],
  evento_anterior_id: idOuReferenciaDoEvento(dados.eventoAnterior),
  fechamento: dados.eventoAnterior && dados.fechamento ? dados.fechamento : null,
});

/**
 * D-PROD-443 — a devolução da sobra ao depósito, como o APARELHO a prevê para mostrar o estoque com o que espera
 * envio (`estoqueAguardandoEnvioService`). Só visão: fica no registro da fila, FORA do `evento`, e nunca vai ao
 * servidor (`executarLancamentoDoCocho` monta o corpo do comando campo a campo). Quem decide de verdade é o servidor:
 * a devolução entra no local e no produto da BAIXA do lançamento anterior; sem essa baixa, ele só registra.
 *
 * De onde o aparelho tira o local e o produto, sem rede:
 *  1. o anterior ainda espera envio: a baixa dele, que está no aparelho (`_baixaAguardando`); sem baixa → nada;
 *  2. o anterior já está no servidor: o movimento da baixa dele (`movimentacao_estoque_id`) na cópia do mapa;
 *     sem baixa (`movimentacao_estoque_id` vazio) → nada (o servidor só registra);
 *  3. a baixa existe mas não está na cópia: o MELHOR PALPITE — o produto do anterior (`produto_id`) e o local do
 *     depósito do cocho (`localDepositoId`, de onde a baixa sai pela tela). Sem os dois → nada.
 * O servidor também exige a unidade em KG/L; o aparelho não confere (só aproxima a visão).
 * @param {{ evento?: any, eventoAnterior?: any, localDepositoId?: string|null }} dados
 * @returns {Promise<null | { produto_id: string, local_id: string, quantidade: number, data: string|null }>}
 */
export const devolucaoPreviaDoLancamento = async ({ evento, eventoAnterior, localDepositoId = null }) => {
  const quantidade = numeroOuNulo(evento?.sobra_devolvida_estoque_kg);
  if (!eventoAnterior || quantidade === null || !(quantidade > 0)) return null;
  const data = typeof evento?.data_lancamento === 'string' ? evento.data_lancamento.slice(0, 10) : null;
  const previa = (/** @type {unknown} */ produtoId, /** @type {unknown} */ localId) =>
    typeof produtoId === 'string' && produtoId && typeof localId === 'string' && localId
      ? { produto_id: produtoId, local_id: localId, quantidade, data }
      : null;
  if (eventoAnterior._aguardandoEnvio) return previa(eventoAnterior._baixaAguardando?.produto_id, eventoAnterior._baixaAguardando?.local_id);
  const movId = eventoAnterior.movimentacao_estoque_id;
  if (!movId) return null;
  try {
    const movimentos = await getMapaCachedData('movimentacaoEstoque', evento?.empresa_id ?? eventoAnterior.empresa_id);
    const mov = (Array.isArray(movimentos) ? movimentos : []).find((m) => m?.id && String(m.id) === String(movId));
    if (mov) return previa(mov.produto_id, mov.local_estoque_origem);
  } catch {
    // sem a cópia do movimento: o palpite abaixo
  }
  return previa(eventoAnterior.produto_id, localDepositoId);
};

/**
 * O payload guardado, com a devolução prevista (D-PROD-443) só quando há uma — sem ela, o payload é o de sempre.
 * @param {any} dados
 */
const payloadComDevolucaoPrevia = async (dados) => {
  const payload = payloadDoLancamento(dados);
  const devolucao = await devolucaoPreviaDoLancamento(dados);
  return devolucao ? { ...payload, devolucao_previa: devolucao } : payload;
};

export const registrarLancamentoDoCocho = async (dados, { operationId, rotulo }) => {
  const payload = await payloadComDevolucaoPrevia(dados);
  const r = await enviarOuGuardar(TIPO_LANCAMENTO_COCHO, payload, { empresaId: dados.evento?.empresa_id ?? null, operationId, rotulo });
  if (r.estado === 'enviado') {
    const res = /** @type {any} */ (r.resultado) ?? {};
    return { aguardandoEnvio: false, evento: res.evento, fechamento: res.fechamento ?? 'nenhum', avisos: Array.isArray(res.avisos) ? res.avisos : [] };
  }
  return { aguardandoEnvio: true, evento: lancamentoAguardandoComoEvento(payload, r.operationId, new Date().toISOString()), fechamento: 'aguardando', avisos: [] };
};

// ── D-PROD-298: corrigir o lançamento que ainda não subiu ─────────────────

/** @param {string} mensagem */
const naoDaMais = (mensagem) => {
  const erro = new Error(mensagem);
  /** @type {any} */ (erro).code = 'LANCAMENTO_AGUARDANDO_INDISPONIVEL';
  return erro;
};

/**
 * Corrige na fila o lançamento que ainda não subiu (mesma posição, mesmo código).
 * @param {string} operationId
 * @param {Parameters<typeof registrarLancamentoDoCocho>[0]} dados
 * @param {{ rotulo?: string }} [opcoes]
 */
export const alterarLancamentoDoCocho = async (operationId, dados, opcoes = {}) => {
  const payload = await payloadComDevolucaoPrevia(dados);
  const ok = await alterarNaFila(operationId, payload, { rotulo: opcoes.rotulo });
  if (!ok) throw naoDaMais(t("livestock.esteLancamentoJaEstaSubindoOuJa", "Este lançamento já está subindo ou já chegou ao sistema: não dá mais para editar aqui. Se precisar, exclua o lançamento depois que ele aparecer como enviado."));
  return { aguardandoEnvio: true, evento: lancamentoAguardandoComoEvento(payload, operationId, new Date().toISOString()), fechamento: 'aguardando' };
};

/**
 * O que acontece se excluir o lançamento que ainda não subiu: quem depende dele
 * (o próximo lançamento do mesmo cocho, feito sem internet).
 * @param {{ _operationId?: string }} evento
 */
export const dependentesDoLancamentoAguardando = async (evento) =>
  evento?._operationId ? dependentesNaFila(evento._operationId) : [];

/**
 * Exclui o lançamento que ainda não subiu: sai só do aparelho, nada vai ao
 * servidor (a baixa do depósito vai junto, pois ainda não foi feita).
 * @param {{ _operationId?: string }} evento
 */
export const excluirLancamentoAguardando = async (evento) => {
  const opId = String(evento?._operationId ?? '');
  const situacao = await situacaoNaFila(opId);
  if (situacao === 'confirmando') throw naoDaMais(t("livestock.esteLancamentoEstaSendoEnviadoAgoraEspere2", "Este lançamento está sendo enviado agora. Espere confirmar para excluir."));
  if (situacao === 'enviado') throw naoDaMais(t("livestock.esteLancamentoJaChegouAoSistemaAtualize2", "Este lançamento já chegou ao sistema. Atualize a tela e use \"Excluir lançamento\"."));
  // D-PROD-311: recusado depois de a baixa do estoque ter sido feita (app antigo) — a pessoa usa "Tentar de novo" ou
  // exclui em Sincronização, que devolve a baixa ao depósito.
  const registro = situacao ? await registroNaFila(opId) : null;
  if (registro?.progresso?.saida_feita) {
    throw naoDaMais(t("livestock.aBaixaDesteLancamentoJaFoiFeita2", "A baixa deste lançamento já foi feita no estoque. Use \"Tentar de novo\" em Sincronização (ou exclua lá: o estoque volta ao depósito)."));
  }
  // D-PROD-311: só o último lançamento do cocho sai (o seguinte depende deste).
  const dependentes = situacao ? await dependentesNaFila(opId) : [];
  if (dependentes.length) {
    throw naoDaMais(t("livestock.soOUltimoLancamentoDesteCochoPode", "Só o último lançamento deste cocho pode ser excluído. Exclua antes: {{dependentes}}.", { dependentes: dependentes.map((d) => d.rotulo).join('; ') }));
  }
  if (situacao && !(await descartarDaFila(opId))) throw naoDaMais(t("livestock.naoFoiPossivelExcluirEsteLancamentoAgora", "Não foi possível excluir este lançamento agora."));
};

/**
 * O lançamento que ainda não subiu, pronto para o formulário de edição; ou um
 * erro com a frase do motivo (já está subindo, já chegou, a baixa já foi feita).
 * @param {{ _operationId?: string }} evento
 * @returns {Promise<{ operationId: string, payload: any }>}
 */
export const lancamentoAguardandoParaEditar = async (evento) => {
  const registro = await registroNaFila(String(evento?._operationId ?? ''));
  if (!registro) throw naoDaMais(t("livestock.esteLancamentoJaChegouAoSistemaAtualize", "Este lançamento já chegou ao sistema. Atualize a tela."));
  if (!registro.podeAlterar) {
    throw naoDaMais(
      registro.progresso?.saida_feita
        ? t("livestock.aBaixaDesteLancamentoJaFoiFeita", "A baixa deste lançamento já foi feita no estoque: não dá mais para editar. Use \"Tentar de novo\" em Sincronização.")
        : t("livestock.esteLancamentoEstaSendoEnviadoAgoraEspere", "Este lançamento está sendo enviado agora. Espere confirmar.")
    );
  }
  // D-PROD-311: só o último lançamento do cocho se edita (o seguinte foi feito em cima deste).
  const dependentes = await dependentesNaFila(registro.operationId);
  if (dependentes.length) {
    throw naoDaMais(t("livestock.soOUltimoLancamentoDesteCochoPode2", "Só o último lançamento deste cocho pode ser editado. Exclua antes: {{dependentes}}.", { dependentes: dependentes.map((d) => d.rotulo).join('; ') }));
  }
  return { operationId: registro.operationId, payload: registro.payload };
};

