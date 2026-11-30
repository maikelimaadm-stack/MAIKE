/**
 * D-PROD-392 — tempo trabalhado da tarefa (funções puras, sem banco).
 *
 * O tempo nunca é digitado: ele sai dos eventos. Cada trecho começa quando a tarefa entra em andamento (Início,
 * Retomada, Reabertura) e termina quando ela sai (Pausa, Conclusão, Cancelamento). As ações guardam na tarefa o total
 * dos trechos fechados (`trabalhado_segundos`) e o começo do trecho aberto (`em_andamento_desde`); esta função refaz o
 * mesmo total a partir do histórico, para conferir que o guardado bate.
 */

/** Eventos que abrem um trecho (a tarefa passa a "Em Andamento"). */
export const EVENTOS_QUE_ABREM = Object.freeze(['Início', 'Retomada', 'Reabertura']);
/** Eventos que fecham o trecho aberto. */
export const EVENTOS_QUE_FECHAM = Object.freeze(['Pausa', 'Conclusão', 'Cancelamento']);

/** @param {unknown} valor @returns {number|null} milissegundos, ou null se não for data */
const ms = (valor) => {
  if (valor === null || valor === undefined || valor === '') return null;
  const t = valor instanceof Date ? valor.getTime() : Date.parse(String(valor));
  return Number.isNaN(t) ? null : t;
};

/**
 * Segundos inteiros de um trecho. Fim antes do começo (relógio do aparelho errado) soma 0.
 * @param {Date|string|null|undefined} inicio @param {Date|string|null|undefined} fim
 */
export const segundosDoTrecho = (inicio, fim) => {
  const a = ms(inicio);
  const b = ms(fim);
  if (a === null || b === null || b <= a) return 0;
  return Math.floor((b - a) / 1000);
};

/**
 * O que o evento faz com o trecho: 'abre', 'fecha' ou null (não mexe). Pelo nome do evento; um evento sem nome de
 * execução (ex.: "Mudança de Status" do app antigo) usa o status gravado nele, quando há.
 * @param {{evento?: unknown, status?: unknown}} e
 */
const efeitoDoEvento = (e) => {
  const evento = String(e?.evento ?? '');
  if (EVENTOS_QUE_ABREM.includes(evento)) return 'abre';
  if (EVENTOS_QUE_FECHAM.includes(evento)) return 'fecha';
  if (evento === 'Mudança de Status' && typeof e?.status === 'string') return e.status === 'Em Andamento' ? 'abre' : 'fecha';
  return null;
};

/**
 * Refaz o tempo trabalhado (segundos) a partir dos eventos do histórico. O trecho ainda aberto conta até `agora`.
 * Aceita as linhas do banco (data em `Date`) e as públicas (data em texto).
 * @param {Array<{evento?: unknown, status?: unknown, data_evento?: unknown}>} eventos
 * @param {Date|string} [agora]
 * @returns {number}
 */
export const tempoTrabalhadoDosEventos = (eventos, agora = new Date()) => {
  const ordenados = (Array.isArray(eventos) ? eventos : [])
    .map((e, i) => ({ e, i, t: ms(e?.data_evento) }))
    .filter((x) => x.t !== null)
    .sort((x, y) => /** @type {number} */ (x.t) - /** @type {number} */ (y.t) || x.i - y.i);
  let total = 0;
  /** @type {number|null} */
  let aberto = null;
  for (const { e, t } of ordenados) {
    const efeito = efeitoDoEvento(e);
    if (efeito === 'abre' && aberto === null) aberto = t;
    else if (efeito === 'fecha' && aberto !== null) {
      total += segundosDoTrecho(new Date(aberto), new Date(/** @type {number} */ (t)));
      aberto = null;
    }
  }
  if (aberto !== null) total += segundosDoTrecho(new Date(aberto), agora);
  return total;
};

/**
 * Tempo trabalhado até agora pelo que a tarefa guarda (fechados + o trecho aberto).
 * @param {{trabalhado_segundos?: number|null, em_andamento_desde?: Date|string|null}} tarefa @param {Date} [agora]
 */
export const tempoTrabalhadoAgora = (tarefa, agora = new Date()) =>
  Number(tarefa?.trabalhado_segundos ?? 0) + (tarefa?.em_andamento_desde ? segundosDoTrecho(tarefa.em_andamento_desde, agora) : 0);
