import { t } from "@/lib/i18n";
/**
 * D-PROD-398 — regras da tarefa no aparelho (funções puras, sem React e sem rede).
 *
 * Espelho das regras do servidor (`backend/src/modules/lancamentosTarefa/tarefaRegras.js`, D-PROD-392):
 *  - os estados e as ações que mudam o estado (iniciar, pausar, retomar, concluir, reabrir, cancelar);
 *  - o que cada ação grava na tarefa (datas e tempo trabalhado) — usado para a lista do aparelho mostrar o novo
 *    estado na hora, mesmo sem internet;
 *  - tempo trabalhado, "atrasada" (com a hora do prazo) e o texto do prazo para as telas.
 *
 * Quem decide de verdade é o servidor: aqui é só para a tela não esperar a resposta.
 */

export const STATUS_TAREFA = Object.freeze({
  PENDENTE: 'Pendente',
  EM_ANDAMENTO: 'Em Andamento',
  PAUSADA: 'Pausada',
  CONCLUIDA: 'Concluída',
  CANCELADA: 'Cancelada',
});

/** Estados em que a tarefa já terminou (não atrasa). @type {readonly string[]} */
const ESTADOS_FINAIS = Object.freeze([STATUS_TAREFA.CONCLUIDA, STATUS_TAREFA.CANCELADA]);

export const ACOES_TAREFA = Object.freeze(['iniciar', 'pausar', 'retomar', 'concluir', 'reabrir', 'cancelar']);

/**
 * De onde cada ação sai, para onde vai e o que ela pede (igual ao servidor).
 * @type {Readonly<Record<string, Readonly<{de: readonly string[], para: string, rotulo: string, evento: string,
 *   campo: 'motivo'|'observacao'|null, obrigatorio: boolean}>>>}
 */
const REGRAS = Object.freeze({
  iniciar: Object.freeze({ de: [STATUS_TAREFA.PENDENTE], para: STATUS_TAREFA.EM_ANDAMENTO, get rotulo() { return t("activities.iniciar2", "Iniciar"); }, evento: 'Início', campo: null, obrigatorio: false }),
  pausar: Object.freeze({ de: [STATUS_TAREFA.EM_ANDAMENTO], para: STATUS_TAREFA.PAUSADA, get rotulo() { return t("activities.pausar", "Pausar"); }, evento: 'Pausa', campo: 'motivo', obrigatorio: false }),
  retomar: Object.freeze({ de: [STATUS_TAREFA.PAUSADA], para: STATUS_TAREFA.EM_ANDAMENTO, get rotulo() { return t("activities.retomar", "Retomar"); }, evento: 'Retomada', campo: null, obrigatorio: false }),
  concluir: Object.freeze({ de: [STATUS_TAREFA.EM_ANDAMENTO, STATUS_TAREFA.PAUSADA], para: STATUS_TAREFA.CONCLUIDA, get rotulo() { return t("common.concluir", "Concluir"); }, evento: 'Conclusão', campo: 'observacao', obrigatorio: true }),
  reabrir: Object.freeze({ de: [STATUS_TAREFA.CONCLUIDA], para: STATUS_TAREFA.EM_ANDAMENTO, get rotulo() { return t("activities.reabrir", "Reabrir"); }, evento: 'Reabertura', campo: 'motivo', obrigatorio: true }),
  cancelar: Object.freeze({ de: [STATUS_TAREFA.PENDENTE, STATUS_TAREFA.EM_ANDAMENTO, STATUS_TAREFA.PAUSADA], para: STATUS_TAREFA.CANCELADA, get rotulo() { return t("common.cancelar", "Cancelar"); }, evento: 'Cancelamento', campo: 'motivo', obrigatorio: true }),
});

/** Ações de cada estado, na ordem de importância (a primeira é o botão principal). */
const ACOES_POR_STATUS = Object.freeze({
  [STATUS_TAREFA.PENDENTE]: Object.freeze(['iniciar', 'cancelar']),
  [STATUS_TAREFA.EM_ANDAMENTO]: Object.freeze(['pausar', 'concluir', 'cancelar']),
  [STATUS_TAREFA.PAUSADA]: Object.freeze(['retomar', 'concluir', 'cancelar']),
  [STATUS_TAREFA.CONCLUIDA]: Object.freeze(['reabrir']),
  [STATUS_TAREFA.CANCELADA]: Object.freeze([]),
});

/** @param {unknown} texto */
const semAcento = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Grafias aceitas → grafia oficial. */
const GRAFIAS = Object.freeze({
  pendente: STATUS_TAREFA.PENDENTE,
  'em andamento': STATUS_TAREFA.EM_ANDAMENTO,
  'em execucao': STATUS_TAREFA.EM_ANDAMENTO,
  andamento: STATUS_TAREFA.EM_ANDAMENTO,
  pausada: STATUS_TAREFA.PAUSADA,
  pausado: STATUS_TAREFA.PAUSADA,
  concluida: STATUS_TAREFA.CONCLUIDA,
  concluido: STATUS_TAREFA.CONCLUIDA,
  cancelada: STATUS_TAREFA.CANCELADA,
  cancelado: STATUS_TAREFA.CANCELADA,
});

