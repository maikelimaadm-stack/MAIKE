// @ts-check
/**
 * D-PROD-440 (cocho, fatia 4) — as PASSAGENS do cocho no banco: a entrada e a saída de gado num pasto com cocho de
 * ciclo aberto abrem e fecham passagens NA MESMA TRANSAÇÃO da movimentação (sem pergunta nenhuma ao peão).
 *
 * Desenho (sem migration): passagem = uma linha de `SuplementacaoLote`, com os campos `passagem_*` em `dados` (só o
 * servidor grava; ver `CAMPOS_RESERVADOS_SUPLEMENTACAO`). As linhas do lançamento são as passagens de ABERTURA; as
 * demais o servidor cria, com `data_lancamento` = a data do CICLO (não a da passagem) e
 * `passagem_aberta_por.tipo` ≠ 'lancamento' — o cancelamento do movimento não as conta como registro posterior.
 *
 * `sincronizarPassagensDoCiclo` reconstrói as passagens do ciclo pela linha do tempo das partidas do rebanho nas
 * posições do pasto do cocho (`reconstruirPassagens`, domínio puro), entre o dia do abastecimento e `ate` (exclusivo;
 * sem ele, sem limite): confere no fim do dia do abastecimento as cabeças das linhas com as do rebanho (a diferença
 * entra/sai naquele dia), aplica cada fato depois dele, grava/atualiza/cancela as linhas e o resumo do evento
 * (`ritmo_trechos`, `saldo_ponto`, `dias_sem_grupo`). Idempotente: sem mudança, nada é gravado. Ciclo que nenhuma
 * movimentação tocou: todo lançamento NOVO nasce com as linhas carimbadas como passagens de abertura (a sincronização
 * chamada pelo próprio lançamento, `origem = { tipo: 'lancamento', id: <ele> }`) e com o resumo no evento; só o ciclo
 * ANTIGO (sem carimbo, sem mudança de cabeças) fica como o app mandou e `passagensDoCiclo` devolve [] para ele.
 * Movimentação no dia do abastecimento: não entra como fato (só os dias DEPOIS dele); a conferência das cabeças no fim
 * daquele dia × as das linhas acerta o que o lançamento não viu — a registrada antes já está nas linhas (diferença 0).
 *
 * Quem entra: esperado/dia por cabeça pela formulação do evento e o peso do grupo na data (`esperadoDoGrupoKgDia`);
 * fator de quem veio de outro grupo no mesmo fato = o do grupo de onde veio (o fator anda com o gado); senão, o do
 * grupo. Troca dentro do mesmo cocho (o fato tira e põe as mesmas cabeças em posições do cocho): fecha sem estimativa.
 *
 * Regra 7 (movimentação com data dentro de um ciclo FECHADO): refaz as passagens e o rateio daquele ciclo
 * (`ratearCicloPelasPassagens`), a relação e o farol, e marca `recalculado_em`/`recalculado_por = 'movimentacao'`; não
 * reaprende o fator, não mexe em estoque nem nas quantidades. Fechado sem `base_ciclo_kg`/`sobra_medida_fechamento_kg`
 * (antigo) → marca `recalculo_indisponivel` e não recalcula.
 *
 * Travas: a movimentação trava área → COCHO → posição (`travarCochosDasAreas` logo depois de `travarAreas`), a mesma
 * chave de `travarCocho`; nunca posição → cocho.
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { travarEscopo } from '../gestao/gestaoComum.js';
import { comoPosicaoPublica, fatorConsumoNum, pesoNaData, travarPosicoes } from '../rebanhoLedger/rebanhoLedgerNucleo.js';
import { gravarFatorConsumo } from '../rebanhoLedger/rebanhoLedgerFatorConsumo.js';
import {
  anotarFatorMisturado,
  fatoComAreas,
  partidasDoPeriodo,
  partidasDosEventos,
  posicoesComPartida,
  saldosNoFimDoDia,
} from '../rebanhoLedger/rebanhoLedgerPassagens.js';
import { agoraDoServidor, diaNoFuso, normalizarFusoIana } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { fatorNaTransferencia } from './contasDoCocho.js';
import {
  FIM_PASSAGEM,
  ORIGEM_MEDICAO,
  baseDoEvento,
  camposDaPassagem,
  diaSeguinte,
  diasEntreDias,
  esperadoDoGrupoKgDia,
  esperadoPorCabecaDaLinha,
  fimDoCiclo,
  medicoesDasLeituras,
  passagemDaLinha,
  reconstruirPassagens,
} from './passagensDoCocho.js';
import { desfazerReajustePor } from './reajusteCocho.js';
import { custoPorAnimalDia } from './fechamentoCustoCocho.js';
import { animalDiasDeConsumo, consumoPorAnimalDia, farolDoCiclo, presencaNoCiclo, ratearCicloPelasPassagens, trechosDeRitmo } from './saldoDoCocho.js';
import { SITUACAO_CANCELADO, compararLancamentos, diaDoLancamento, documentoCancelado, eventosAtivosDoCocho, lerParaAtualizar } from './suplementacaoCocho.js';

/** @typedef {import('./passagensDoCocho.js').Passagem} Passagem */
/** @typedef {{ tipo: 'lancamento'|'evento_rebanho'|'leitura'|string, id: string }} Origem */

const FUSO_PADRAO = 'America/Sao_Paulo';
const DIA = /^\d{4}-\d{2}-\d{2}$/;
/** Quem abre uma passagem pela conferência das cabeças no dia do abastecimento. */
const TIPO_CONFERENCIA = 'conferencia_inicio';
/** Campos do evento que o fechamento pelas passagens / a regra 7 gravam (só o servidor). */
const CAMPO_BASE_CICLO = 'base_ciclo_kg';
const CAMPO_SOBRA_MEDIDA_FECHAMENTO = 'sobra_medida_fechamento_kg';

/** @param {unknown} v */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** @param {unknown} v */
const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** @param {number} v @param {number} casas */
const arred = (v, casas) => Number(v.toFixed(casas));

/** JSON canônico (chaves em ordem): o jsonb reordena as chaves. @param {unknown} v @returns {string} */
const canonico = (v) => {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = /** @type {Record<string, unknown>} */ (v);
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
};

/** `dados` mudaria com estes campos? @param {Record<string, any>} dados @param {Record<string, unknown>} campos */
const mudaria = (dados, campos) => Object.entries(campos).some(([k, v]) => canonico(dados?.[k] ?? null) !== canonico(v ?? null));

/** Documento achatado: `{ id, ...dados }`. @param {any} r */
const achatado = (r) => ({ ...(r?.dados && typeof r.dados === 'object' ? r.dados : {}), id: r?.id });

/** Áreas do cocho no lançamento: `area_ids` ou, sem ela, `area_id`. @param {Record<string, any>} dados @returns {string[]} */
const areasDoEvento = (dados) => {
  const lista = Array.isArray(dados?.area_ids) ? dados.area_ids.filter((/** @type {unknown} */ a) => typeof a === 'string' && a) : [];
  if (lista.length) return [...new Set(/** @type {string[]} */ (lista))].sort();
  const unica = texto(dados?.area_id);
  return unica ? [unica] : [];
};

/**
 * Linha do servidor (passagem criada por ele, não do lançamento)? A do lançamento não tem chave ou tem `l:<id dela>`;
 * as demais (inclusive a parte que saiu de uma linha do lançamento) têm outra chave.
 * @param {{ id: string, dados: any }} linha
 */
