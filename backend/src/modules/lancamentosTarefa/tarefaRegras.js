/**
 * D-PROD-389 — regras da tarefa no padrão de campo (funções puras, sem banco).
 *
 *  - estados (a grafia de sempre) e as transições, que só acontecem pelo endpoint de ações;
 *  - o efeito de cada ação nos campos da tarefa (datas, tempo trabalhado);
 *  - a conversão do `status` que o app antigo ainda manda no PATCH;
 *  - "atrasada" (prazo = data prevista + hora prevista, ou o fim do dia, no fuso da fazenda);
 *  - hora prevista ("HH:MM") e o texto do prazo para o histórico.
 */

import { segundosDoTrecho } from './tempoTrabalhadoTarefa.js';

export const ESTADO = Object.freeze({
  PENDENTE: 'Pendente',
  EM_ANDAMENTO: 'Em Andamento',
  PAUSADA: 'Pausada',
  CONCLUIDA: 'Concluída',
  CANCELADA: 'Cancelada',
});

export const ESTADOS = Object.freeze(Object.values(ESTADO));

/** Estados em que a tarefa já terminou (não atrasa). */
/** @type {readonly string[]} */
export const ESTADOS_FINAIS = Object.freeze([ESTADO.CONCLUIDA, ESTADO.CANCELADA]);

/**
 * As ações: de onde saem, para onde vão, o evento do histórico e o que exigem.
 * `exige`: 'motivo' (texto não vazio), 'observacao' (texto não vazio) ou null.
 */
export const ACOES = Object.freeze({
  iniciar: Object.freeze({ de: Object.freeze([ESTADO.PENDENTE]), para: ESTADO.EM_ANDAMENTO, evento: 'Início', exige: null }),
  pausar: Object.freeze({ de: Object.freeze([ESTADO.EM_ANDAMENTO]), para: ESTADO.PAUSADA, evento: 'Pausa', exige: null }),
  retomar: Object.freeze({ de: Object.freeze([ESTADO.PAUSADA]), para: ESTADO.EM_ANDAMENTO, evento: 'Retomada', exige: null }),
  concluir: Object.freeze({ de: Object.freeze([ESTADO.EM_ANDAMENTO, ESTADO.PAUSADA]), para: ESTADO.CONCLUIDA, evento: 'Conclusão', exige: 'observacao' }),
  reabrir: Object.freeze({ de: Object.freeze([ESTADO.CONCLUIDA]), para: ESTADO.EM_ANDAMENTO, evento: 'Reabertura', exige: 'motivo' }),
  cancelar: Object.freeze({ de: Object.freeze([ESTADO.PENDENTE, ESTADO.EM_ANDAMENTO, ESTADO.PAUSADA]), para: ESTADO.CANCELADA, evento: 'Cancelamento', exige: 'motivo' }),
});

export const NOMES_ACOES = Object.freeze(Object.keys(ACOES));

/** Eventos de execução: com qualquer um deles a tarefa não é mais excluída (cancela-se no lugar). */
export const EVENTOS_DE_EXECUCAO = Object.freeze(['Início', 'Pausa', 'Retomada', 'Conclusão', 'Reabertura', 'Cancelamento']);

/**
 * A ação pode sair do estado atual?
 * @param {string} estadoAtual @param {string} acao
 */
export const transicaoPermitida = (estadoAtual, acao) => Boolean(ACOES[acao]?.de.includes(estadoAtual));

/** Folga para o relógio do aparelho adiantado: a data do evento pode passar de agora até 5 minutos. */
export const FOLGA_FUTURO_MS = 5 * 60 * 1000;

/**
 * Data do evento: a do corpo (ISO) ou agora. `null` = inválida; `'futuro'` = depois de agora + 5 min.
 * @param {unknown} valor @param {Date} agora
 * @returns {Date|null|'futuro'}
 */
export const dataDoEvento = (valor, agora) => {
  if (valor === undefined || valor === null || valor === '') return agora;
  const d = new Date(String(valor));
  if (Number.isNaN(d.getTime())) return null;
  if (d.getTime() > agora.getTime() + FOLGA_FUTURO_MS) return 'futuro';
  return d;
};

/** @param {unknown} v */
const dataParaMs = (v) => (v instanceof Date ? v.getTime() : v ? Date.parse(String(v)) : NaN);

/**
 * Os campos que a ação grava na tarefa. Não confere a transição (quem chama confere antes).
 * @param {{trabalhado_segundos?: number|null, em_andamento_desde?: Date|string|null, data_inicio?: Date|string|null}} tarefa
 * @param {string} acao
 * @param {{ dataEvento: Date, diaDoEvento: string, observacao?: string|null }} p
 *   `diaDoEvento`: "AAAA-MM-DD" do evento no fuso da fazenda (data de conclusão).
 * @returns {Record<string, unknown>}
 */