/**
 * A grafia oficial do estado ('Em andamento', 'em_andamento', 'EM ANDAMENTO' → 'Em Andamento'). Estado que não é
 * conhecido volta como veio.
 * @param {unknown} status
 * @returns {string}
 */
export const normalizarStatus = (status) => {
  const achado = /** @type {Record<string, string>} */ (GRAFIAS)[semAcento(status)];
  if (achado) return achado;
  return typeof status === 'string' ? status : '';
};

/**
 * As ações que a tarefa aceita no estado dela (a primeira é a principal).
 * @param {unknown} status
 * @returns {string[]}
 */
export const acoesPossiveis = (status) => [...(/** @type {Record<string, readonly string[]>} */ (ACOES_POR_STATUS)[normalizarStatus(status)] ?? [])];

/**
 * A ação pode sair deste estado?
 * @param {unknown} status @param {string} acao
 */
export const transicaoPermitida = (status, acao) => Boolean(REGRAS[acao]?.de.includes(normalizarStatus(status)));

/** O texto do botão. @param {string} acao */
export const rotuloDaAcao = (acao) => REGRAS[acao]?.rotulo ?? '';

/** O nome do evento no histórico ('Início', 'Pausa'…). @param {string} acao */
export const eventoDaAcao = (acao) => REGRAS[acao]?.evento ?? '';

/** O estado que a ação deixa. @param {string} acao */
export const statusDepoisDaAcao = (acao) => REGRAS[acao]?.para ?? null;

/**
 * O que a ação pede de texto: pausar → motivo (opcional); concluir → observação (obrigatória); reabrir e cancelar →
 * motivo (obrigatório); iniciar e retomar → nada.
 * @param {string} acao
 * @returns {{ campo: 'motivo'|'observacao'|null, obrigatorio: boolean }}
 */
export const exigenciaDaAcao = (acao) => {
  const regra = REGRAS[acao];
  return { campo: regra?.campo ?? null, obrigatorio: Boolean(regra?.obrigatorio) };
};

/** Fuso usado quando a fazenda não diz o dela (o mesmo padrão do servidor). */
export const FUSO_PADRAO_TAREFA = 'America/Sao_Paulo';

/** @param {unknown} valor @returns {number|null} */
const ms = (valor) => {
  if (valor === null || valor === undefined || valor === '') return null;
  const t = valor instanceof Date ? valor.getTime() : typeof valor === 'number' ? valor : Date.parse(String(valor));
  return Number.isFinite(t) ? t : null;
};

/**
 * Dia ("AAAA-MM-DD") e hora ("HH:MM:SS") de um instante no fuso.
 * @param {number} instanteMs @param {string} fuso
 */