const linhaDoServidor = (linha) => {
  const chave = texto(linha?.dados?.passagem_chave);
  return chave !== null && chave !== `l:${linha.id}`;
};

/**
 * Cochos ligados às áreas: pelo cadastro (área vinculada) e pelos lançamentos ativos que citam a área.
 * @param {any} tx @param {string} clienteId @param {string[]} areaIds
 * @returns {Promise<Array<{ id: string, empresa_id: string }>>}
 */
const cochosDasAreas = async (tx, clienteId, areaIds) => {
  const ids = [...new Set(areaIds.filter(Boolean))].sort();
  if (!ids.length) return [];
  const doCadastro = /** @type {Array<{id: string, empresa_id: string}>} */ (await tx.$queryRaw`
    SELECT id, empresa_id FROM "PontoSuplementacao"
     WHERE cliente_id = ${clienteId} AND (area_vinculada_id = ANY(${ids}::text[]) OR area_vinculada_ids && ${ids}::text[])`);
  const dosLancamentos = /** @type {Array<{id: string, empresa_id: string}>} */ (await tx.$queryRaw`
    SELECT DISTINCT dados->>'ponto_suplementacao_id' AS id, empresa_id FROM "SuplementacaoEvento"
     WHERE cliente_id = ${clienteId} AND COALESCE(dados->>'situacao', '') <> ${SITUACAO_CANCELADO}
       AND COALESCE(dados->>'ponto_suplementacao_id', '') <> ''
       AND ((jsonb_typeof(dados->'area_ids') = 'array' AND dados->'area_ids' ?| ${ids}::text[]) OR dados->>'area_id' = ANY(${ids}::text[]))`);
  const m = new Map();
  for (const c of [...doCadastro, ...dosLancamentos]) if (c.id) m.set(`${c.id}\u0000${c.empresa_id}`, { id: c.id, empresa_id: c.empresa_id });
  return [...m.values()].sort((a, b) => a.id.localeCompare(b.id) || a.empresa_id.localeCompare(b.empresa_id));
};

/**
 * Trava (advisory, até o fim da transação) os cochos ligados às áreas, em ordem de id — a MESMA chave de
 * `travarCocho`. Chamar logo depois de `travarAreas` (ordem área → cocho → posição).
 * @param {any} tx @param {string} clienteId @param {string[]} areaIds
 * @returns {Promise<string[]>} os ids dos cochos travados
 */
export const travarCochosDasAreas = async (tx, clienteId, areaIds) => {
  const cochos = await cochosDasAreas(tx, clienteId, areaIds);
  for (const c of cochos) await travarEscopo(tx, `supl-ponto:${clienteId}:${c.empresa_id}:${c.id}`);
  return [...new Set(cochos.map((c) => c.id))];
};

/**
 * Linhas ATIVAS (não canceladas) do evento, em ordem de id.
 * @param {any} tx @param {string} clienteId @param {string} eventoId
 * @returns {Promise<any[]>}
 */
const linhasDoEvento = async (tx, clienteId, eventoId) => /** @type {Promise<any[]>} */ (tx.$queryRaw`
  SELECT id, cliente_id, empresa_id, dados, "createdAt", "updatedAt" FROM "SuplementacaoLote"
   WHERE cliente_id = ${clienteId} AND dados->>'suplementacao_evento_id' = ${eventoId}
     AND COALESCE(dados->>'situacao', '') <> ${SITUACAO_CANCELADO}
   ORDER BY id`);

/**
 * Os lançamentos ATIVOS dos cochos ligados às áreas, por cocho, em ordem.
 * @param {any} tx @param {string} clienteId @param {string[]} areaIds
 * @returns {Promise<Map<string, any[]>>}
 */
const lancamentosPorCocho = async (tx, clienteId, areaIds) => {
  const ids = [...new Set(areaIds.filter(Boolean))].sort();
  /** @type {Map<string, any[]>} */
  const m = new Map();
  if (!ids.length) return m;
  const cochos = await cochosDasAreas(tx, clienteId, ids);
  if (!cochos.length) return m;
  const pontos = [...new Set(cochos.map((c) => c.id))];
  const eventos = /** @type {any[]} */ (await tx.$queryRaw`
    SELECT id, cliente_id, empresa_id, dados, "createdAt", "updatedAt" FROM "SuplementacaoEvento"
     WHERE cliente_id = ${clienteId} AND dados->>'ponto_suplementacao_id' = ANY(${pontos}::text[])
       AND COALESCE(dados->>'situacao', '') <> ${SITUACAO_CANCELADO}`);
  for (const ev of eventos) {
    const chave = `${ev.empresa_id}\u0000${ev.dados?.ponto_suplementacao_id}`;
    if (!m.has(chave)) m.set(chave, []);
    m.get(chave)?.push(ev);
  }
  for (const lista of m.values()) lista.sort(compararLancamentos);
  return m;
};

/** A linha já é passagem (tem `passagem_de`)? @param {any} l */
const temPassagem = (l) => DIA.test(String(l?.dados?.passagem_de ?? ''));

/** O lançamento cita alguma das áreas? @param {any} ev @param {Set<string>} areas */
const citaArea = (ev, areas) => areasDoEvento(ev.dados ?? {}).some((a) => areas.has(a));

/**
 * Os ciclos ABERTOS dos cochos das áreas: o último lançamento ativo de cada cocho, sem `dias_periodo`, que cita
 * alguma das áreas em `area_ids`.
 * @param {any} tx @param {string} clienteId @param {string[]} areaIds
 * @returns {Promise<Array<{ evento: any, linhas: any[] }>>}
 */
export const ciclosAbertosNasAreas = async (tx, clienteId, areaIds) => {
  const areas = new Set(areaIds.filter(Boolean));
  const porCocho = await lancamentosPorCocho(tx, clienteId, [...areas]);
  const r = [];
  for (const lista of porCocho.values()) {
    const ultimo = lista[lista.length - 1];
    if (!ultimo || num(ultimo.dados?.dias_periodo) !== null || !citaArea(ultimo, areas)) continue;
    if (!DIA.test(diaDoLancamento(ultimo.dados?.data_lancamento))) continue;
    r.push({ evento: ultimo, linhas: await linhasDoEvento(tx, clienteId, ultimo.id) });
  }
  return r.sort((a, b) => String(a.evento.id).localeCompare(String(b.evento.id)));
};

/**
 * O ciclo de cada cocho das áreas que contém o dia: [data do lançamento, fechamento) no fechado; a partir da data no
 * aberto (o último). Para a regra 7.
 * @param {any} tx @param {string} clienteId @param {string[]} areaIds @param {string} dia
 * @returns {Promise<Array<{ evento: any, linhas: any[], fechado: boolean }>>}
 */
export const cicloQueContemODia = async (tx, clienteId, areaIds, dia) => {
  const areas = new Set(areaIds.filter(Boolean));
  if (!DIA.test(String(dia ?? ''))) return [];
  const porCocho = await lancamentosPorCocho(tx, clienteId, [...areas]);
  const r = [];
  for (const lista of porCocho.values()) {
    for (let i = 0; i < lista.length; i += 1) {
      const ev = lista[i];
      const inicio = diaDoLancamento(ev.dados?.data_lancamento);
      if (!DIA.test(inicio) || inicio > dia || !citaArea(ev, areas)) continue;
      const fim = fimDoCiclo(ev.dados ?? {});
      const fechado = fim !== null;
      const ultimo = i === lista.length - 1;
      if ((fechado && dia < fim) || (!fechado && ultimo)) {
        r.push({ evento: ev, linhas: await linhasDoEvento(tx, clienteId, ev.id), fechado });
      }
    }
  }
  return r.sort((a, b) => String(a.evento.id).localeCompare(String(b.evento.id)));
};