export const camposDaAcao = (tarefa, acao, { dataEvento, diaDoEvento, observacao = null }) => {
  const regra = ACOES[acao];
  /** @type {Record<string, unknown>} */
  const campos = { status: regra.para };
  const fecharTrecho = () => {
    const aberto = tarefa.em_andamento_desde;
    if (aberto && !Number.isNaN(dataParaMs(aberto))) {
      campos.trabalhado_segundos = Number(tarefa.trabalhado_segundos ?? 0) + segundosDoTrecho(new Date(dataParaMs(aberto)), dataEvento);
    }
    campos.em_andamento_desde = null;
  };
  if (acao === 'iniciar') {
    if (!tarefa.data_inicio) campos.data_inicio = dataEvento;
    campos.em_andamento_desde = dataEvento;
  } else if (acao === 'retomar') {
    campos.em_andamento_desde = dataEvento;
  } else if (acao === 'reabrir') {
    campos.data_conclusao = null;
    campos.em_andamento_desde = dataEvento;
  } else if (acao === 'pausar' || acao === 'cancelar') {
    fecharTrecho();
  } else if (acao === 'concluir') {
    fecharTrecho();
    campos.data_conclusao = new Date(`${diaDoEvento}T00:00:00.000Z`);
    campos.observacoes_conclusao = observacao;
  }
  return campos;
};

/** Motivo gravado quando o app antigo cancela pelo PATCH com status. */
export const MOTIVO_CANCELAMENTO_APP_ANTIGO = 'Cancelada pelo app antigo';
/** Observação gravada quando o app antigo conclui pelo PATCH sem observação. */
export const OBSERVACAO_CONCLUSAO_APP_ANTIGO = 'Concluída';

/**
 * App antigo: o `status` que ainda chega no PATCH vira a ação equivalente, quando a transição existe
 * (Pendente → Em Andamento = iniciar; → Concluída = concluir; → Cancelada = cancelar). Sem transição válida
 * (ou status igual ao atual), devolve null: o status é ignorado.
 * @param {string} estadoAtual @param {unknown} statusPedido
 * @returns {'iniciar'|'concluir'|'cancelar'|null}
 */
export const acaoDoStatusAntigo = (estadoAtual, statusPedido) => {
  if (typeof statusPedido !== 'string' || statusPedido === estadoAtual) return null;
  if (statusPedido === ESTADO.EM_ANDAMENTO && estadoAtual === ESTADO.PENDENTE) return 'iniciar';
  if (statusPedido === ESTADO.CONCLUIDA && transicaoPermitida(estadoAtual, 'concluir')) return 'concluir';
  if (statusPedido === ESTADO.CANCELADA && transicaoPermitida(estadoAtual, 'cancelar')) return 'cancelar';
  return null;
};

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "HH:MM" de 00:00 a 23:59. @param {unknown} v */
export const horaPrevistaValida = (v) => typeof v === 'string' && HORA.test(v);

/** Fuso usado quando a fazenda não tem fuso configurado (ou a tarefa cita uma empresa que não existe). */
export const FUSO_PADRAO_TAREFA = 'America/Sao_Paulo';

/**
 * Dia ("AAAA-MM-DD") e hora ("HH:MM:SS") de um instante no fuso.
 * @param {Date} instante @param {string} fuso
 */
export const diaEHoraNoFuso = (instante, fuso) => {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(instante);
  const p = Object.fromEntries(partes.map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}:${p.second}` };
};

/** @param {unknown} v @returns {string|null} "AAAA-MM-DD" */
const diaIso = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
};

/**
 * A tarefa está atrasada? Agora passou do prazo (data prevista + hora prevista; sem hora, o fim do dia), no fuso da
 * fazenda, e ela não está concluída nem cancelada. Sem prazo, nunca.
 * @param {{data_prevista?: unknown, hora_prevista?: unknown, status?: unknown}} tarefa
 * @param {Date} agora @param {string} [fuso]
 */
export const estaAtrasada = (tarefa, agora, fuso = FUSO_PADRAO_TAREFA) => {
  const dia = diaIso(tarefa?.data_prevista);
  if (!dia) return false;
  if (ESTADOS_FINAIS.includes(/** @type {string} */ (tarefa?.status))) return false;
  const local = diaEHoraNoFuso(agora, fuso);
  if (!horaPrevistaValida(tarefa?.hora_prevista)) return local.dia > dia;
  return `${local.dia}T${local.hora}` > `${dia}T${tarefa.hora_prevista}:00`;
};

/**
 * O prazo em texto para o histórico: "10/12/2099 08:30", "10/12/2099" ou "sem prazo".
 * @param {unknown} data @param {unknown} hora
 */
export const textoDoPrazo = (data, hora) => {
  const dia = diaIso(data);
  if (!dia) return horaPrevistaValida(hora) ? `sem data (${hora})` : 'sem prazo';
  const [a, m, d] = dia.split('-');
  return `${d}/${m}/${a}${horaPrevistaValida(hora) ? ` ${hora}` : ''}`;
};

/** Limite de responsáveis por tarefa. */
export const MAX_RESPONSAVEIS = 10;