const diaEHoraNoFuso = (instanteMs, fuso) => {
  let partes;
  try {
    partes = new Intl.DateTimeFormat('en-US', {
      timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(instanteMs));
  } catch {
    partes = new Intl.DateTimeFormat('en-US', {
      timeZone: FUSO_PADRAO_TAREFA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(instanteMs));
  }
  const p = Object.fromEntries(partes.map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}:${p.second}` };
};

/** Segundos inteiros entre dois instantes (fim antes do começo soma 0, como no servidor). @param {unknown} inicio @param {unknown} fim */
const segundosDoTrecho = (inicio, fim) => {
  const a = ms(inicio);
  const b = ms(fim);
  if (a === null || b === null || b <= a) return 0;
  return Math.floor((b - a) / 1000);
};

/**
 * A tarefa como fica depois da ação — o mesmo que o servidor grava (status, data de início, data de conclusão,
 * observação da conclusão, começo do trecho em andamento, tempo trabalhado e fotos somadas). Não confere a
 * transição: quem chama confere antes com `transicaoPermitida`. Ação desconhecida devolve uma cópia sem mudança.
 *
 * @template {Record<string, any>} T
 * @param {T} tarefa
 * @param {{ acao: string, data_evento?: string|null, motivo?: string|null, observacao?: string|null,
 *   fotos_adicionar?: string[]|null, fuso?: string|null }} p
 * @returns {T}
 */
export const aplicarAcaoLocal = (tarefa, { acao, data_evento, observacao = null, fotos_adicionar = null, fuso = null }) => {
  /** @type {Record<string, any>} */
  const nova = { ...(tarefa ?? {}) };
  const regra = REGRAS[acao];
  if (!regra) return /** @type {T} */ (nova);
  const quandoMs = ms(data_evento) ?? Date.now();
  const quando = new Date(quandoMs).toISOString();
  nova.status = regra.para;

  const fecharTrecho = () => {
    if (ms(nova.em_andamento_desde) !== null) {
      nova.trabalhado_segundos = Number(nova.trabalhado_segundos ?? 0) + segundosDoTrecho(nova.em_andamento_desde, quandoMs);
    }
    nova.em_andamento_desde = null;
  };

  if (acao === 'iniciar') {
    if (!nova.data_inicio) nova.data_inicio = quando;
    nova.em_andamento_desde = quando;
  } else if (acao === 'retomar') {
    nova.em_andamento_desde = quando;
  } else if (acao === 'reabrir') {
    nova.data_conclusao = null;
    nova.em_andamento_desde = quando;
  } else if (acao === 'pausar' || acao === 'cancelar') {
    fecharTrecho();
  } else if (acao === 'concluir') {
    fecharTrecho();
    nova.data_conclusao = diaEHoraNoFuso(quandoMs, fuso || FUSO_PADRAO_TAREFA).dia;
    nova.observacoes_conclusao = typeof observacao === 'string' && observacao.trim() ? observacao.trim() : null;
  }

  if (Array.isArray(fotos_adicionar) && fotos_adicionar.length > 0) {
    const atuais = Array.isArray(nova.fotos) ? nova.fotos.map(String) : [];
    nova.fotos = [...new Set([...atuais, ...fotos_adicionar.map(String)])];
  }
  if (ESTADOS_FINAIS.includes(nova.status)) nova.atrasada = false;
  return /** @type {T} */ (nova);
};

/**
 * Tempo trabalhado até agora (segundos): os trechos já fechados mais o trecho aberto desde `em_andamento_desde`.
 * @param {{trabalhado_segundos?: unknown, em_andamento_desde?: unknown}|null|undefined} tarefa
 * @param {number} [agoraMs]
 */
export const tempoTrabalhadoSegundos = (tarefa, agoraMs = Date.now()) => {
  const fechados = Number(tarefa?.trabalhado_segundos ?? 0);
  const base = Number.isFinite(fechados) && fechados > 0 ? Math.floor(fechados) : 0;
  return base + (tarefa?.em_andamento_desde ? segundosDoTrecho(tarefa.em_andamento_desde, agoraMs) : 0);
};

/**
 * Duração para a tela: 'menos de 1 min', '45 min', '2 h', '2 h 15 min'.
 * @param {unknown} segundos
 */
export const formatarDuracao = (segundos) => {
  const s = Number(segundos);
  if (!Number.isFinite(s) || s < 60) return t("activities.menosDe1Min", "menos de 1 min");
  const minutosTotais = Math.floor(s / 60);
  const horas = Math.floor(minutosTotais / 60);
  const minutos = minutosTotais % 60;
  if (horas === 0) return `${minutos} min`;
  return minutos === 0 ? `${horas} h` : `${horas} h ${minutos} min`;
};

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "HH:MM" de 00:00 a 23:59. @param {unknown} v */
export const horaPrevistaValida = (v) => typeof v === 'string' && HORA.test(v);

/** @param {unknown} v @returns {string|null} "AAAA-MM-DD" */
const diaIso = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const texto = String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(texto) ? texto : null;
};

/**
 * A tarefa está atrasada? Agora passou do prazo (data prevista + hora prevista; sem hora, o fim do dia), no fuso da
 * fazenda. Concluída ou cancelada nunca; sem prazo nunca. Mesma regra do servidor.
 * @param {{data_prevista?: unknown, hora_prevista?: unknown, status?: unknown}|null|undefined} tarefa
 * @param {number} [agoraMs]
 * @param {string} [fuso]
 */
export const estaAtrasada = (tarefa, agoraMs = Date.now(), fuso = FUSO_PADRAO_TAREFA) => {
  const dia = diaIso(tarefa?.data_prevista);
  if (!dia) return false;
  if (ESTADOS_FINAIS.includes(normalizarStatus(tarefa?.status))) return false;
  const local = diaEHoraNoFuso(agoraMs, fuso || FUSO_PADRAO_TAREFA);
  if (!horaPrevistaValida(tarefa?.hora_prevista)) return local.dia > dia;
  return `${local.dia}T${local.hora}` > `${dia}T${tarefa?.hora_prevista}:00`;
};

/**
 * O prazo curto para a tela: '12/12', '12/12 às 14:00' ou '' (sem prazo).
 * @param {{data_prevista?: unknown, hora_prevista?: unknown}|null|undefined} tarefa
 */
export const textoDoPrazo = (tarefa) => {
  const dia = diaIso(tarefa?.data_prevista);
  if (!dia) return '';
  const [, m, d] = dia.split('-');
  return horaPrevistaValida(tarefa?.hora_prevista) ? t("activities.as2", "{{d}}/{{m}} às {{hora_prevista}}", { d, m, hora_prevista: String(tarefa?.hora_prevista) }) : `${d}/${m}`;
};