/**
 * As passagens do ciclo (todas as linhas ativas do evento, normalizadas por `passagemDaLinha`), com o `id` da linha.
 * @param {any} tx @param {string} clienteId @param {string} eventoId
 * @returns {Promise<Passagem[]>}
 */
export const passagensDoCiclo = async (tx, clienteId, eventoId) => {
  const ev = await tx.suplementacaoEvento.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: eventoId } } });
  if (!ev || documentoCancelado(ev.dados)) return [];
  const evento = achatado(ev);
  const linhas = await linhasDoEvento(tx, clienteId, eventoId);
  // Ciclo ANTIGO (aberto antes das passagens, sem carimbo, que nenhuma movimentação tocou): segue o rateio de antes.
  // Todo ciclo novo nasce carimbado (`sincronizarPassagensDoCiclo` no próprio lançamento).
  if (!linhas.some(temPassagem)) return [];
  return linhas.map((l) => passagemDaLinha(achatado(l), evento)).sort((a, b) => a.de.localeCompare(b.de) || a.chave.localeCompare(b.chave));
};

/** "Hoje" no fuso da fazenda. @param {any} tx @param {string} clienteId @param {string} empresaId */
const hojeDaFazenda = async (tx, clienteId, empresaId) => {
  const empresa = await tx.empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: empresaId } }, select: { fuso_horario: true } });
  return diaNoFuso(agoraDoServidor(), normalizarFusoIana(empresa?.fuso_horario) || FUSO_PADRAO);
};

/**
 * A formulação do ciclo (com as regras por categoria de manejo); sem ela, a forma mínima a partir do próprio evento
 * (%PV usado / gramas por cabeça).
 * @param {any} tx @param {string} clienteId @param {string} empresaId @param {Record<string, any>} dados
 */
const formulacaoDoCiclo = async (tx, clienteId, empresaId, dados) => {
  const id = texto(dados?.formulacao_id);
  if (id) {
    const f = await tx.formulacao.findFirst({
      where: { cliente_id: clienteId, empresa_id: empresaId, id },
      select: { base_consumo: true, percentual_pv_padrao: true, consumo_objetivo_g_cab_dia: true, regras: { select: { categoria_manejo_id: true, consome: true, percentual_pv: true, g_cab_dia: true } } },
    });
    if (f) return f;
  }
  const pv = num(dados?.percentual_consumo_pv_usado);
  const g = num(dados?.consumo_esperado_g_cab_dia);
  if (pv === null && g === null) return null;
  return { base_consumo: dados?.base_consumo === 'G_CAB_DIA' ? 'G_CAB_DIA' : 'PV', percentual_pv_padrao: pv, consumo_objetivo_g_cab_dia: g, regras: [] };
};

/**
 * Leituras do cocho que são PONTO MEDIDO, no ciclo (dia > início e < limite): D-PROD-441 (fatia 5) — só as com sobra
 * em kg FORA da tolerância (`leituraEhPontoMedido`; a de dentro não muda o nível; a da fatia 4, sem desvio gravado,
 * continua ponto), a última de cada dia (`medicoesDasLeituras`, domínio puro).
 * @param {any} tx @param {string} clienteId @param {string} pontoId @param {string} inicio @param {string|null} limite
 * @returns {Promise<Array<{ dia: string, kg: number, origem: string }>>}
 */
const leiturasDoCiclo = async (tx, clienteId, pontoId, inicio, limite) => {
  if (!pontoId) return [];
  const leituras = await tx.leituraCocho.findMany({
    where: {
      cliente_id: clienteId,
      ponto_suplementacao_id: pontoId,
      sobra_estimada_kg: { not: null },
      data_leitura: { gt: new Date(`${inicio}T00:00:00.000Z`), ...(limite ? { lt: new Date(`${limite}T00:00:00.000Z`) } : {}) },
    },
    orderBy: [{ data_leitura: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { data_leitura: true, sobra_estimada_kg: true, desvio_percentual: true },
  });
  return medicoesDasLeituras(leituras.map((/** @type {any} */ l) => ({
    dia: l.data_leitura.toISOString().slice(0, 10),
    sobra_estimada_kg: num(l.sobra_estimada_kg),
    desvio_percentual: num(l.desvio_percentual),
  })));
};

/**
 * Reconstrói (sem gravar) as passagens do ciclo do evento até `ate`.
 * @param {any} tx @param {string} clienteId @param {any} ev o evento (registro do banco)
 * @param {string|null} ate
 */
const reconstruirDoBanco = async (tx, clienteId, ev, ate) => {
  const dados = ev.dados ?? {};
  const inicio = diaDoLancamento(dados.data_lancamento);
  const fimCiclo = fimDoCiclo(dados);
  const limite = texto(ate) ?? fimCiclo;
  const areaIds = areasDoEvento(dados);
  const linhas = await linhasDoEvento(tx, clienteId, ev.id);
  const doLancamento = linhas.filter((l) => !linhaDoServidor(l));
  const doServidor = linhas.filter((l) => linhaDoServidor(l));
  const evento = achatado(ev);

  const idsDasLinhas = doLancamento.map((l) => texto(l.dados?.posicao_id) ?? texto(l.dados?.lote_id)).filter((id) => id !== null);
  const posicoes = await tx.posicaoRebanho.findMany({
    where: { cliente_id: clienteId, empresa_id: ev.empresa_id, OR: [{ area_id: { in: areaIds } }, { id: { in: /** @type {string[]} */ (idsDasLinhas) } }] },
    orderBy: { id: 'asc' },
  });
  const porId = new Map(posicoes.map((p) => [p.id, p]));
  // Só posições da linha do tempo (com alguma partida): linha antiga que cita outra coisa fica como foi lançada.
  const conhecidas = await posicoesComPartida(tx, clienteId, posicoes.map((p) => p.id));
  const ids = posicoes.map((p) => p.id).filter((id) => conhecidas.has(id));

  const formulacao = await formulacaoDoCiclo(tx, clienteId, ev.empresa_id, dados);
  /** @type {Record<string, number|null>} */
  const fatores = Object.fromEntries(posicoes.map((p) => [p.id, fatorConsumoNum(p.fator_consumo)]));
  /** @type {Record<string, number|null>} */
  const esperados = {};
  /** Esperado/dia por cabeça de quem entra na posição no dia (formulação + peso do grupo na data). */
  const esperadoDe = async (/** @type {string} */ posicaoId, /** @type {string} */ dia) => {
    const chave = `${posicaoId}@${dia}`;
    if (Object.prototype.hasOwnProperty.call(esperados, chave)) return;
    const p = porId.get(posicaoId);
    const peso = p ? await pesoNaData(tx, clienteId, posicaoId, dia) : undefined;
    let porCabeca = esperadoDoGrupoKgDia({ formulacao, categoriaManejoId: p?.categoria_manejo_id ?? null, cabecas: 1, pesoKg: peso ?? null }).porCabecaKg;
    if (porCabeca === null) {
      // Sem formulação/peso: o esperado por cabeça que o lançamento gravou para o grupo.
      const daLinha = doLancamento.find((l) => (texto(l.dados?.posicao_id) ?? texto(l.dados?.lote_id)) === posicaoId);
      porCabeca = daLinha ? esperadoPorCabecaDaLinha(daLinha.dados) : null;
    }
    esperados[chave] = porCabeca;
  };

  /** @type {import('./passagensDoCocho.js').Mudanca[]} */
  const mudancas = [];
  // 1. Conferência no fim do dia do abastecimento: as cabeças das linhas × as do rebanho.
  const saldosIni = await saldosNoFimDoDia(tx, clienteId, ids, inicio);
  // Linha do lançamento SEM `cabecas_na_area` (payload antigo): as cabeças são as do rebanho no fim do dia do
  // abastecimento (a primeira linha da posição) — não abre uma segunda passagem pela conferência.
  const conhecidasIds = new Set(ids);
  /** @type {Map<string, number>} */
  const informadas = new Map();
  for (const l of doLancamento) {
    const id = texto(l.dados?.posicao_id) ?? texto(l.dados?.lote_id);
    const cab = num(l.dados?.cabecas_na_area);
    if (id && cab !== null) informadas.set(id, (informadas.get(id) ?? 0) + Math.round(Math.max(0, cab)));
  }
  const comCabecas = new Set();
  const abertura = doLancamento.map((l) => {
    const plano = achatado(l);
    const id = texto(plano.posicao_id) ?? texto(plano.lote_id);
    if (id && conhecidasIds.has(id) && num(plano.cabecas_na_area) === null && !comCabecas.has(id)) {
      comCabecas.add(id);
      return { ...plano, cabecas_na_area: Math.max(0, (saldosIni.get(id) ?? 0) - (informadas.get(id) ?? 0)) };
    }
    return plano;
  });
  /** @type {Map<string, number>} */
  const nasLinhas = new Map();
  for (const l of abertura) {
    const id = texto(l.posicao_id) ?? texto(l.lote_id);
    if (id) nasLinhas.set(id, (nasLinhas.get(id) ?? 0) + Math.round(Math.max(0, num(l.cabecas_na_area) ?? 0)));
  }
  const areasSet = new Set(areaIds);
  for (const id of ids) {
    const p = porId.get(id);
    if (!p || (!areasSet.has(p.area_id) && !nasLinhas.has(id))) continue;
    const delta = (saldosIni.get(id) ?? 0) - (nasLinhas.get(id) ?? 0);
    if (!delta) continue;
    if (delta > 0) await esperadoDe(id, inicio);
    mudancas.push({ dia: inicio, posicao_id: id, delta, troca: false, por: { tipo: TIPO_CONFERENCIA, id: ev.id } });
  }
  // 2. Os fatos depois do dia do abastecimento (e antes do limite), na ordem da linha do tempo.
  const partidas = await partidasDoPeriodo(tx, clienteId, ids, { depoisDe: inicio, antesDe: limite });
  const eventoIds = [...new Set(partidas.map((x) => x.evento_id))];
  const todas = await partidasDosEventos(tx, clienteId, eventoIds);
  const fontesIds = [...new Set(todas.filter((x) => x.delta < 0).map((x) => x.posicao_id))];
  const fontes = new Map((await tx.posicaoRebanho.findMany({ where: { cliente_id: clienteId, id: { in: fontesIds } }, select: { id: true, fator_consumo: true } }))
    .map((p) => [p.id, fatorConsumoNum(p.fator_consumo)]));
  const doCocho = new Set(ids);
  for (const eventoId of eventoIds) {
    const doFato = partidas.filter((x) => x.evento_id === eventoId);
    const dia = doFato[0].dia;
    /** @type {Map<string, number>} */
    const liquido = new Map();
    for (const x of doFato) liquido.set(x.posicao_id, (liquido.get(x.posicao_id) ?? 0) + x.delta);
    const saem = [...liquido.values()].filter((d) => d < 0).reduce((t, d) => t + d, 0);
    const entram = [...liquido.values()].filter((d) => d > 0).reduce((t, d) => t + d, 0);
    const troca = saem < 0 && entram > 0 && saem + entram === 0;
    const doEvento = todas.filter((x) => x.evento_id === eventoId);
    for (const [posicaoId, delta] of [...liquido.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (!delta) continue;
      /** @type {import('./passagensDoCocho.js').Mudanca} */
      const m = { dia, posicao_id: posicaoId, delta, troca, por: { tipo: 'evento_rebanho', id: eventoId } };
      if (delta > 0) {
        await esperadoDe(posicaoId, dia);
        // De onde veio (mesma origem, saindo de outra posição no mesmo fato): o fator anda com o gado.
        const origens = new Set(doEvento.filter((x) => x.posicao_id === posicaoId && x.delta > 0).map((x) => x.origem_id));
        const saida = doEvento
          .filter((x) => x.delta < 0 && origens.has(x.origem_id) && x.posicao_id !== posicaoId)
          .sort((a, b) => a.delta - b.delta || a.posicao_id.localeCompare(b.posicao_id))[0];
        if (saida) {
          const f = doCocho.has(saida.posicao_id) ? fatores[saida.posicao_id] ?? null : fontes.get(saida.posicao_id) ?? null;
          if (f !== null) m.fator = f;
        }
      }
      mudancas.push(m);
    }
  }

  const base = baseDoEvento(evento);
  const pontoId = texto(dados.ponto_suplementacao_id);
  const leituras = await leiturasDoCiclo(tx, clienteId, pontoId ?? '', inicio, limite);
  const medicoes = [...(base === null ? [] : [{ dia: inicio, kg: base, origem: ORIGEM_MEDICAO.abastecimento }]), ...leituras];
  const anteriores = linhas.map((l) => passagemDaLinha(achatado(l), evento));
  const { passagens } = reconstruirPassagens({
    inicio, fim: limite, linhasDoLancamento: abertura, mudancas, esperados, fatores, medicoes, anteriores,
  });

  // Custo do consumo estimado: o custo do ciclo. Ciclo FECHADO: quem ficou até o fim fecha com o ciclo.
  const custoKg = num(dados.custo_unitario_kg);
  const porChave = new Map(anteriores.map((a) => [a.chave, a]));
  for (const p of passagens) {
    const a = porChave.get(p.chave);
    if (fimCiclo !== null && p.ate === null) {
      p.ate = fimCiclo;
      p.fim = FIM_PASSAGEM.fechamento_ciclo;
      p.fechadaPor = a?.fechadaPor ?? (texto(dados.fechado_por_evento_id) ? { tipo: 'lancamento', id: /** @type {string} */ (texto(dados.fechado_por_evento_id)) } : null);
      p.consumoKg = a && a.de === p.de && a.ate === p.ate && a.cabecas === p.cabecas ? a.consumoKg : null;
    }
    if (p.estimada && p.consumoKg !== null) p.custoKgTotal = custoKg !== null && custoKg >= 0 ? arred(p.consumoKg * custoKg, 4) : null;
    else if (a && a.consumoKg === p.consumoKg && p.consumoKg !== null) p.custoKgTotal = a.custoKgTotal;
    else p.custoKgTotal = null;
  }
  // Sem mudança de cabeças e nenhuma linha carimbada: ciclo ANTIGO intocado (o novo é carimbado no próprio lançamento).
  const comoLancado = !mudancas.length && !doServidor.length && !linhas.some(temPassagem);
  return { dados, inicio, limite, fimCiclo, linhas, doServidor, passagens, porId, base, leituras, comoLancado };
};

/**
 * Sincroniza as passagens do ciclo do `evento` (registro de `SuplementacaoEvento`) com a linha do tempo do rebanho:
 * grava as linhas novas, atualiza as que mudaram, cancela as do servidor que não existem mais e grava o resumo do
 * evento (`ritmo_trechos`, `saldo_ponto`, `dias_sem_grupo`). `ate` (AAAA-MM-DD, exclusivo): fatos nesse dia ou depois
 * ficam para o ciclo seguinte. Idempotente. Quem chama segura a trava do cocho.
 * @param {any} tx
 * @param {any} contexto
 * @param {{ evento: any, ate?: string|null, origem: Origem }} p
 * @returns {Promise<{ passagens: Passagem[], mudou: boolean }>}
 */
export const sincronizarPassagensDoCiclo = async (tx, contexto, { evento, ate = null, origem }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;
  const ev = evento?.id ? await lerParaAtualizar(tx, 'SuplementacaoEvento', clienteId, String(evento.id)) : null;
  if (!ev || documentoCancelado(ev.dados) || !DIA.test(diaDoLancamento(ev.dados?.data_lancamento))) return { passagens: [], mudou: false };
  const r = await reconstruirDoBanco(tx, clienteId, ev, ate);
  // O próprio lançamento (origem = ele mesmo) carimba as linhas como passagens de abertura e grava o resumo, mesmo sem
  // movimentação. Ciclo ANTIGO (sem carimbo) que nenhuma movimentação tocou fica como o app mandou.
  const nascendo = origem?.tipo === 'lancamento' && String(origem?.id ?? '') === String(ev.id);
  if (r.comoLancado && !nascendo) return { passagens: [], mudou: false };
  const gravado = await gravarPassagens(tx, contexto, ev, r, origem);
  const resumo = await resumoDoEvento(tx, clienteId, ev, r);
  const mudouEvento = mudaria(ev.dados ?? {}, resumo);
  if (mudouEvento) {
    await tx.suplementacaoEvento.update({ where: { cliente_id_id: { cliente_id: clienteId, id: ev.id } }, data: { dados: { ...(ev.dados ?? {}), ...resumo } } });
  }
  const mudou = gravado.mudou || mudouEvento;
  if (mudou) {
    await registrarEvento(contexto, {
      acao: 'update',
      entidade: 'SuplementacaoEvento',
      entidadeId: ev.id,
      dadosNovos: { comando: 'sincronizar_passagens', origem: origem ?? null, passagens: r.passagens.length, ...gravado.contagem, ...resumo },
    }, tx);
  }
  return { passagens: r.passagens, mudou };
};

/**
 * Grava as passagens: linha existente (pela chave) atualizada se mudou; nova criada; do servidor sem passagem
 * cancelada (nunca apagada: a sincronização do aparelho vê o cancelamento).
 * @param {any} tx @param {any} contexto @param {any} ev
 * @param {Awaited<ReturnType<typeof reconstruirDoBanco>>} r
 * @param {Origem} origem
 */
const gravarPassagens = async (tx, contexto, ev, r, origem) => {
  const clienteId = exigirAuthContext(contexto?.auth).clienteId;
  /** @type {Map<string, any>} */
  const porChave = new Map();
  for (const l of r.linhas) {
    const chave = linhaDoServidor(l) ? texto(l.dados.passagem_chave) : `l:${l.id}`;
    if (chave && !porChave.has(chave)) porChave.set(chave, l);
  }
  const usadas = new Set();
  const contagem = { criadas: 0, atualizadas: 0, canceladas: 0 };
  for (const p of r.passagens) {
    const linha = porChave.get(p.chave);
    const campos = camposDaPassagem(p);
    // Linha do servidor: as colunas de leitura de sempre acompanham a passagem (cabeças, esperado, fator). A do
    // lançamento guarda o que o lançamento gravou (é dela que a reconstrução parte).
    const espelho = p.daAbertura ? {} : {
      cabecas_na_area: p.cabecas,
      peso_consumo_lote: p.cabecas,
      consumo_esperado_pv_lote_kg: p.esperadoKgDia,
      fator_consumo: p.fator,
    };
    if (linha) {
      usadas.add(linha.id);
      p.id = linha.id;
      const novos = { ...campos, ...espelho };
      if (mudaria(linha.dados ?? {}, novos)) {
        await tx.suplementacaoLote.update({ where: { cliente_id_id: { cliente_id: clienteId, id: linha.id } }, data: { dados: { ...(linha.dados ?? {}), ...novos } } });
        contagem.atualizadas += 1;
      }
      continue;
    }
    const pos = p.posicaoId ? r.porId.get(p.posicaoId) : null;
    const criada = await tx.suplementacaoLote.create({
      data: {
        cliente_id: clienteId,
        empresa_id: ev.empresa_id,
        dados: {
          suplementacao_evento_id: ev.id,
          posicao_id: p.posicaoId,
          lote_id: p.posicaoId,
          lote_nome: pos?.nome ?? null,
          categoria: pos?.categoria ?? null,
          // A data do CICLO (não a da passagem): o cancelamento do movimento não a conta como registro posterior.
          data_lancamento: r.dados.data_lancamento ?? null,
          produto: r.dados.produto ?? null,
          ...espelho,
          ...campos,
        },
      },
    });
    p.id = criada.id;
    usadas.add(criada.id);
    contagem.criadas += 1;
  }
  const agora = new Date().toISOString();
  for (const l of r.doServidor) {
    if (usadas.has(l.id)) continue;
    await tx.suplementacaoLote.update({
      where: { cliente_id_id: { cliente_id: clienteId, id: l.id } },
      data: { dados: { ...(l.dados ?? {}), situacao: SITUACAO_CANCELADO, cancelamento: { em: agora, motivo: 'passagem_refeita', origem: origem ?? null } } },
    });
    contagem.canceladas += 1;
  }
  return { mudou: contagem.criadas + contagem.atualizadas + contagem.canceladas > 0, contagem };
};

/**
 * Resumo do ciclo no evento: os trechos de ritmo, o último ponto medido (D-PROD-441: a última leitura FORA da
 * tolerância — `r.leituras` só tem essas) ou a base, e os dias sem gado.
 * @param {any} tx @param {string} clienteId @param {any} ev
 * @param {Awaited<ReturnType<typeof reconstruirDoBanco>>} r
 */
const resumoDoEvento = async (tx, clienteId, ev, r) => {
  const hoje = await hojeDaFazenda(tx, clienteId, ev.empresa_id);
  const amanha = /** @type {string} */ (diaSeguinte(hoje));
  const fimResumo = r.limite ?? (amanha > r.inicio ? amanha : diaSeguinte(r.inicio));
  const trechos = trechosDeRitmo({ passagens: r.passagens, inicio: r.inicio, fim: r.limite }).map((t) => ({ de: t.de, ritmo_kg_dia: t.ritmoKgDia }));
  const presenca = presencaNoCiclo({ passagens: r.passagens, inicio: r.inicio, fim: /** @type {string} */ (fimResumo) });
  const ultima = r.leituras.length ? r.leituras[r.leituras.length - 1] : null;
  const saldoPonto = ultima
    ? { dia: ultima.dia, kg: arred(ultima.kg, 4), origem: ORIGEM_MEDICAO.leitura }
    : r.base === null ? null : { dia: r.inicio, kg: r.base, origem: ORIGEM_MEDICAO.abastecimento };
  return { ritmo_trechos: trechos, saldo_ponto: saldoPonto, dias_sem_grupo: presenca.diasSemGrupo };
};

/**
 * O g/cab/dia, o %PV e o custo por cabeça/dia do ciclo pelo animal-dia das passagens (o gado que entrou ou saiu no meio
 * conta só os dias em que esteve no pasto), a MESMA conta do app (`calcularFechamentoConsumo`). Só refaz o que o
 * fechamento `d` traz: o peso médio do período e o custo total vêm dele. {} = sem animal-dia (fica o que o app mandou).
 * @param {any} tx @param {string} clienteId
 * @param {{ evento: any, d: Record<string, any>, rateio: ReturnType<typeof ratearCicloPelasPassagens> }} p
 *   `evento`: o registro do ciclo; `d`: os dados dele com o fechamento, a base e a sobra medida
 * @returns {Promise<Record<string, unknown>>}
 */
export const metricasPorAnimalDia = async (tx, clienteId, { evento, d, rateio }) => {
  const animalDias = animalDiasDeConsumo({ rateio, evento: d });
  if (animalDias === null) return {};
  const consumo = consumoPorAnimalDia({ consumoKg: rateio.consumoCicloKg, animalDias, pesoMedioKg: d.peso_medio_periodo_kg });
  /** @type {Record<string, unknown>} */
  const campos = { animal_dias_periodo: animalDias };
  if (d.consumo_g_cab_dia !== undefined) campos.consumo_g_cab_dia = consumo.consumo_g_cab_dia;
  if (d.consumo_real_pv_percentual !== undefined && consumo.consumo_real_pv_percentual !== null) campos.consumo_real_pv_percentual = consumo.consumo_real_pv_percentual;
  // O app já dividiu pelo mesmo animal-dia: o custo dele é o certo.
  if (num(d.custo_total_periodo) !== null && num(d.animal_dias_periodo) !== animalDias) {
    const ponto = texto(d.ponto_suplementacao_id);
    const doCocho = ponto ? await eventosAtivosDoCocho(tx, clienteId, evento.empresa_id, ponto) : [];
    // O fechamento de que este ciclo herdou a sobra: o fechado mais recente antes dele.
    const anterior = doCocho.filter((e) => e.id !== evento.id && num(e.dados?.dias_periodo) !== null && compararLancamentos(e, evento) < 0).pop() ?? null;
    campos.custo_cab_dia = custoPorAnimalDia({ d, anterior: anterior?.dados ?? null, animalDias });
  }
  return campos;
};

/**
 * Regra 7 — refaz as passagens e o rateio de um ciclo FECHADO (movimentação lançada atrasada, ou cancelada, com data
 * dentro dele): relação, farol, dias de consumo, g/cab/dia, %PV, custo por cabeça/dia e o rateio das linhas;
 * marca `recalculado_em`/`recalculado_por`. Não reaprende o fator; não mexe em estoque nem nas quantidades. Sem a base ou a sobra medida gravadas (fechado antigo)
 * → marca `recalculo_indisponivel` e não recalcula.
 * @param {any} tx @param {any} contexto @param {{ evento: any, origem: Origem }} p
 * @returns {Promise<{ recalculado: boolean, motivo?: string }>}
 */
export const recalcularCicloFechado = async (tx, contexto, { evento, origem }) => {
  const clienteId = exigirAuthContext(contexto?.auth).clienteId;
  const ev = await lerParaAtualizar(tx, 'SuplementacaoEvento', clienteId, String(evento.id));
  if (!ev || documentoCancelado(ev.dados)) return { recalculado: false, motivo: 'cancelado' };
  const dados = ev.dados ?? {};
  const inicio = diaDoLancamento(dados.data_lancamento);
  const fim = fimDoCiclo(dados);
  if (!DIA.test(inicio) || fim === null) return { recalculado: false, motivo: 'aberto' };
  const base = num(dados[CAMPO_BASE_CICLO]);
  const sobraMedida = num(dados[CAMPO_SOBRA_MEDIDA_FECHAMENTO]);
  if (base === null || sobraMedida === null) {
    if (dados.recalculo_indisponivel !== true) {
      await tx.suplementacaoEvento.update({ where: { cliente_id_id: { cliente_id: clienteId, id: ev.id } }, data: { dados: { ...dados, recalculo_indisponivel: true } } });
    }
    return { recalculado: false, motivo: 'recalculo_indisponivel' };
  }
  const sinc = await sincronizarPassagensDoCiclo(tx, contexto, { evento: ev, ate: fim, origem });
  const proximoId = texto(dados.fechado_por_evento_id);
  const proximo = proximoId ? await tx.suplementacaoEvento.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: proximoId } }, select: { dados: true } }) : null;
  const vazioDias = Math.max(0, num(/** @type {any} */ (proximo?.dados)?.vazio_dias) ?? 0);
  const passagens = await passagensDoCiclo(tx, clienteId, ev.id);
  if (!passagens.length) return { recalculado: false, motivo: 'sem_passagens' };
  const rateio = ratearCicloPelasPassagens({ baseKg: base, sobraMedidaKg: sobraMedida, passagens, inicio, fim, vazioDias });
  const diasPeriodo = /** @type {number} */ (diasEntreDias(inicio, fim));
  const custoKg = num(dados.custo_unitario_kg);
  const temCusto = custoKg !== null && custoKg >= 0;
  const porId = new Map(passagens.map((p) => [String(p.id), p]));
  let linhasMudaram = false;
  for (const l of rateio.linhas) {
    if (!l.passagemId) continue;
    const p = porId.get(l.passagemId);
    const linha = await lerParaAtualizar(tx, 'SuplementacaoLote', clienteId, l.passagemId);
    if (!p || !linha || documentoCancelado(linha.dados)) continue;
    /** @type {Record<string, unknown>} */
    const campos = {
      dias_periodo: diasPeriodo,
      consumo_por_cabeca_dia_kg: l.porCabecaDiaKg ?? 0,
      consumo_total_lote_periodo_kg: l.consumoKg,
      percentual_consumo_lote: l.percentual,
      animal_dias_periodo: l.cabecas * l.dias,
      dias_ativos_periodo: l.dias,
    };
    if (!l.estimada) {
      campos.passagem_consumo_kg = l.consumoKg;
      campos.passagem_custo_kg_total = temCusto ? arred(l.consumoKg * /** @type {number} */ (custoKg), 4) : null;
    }
    if (mudaria(linha.dados ?? {}, campos)) {
      await tx.suplementacaoLote.update({ where: { cliente_id_id: { cliente_id: clienteId, id: linha.id } }, data: { dados: { ...(linha.dados ?? {}), ...campos } } });
      linhasMudaram = true;
    }
  }
  const atual = await lerParaAtualizar(tx, 'SuplementacaoEvento', clienteId, ev.id);
  const dadosAtuais = atual?.dados ?? dados;
  const compartilhado = dadosAtuais.farol_consumo_motivo === 'cocho_compartilhado';
  // Sem esperado nas passagens, a relação e o farol que o fechamento gravou ficam (como no fechamento).
  const semEsperado = rateio.esperadoPeriodoKg === null;
  /** @type {Record<string, unknown>} */
  const patch = {
    dias_consumo: rateio.diasConsumo,
    consumo_diario_grupo_kg: rateio.consumoCicloKg / rateio.diasConsumo,
    ...(semEsperado ? {} : { consumo_relacao_esperado: rateio.relacao }),
    ...(compartilhado || semEsperado ? {} : {
      farol_consumo: farolDoCiclo(rateio.relacao, dadosAtuais.faixa_tolerancia_aplicada),
      farol_consumo_motivo: rateio.relacao === null ? 'sem_esperado' : null,
    }),
  };
  const mudou = sinc.mudou || linhasMudaram || mudaria(dadosAtuais, patch);
  if (!mudou) return { recalculado: false, motivo: 'sem_mudanca' };
  Object.assign(patch, await metricasPorAnimalDia(tx, clienteId, { evento: ev, d: { ...dadosAtuais, ...patch }, rateio }));
  const marca = { ...patch, recalculado_em: new Date().toISOString(), recalculado_por: 'movimentacao' };
  await tx.suplementacaoEvento.update({ where: { cliente_id_id: { cliente_id: clienteId, id: ev.id } }, data: { dados: { ...dadosAtuais, ...marca } } });
  await registrarEvento(contexto, {
    acao: 'update',
    entidade: 'SuplementacaoEvento',
    entidadeId: ev.id,
    dadosAnteriores: { consumo_relacao_esperado: dados.consumo_relacao_esperado ?? null, dias_consumo: dados.dias_consumo ?? null, farol_consumo: dados.farol_consumo ?? null, consumo_g_cab_dia: dados.consumo_g_cab_dia ?? null, consumo_real_pv_percentual: dados.consumo_real_pv_percentual ?? null, custo_cab_dia: dados.custo_cab_dia ?? null },
    dadosNovos: { comando: 'recalcular_ciclo_por_movimentacao', origem: origem ?? null, ...marca },
  }, tx);
  return { recalculado: true };
};

/**
 * Depois de uma movimentação (na mesma transação, com os cochos das áreas já travados): sincroniza as passagens dos
 * ciclos ABERTOS dos cochos das áreas tocadas e, para cada dia do fato que cai num ciclo FECHADO, refaz aquele ciclo
 * (regra 7). Área sem cocho ou cocho sem ciclo: nada muda.
 * @param {any} tx @param {any} contexto
 * @param {{ areaIds: string[], dias: string[], origem: Origem }} p
 */
export const sincronizarCochosDasAreas = async (tx, contexto, { areaIds, dias, origem }) => {
  const clienteId = exigirAuthContext(contexto?.auth).clienteId;
  const areas = [...new Set(areaIds.filter(Boolean))].sort();
  if (!areas.length) return { abertos: 0, recalculados: 0 };
  const feitos = new Set();
  let recalculados = 0;
  for (const dia of [...new Set(dias.filter((d) => DIA.test(String(d ?? ''))))].sort()) {
    for (const c of await cicloQueContemODia(tx, clienteId, areas, dia)) {
      if (!c.fechado || feitos.has(c.evento.id)) continue;
      feitos.add(c.evento.id);
      const r = await recalcularCicloFechado(tx, contexto, { evento: c.evento, origem });
      if (r.recalculado) recalculados += 1;
    }
  }
  const abertos = await ciclosAbertosNasAreas(tx, clienteId, areas);
  for (const c of abertos) await sincronizarPassagensDoCiclo(tx, contexto, { evento: c.evento, origem });
  return { abertos: abertos.length, recalculados };
};

/**
 * Mistura de fator na transferência (fatia 2): o grupo de DESTINO fica com a média dos fatores ponderada pelas cabeças
 * (`fatorNaTransferencia`); a origem mantém o seu. Fator nulo = 1,00 e "ainda não aprendeu": sem nenhum fator
 * aprendido (destino vazio ou sem fator, e quem chega sem fator) o destino fica sem fator. Grava pela única escrita do
 * fator (`rebanhoLedgerFatorConsumo.js`), audita e anota no fato (`fatores_misturados`) para o cancelamento desfazer.
 * Quem chama segura a trava da posição de destino.
 * @param {any} tx @param {any} contexto
 * @param {{ posicaoDestinoId: string, cabecasDestinoAntes: number, fatorDestino: number|null, cabecasChegando: number,
 *   fatorChegando: number|null, eventoRebanhoId: string }} p
 * @returns {Promise<{ posicao_id: string, antes: number|null, depois: number|null } | null>} null = nada mudou
 */
const misturarFatorNaTransferencia = async (tx, contexto, { posicaoDestinoId, cabecasDestinoAntes, fatorDestino, cabecasChegando, fatorChegando, eventoRebanhoId }) => {
  const clienteId = exigirAuthContext(contexto?.auth).clienteId;
  const cabDestino = Math.max(0, num(cabecasDestinoAntes) ?? 0);
  const cabChegando = Math.max(0, num(cabecasChegando) ?? 0);
  if (!(cabChegando > 0)) return null;
  const fDestino = num(fatorDestino);
  const fChegando = num(fatorChegando);
  const semFator = fChegando === null && (!(cabDestino > 0) || fDestino === null);
  const depois = semFator ? null : fatorNaTransferencia({ destino: { cabecas: cabDestino, fator: fDestino }, chegando: { cabecas: cabChegando, fator: fChegando } });
  const posicoes = await travarPosicoes(tx, clienteId, [posicaoDestinoId]);
  const atual = posicoes.get(posicaoDestinoId);
  if (!atual) return null;
  const antes = fatorConsumoNum(atual.fator_consumo);
  if (antes === depois || (antes !== null && depois !== null && Math.abs(antes - depois) < 1e-9)) return null;
  const gravada = await gravarFatorConsumo(tx, clienteId, posicaoDestinoId, depois);
  await registrarEvento(contexto, {
    acao: 'update',
    entidade: 'PosicaoRebanho',
    entidadeId: posicaoDestinoId,
    dadosAnteriores: comoPosicaoPublica(atual),
    dadosNovos: { ...comoPosicaoPublica(gravada), comando: 'misturar_fator_consumo', evento_rebanho_id: eventoRebanhoId },
  }, tx);
  const item = { posicao_id: posicaoDestinoId, antes, depois };
  await anotarFatorMisturado(tx, clienteId, eventoRebanhoId, item);
  return item;
};

/** Fator de consumo do grupo (null = ainda não aprendeu). @param {any} p */
const fatorDoGrupo = (p) => (p?.fator_consumo === null || p?.fator_consumo === undefined ? null : Number(Number(p.fator_consumo).toFixed(4)));

/**
 * O fator anda com o gado em todo fato que passa cabeças de um grupo para outro (transferência, lote, categoria e
 * identificador): par a par, o grupo de destino fica com a média pelas cabeças (as que já tinha + as que chegaram antes
 * no mesmo fato). Chamar depois da última gravação de `dados` do fato (a anotação fica nele, para o cancelamento
 * desfazer) e antes de sincronizar os cochos.
 * @param {any} tx @param {any} contexto
 * @param {{ pares: Array<{ fonteId: string, destinoId: string, quantidade: number }>, antes: Map<string, any>, eventoId: string }} p
 *   `antes`: as posições como estavam antes do fato
 */
export const misturarFatoresDoFato = async (tx, contexto, { pares, antes, eventoId }) => {
  /** @type {Map<string, { cabecas: number, fator: number|null }>} */
  const estado = new Map();
  for (const { fonteId, destinoId, quantidade } of pares) {
    const fonte = antes.get(fonteId);
    if (!destinoId || !fonte) continue;
    const d = antes.get(destinoId);
    const atual = estado.get(destinoId) ?? { cabecas: Math.max(0, Number(d?.quantidade_cabecas ?? 0)), fator: fatorDoGrupo(d) };
    const item = await misturarFatorNaTransferencia(tx, contexto, {
      posicaoDestinoId: destinoId,
      cabecasDestinoAntes: atual.cabecas,
      fatorDestino: atual.fator,
      cabecasChegando: quantidade,
      fatorChegando: fatorDoGrupo(fonte),
      eventoRebanhoId: eventoId,
    });
    estado.set(destinoId, { cabecas: atual.cabecas + quantidade, fator: item ? item.depois : atual.fator });
  }
};

/**
 * Desfaz a mistura de fator anotada no fato: cada grupo volta ao `antes` se o fator atual ainda é o `depois` (senão
 * alguém aprendeu ou misturou depois e o fator fica).
 * @param {any} tx @param {any} contexto @param {any} evento o EventoRebanho
 * @returns {Promise<Array<{ posicao_id: string, de: number|null, para: number|null }>>}
 */
const desfazerMisturaDeFator = async (tx, contexto, evento) => {
  const clienteId = exigirAuthContext(contexto?.auth).clienteId;
  const lista = Array.isArray(evento?.dados?.fatores_misturados) ? evento.dados.fatores_misturados : [];
  const validos = lista.filter((/** @type {any} */ f) => f && typeof f.posicao_id === 'string' && f.posicao_id);
  if (!validos.length) return [];
  const posicoes = await travarPosicoes(tx, clienteId, validos.map((/** @type {any} */ f) => f.posicao_id));
  const desfeitos = [];
  for (const f of [...validos].sort((a, b) => a.posicao_id.localeCompare(b.posicao_id))) {
    const p = posicoes.get(f.posicao_id);
    if (!p) continue;
    const atual = fatorConsumoNum(p.fator_consumo);
    const depois = num(f.depois);
    const igual = atual === depois || (atual !== null && depois !== null && Math.abs(atual - depois) < 1e-9);
    if (!igual) continue;
    const antes = num(f.antes);
    const gravada = await gravarFatorConsumo(tx, clienteId, f.posicao_id, antes);
    await registrarEvento(contexto, {
      acao: 'update',
      entidade: 'PosicaoRebanho',
      entidadeId: f.posicao_id,
      dadosAnteriores: comoPosicaoPublica(p),
      dadosNovos: { ...comoPosicaoPublica(gravada), comando: 'desfazer_mistura_fator_consumo', evento_rebanho_id: evento.id },
    }, tx);
    desfeitos.push({ posicao_id: f.posicao_id, de: atual, para: antes });
  }
  return desfeitos;
};

/**
 * Desfaz as passagens de um movimento cancelado/excluído (as partidas dele já estão inativas): desfaz a mistura de
 * fator e refaz as passagens dos cochos das áreas tocadas (as que o movimento abriu são canceladas; as que ele fechou
 * reabrem) — e o ciclo fechado que contém a data dele (regra 7). Antes de tudo, o reajuste por medição das passagens
 * que ele fechou (ciclo aberto): `desfazerReajustePor` devolve o consumo estimado e o fator que a medição ensinou —
 * desfaz TODOS os reajustes daquela medição (ela não é refeita sozinha). Quem chama segura as travas área → cocho →
 * posição.
 * @param {any} tx @param {any} contexto @param {string} eventoRebanhoId
 */
export const desfazerPassagensDoMovimento = async (tx, contexto, eventoRebanhoId) => {
  const clienteId = exigirAuthContext(contexto?.auth).clienteId;
  const fato = await fatoComAreas(tx, clienteId, eventoRebanhoId);
  if (!fato) return { fatores: [], abertos: 0, recalculados: 0 };
  // 1. O reajuste por medição das passagens que ESTE movimento fechou (e o que ele ensinou ao fator), com o ciclo ainda
  //    aberto; ciclo já fechado: regra 7 (as passagens e o rateio são refeitos adiante, o fator fica).
  const reajustes = await desfazerReajustesDoMovimento(tx, contexto, eventoRebanhoId);
  // 2. A mistura de fator do fato; 3. as passagens.
  const fatores = await desfazerMisturaDeFator(tx, contexto, fato.evento);
  const dia = fato.evento.data_operacional instanceof Date ? fato.evento.data_operacional.toISOString().slice(0, 10) : String(fato.evento.data_operacional).slice(0, 10);
  const r = await sincronizarCochosDasAreas(tx, contexto, { areaIds: fato.areaIds, dias: [dia], origem: { tipo: 'evento_rebanho', id: eventoRebanhoId } });
  return { fatores, reajustes, ...r };
};

/**
 * Os reajustes por medição (`passagem_reajuste`) das passagens fechadas pelo movimento, em ciclos ABERTOS: desfeitos
 * por medição (`desfazerReajustePor`, que devolve o consumo estimado e o fator ao `antes` se o atual ainda é o
 * `depois`). Ciclo fechado fica para a regra 7.
 * @param {any} tx @param {any} contexto @param {string} eventoRebanhoId
 * @returns {Promise<Array<{ por: string, ref_id: string }>>}
 */
const desfazerReajustesDoMovimento = async (tx, contexto, eventoRebanhoId) => {
  const clienteId = exigirAuthContext(contexto?.auth).clienteId;
  const linhas = /** @type {Array<{ id: string, dados: any, evento_dados: any }>} */ (await tx.$queryRaw`
    SELECT l.id, l.dados, e.dados AS evento_dados FROM "SuplementacaoLote" l
      JOIN "SuplementacaoEvento" e ON e.cliente_id = l.cliente_id AND e.id = l.dados->>'suplementacao_evento_id'
     WHERE l.cliente_id = ${clienteId}
       AND l.dados->'passagem_fechada_por'->>'tipo' = 'evento_rebanho' AND l.dados->'passagem_fechada_por'->>'id' = ${eventoRebanhoId}
       AND jsonb_typeof(l.dados->'passagem_reajuste') = 'object'
       AND COALESCE(l.dados->>'situacao', '') <> ${SITUACAO_CANCELADO}
       AND COALESCE(e.dados->>'situacao', '') <> ${SITUACAO_CANCELADO}
     ORDER BY l.id`);
  /** @type {Map<string, { por: 'leitura'|'abastecimento', ref_id: string }>} */
  const medicoes = new Map();
  for (const l of linhas) {
    if (fimDoCiclo(l.evento_dados ?? {}) !== null) continue;
    const por = l.dados?.passagem_reajuste?.por;
    const refId = texto(l.dados?.passagem_reajuste?.ref_id);
    if ((por === 'leitura' || por === 'abastecimento') && refId) medicoes.set(`${por}\u0000${refId}`, { por, ref_id: refId });
  }
  const feitas = [];
  for (const m of [...medicoes.values()].sort((a, b) => a.ref_id.localeCompare(b.ref_id) || a.por.localeCompare(b.por))) {
    await desfazerReajustePor(tx, contexto, { por: m.por, refId: m.ref_id });
    feitas.push(m);
  }
  return feitas;
};
