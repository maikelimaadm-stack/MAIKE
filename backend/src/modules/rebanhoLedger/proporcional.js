/**
 * Rebanho por pasto × categoria (D-PROD-389, etapa 3A D-PROD-397) — a regra do PROPORCIONAL.
 *
 * Quando uma saída ou movimentação tira Q cabeças de uma posição SEM escolher a origem, cada origem i com saldo
 * s_i > 0 na data do fato perde a sua parte de Q:
 *  1. cota exata = Q × s_i ÷ S, com S = Σ s_i;
 *  2. cada origem recebe floor(cota);
 *  3. as R = Q − Σ floor cabeças que sobram vão UMA a UMA para as origens de maior parte fracionária (maiores restos);
 *  4. desempate (mesma fração): data de entrada mais antiga (sem data por último) → menor `numero_entrada` (comparado
 *     como número quando só tem dígitos; número antes de texto; sem número por último) → menor id;
 *  5. nenhuma origem recebe mais que o próprio saldo e a soma fecha exata em Q.
 * Exemplo: 100 / 50 / 1 e tirar 10 → cotas 6,62 / 3,31 / 0,066 → floors 6 / 3 / 0, resto 1 → 7 / 3 / 0.
 *
 * Puro e só com INTEIROS (a fração é o resto da divisão inteira Q × s_i mod S — sem ponto flutuante). O MESMO arquivo,
 * byte a byte, está em `src/domain/rebanho/proporcional.js` (o app) e em
 * `backend/src/modules/rebanhoLedger/proporcional.js` (o servidor); `tests/smoke/proporcionalParidade.test.js` confere.
 *
 * Erro: `Error` com `codigo` (`PROPORCIONAL_QUANTIDADE_INVALIDA`, `PROPORCIONAL_SALDO_INVALIDO`,
 * `PROPORCIONAL_ORIGEM_REPETIDA`, `PROPORCIONAL_SALDO_INSUFICIENTE`) e `detalhes`; quem chama traduz para o erro da
 * API.
 */

/**
 * @typedef {{ origem_id: string, saldo: number, data_entrada?: string|Date|null, numero_entrada?: string|number|null }} OrigemComSaldo
 * @typedef {{ origem_id: string, saldo: number, quantidade: number }} ParteDaOrigem
 */

/** @param {string} codigo @param {string} mensagem @param {Record<string, unknown>} [detalhes] */
const erro = (codigo, mensagem, detalhes = {}) => Object.assign(new Error(mensagem), { codigo, detalhes });

/** Dia AAAA-MM-DD (ou null) de uma data em texto ou Date. */
const diaDe = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const s = String(v).slice(0, 10);
  return s || null;
};

/** Número da entrada: { numerico, valor } — só dígitos compara como número. */
const numeroDe = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s) return null;
  return /^\d+$/.test(s) ? { numerico: true, valor: s.replace(/^0+(?=\d)/, '') } : { numerico: false, valor: s };
};

/** Compara strings sem localidade (determinístico em qualquer aparelho). */
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Comparação de números em texto só com dígitos (sem perder precisão em números longos). */
const cmpNumerico = (a, b) => (a.length !== b.length ? a.length - b.length : cmp(a, b));

/**
 * Ordem de desempate entre origens (a mais "antiga" primeiro). Exportada para quem precisa da mesma ordem (a leitura
 * de `origens[]`, a migração).
 * @param {OrigemComSaldo} a
 * @param {OrigemComSaldo} b
 */
export const compararOrigens = (a, b) => {
  const da = diaDe(a.data_entrada);
  const db = diaDe(b.data_entrada);
  if (da !== db) {
    if (da === null) return 1;
    if (db === null) return -1;
    return cmp(da, db);
  }
  const na = numeroDe(a.numero_entrada);
  const nb = numeroDe(b.numero_entrada);
  if (na || nb) {
    if (!na) return 1;
    if (!nb) return -1;
    if (na.numerico !== nb.numerico) return na.numerico ? -1 : 1;
    const c = na.numerico ? cmpNumerico(na.valor, nb.valor) : cmp(na.valor, nb.valor);
    if (c !== 0) return c;
  }
  return cmp(String(a.origem_id), String(b.origem_id));
};

/**
 * Reparte `quantidade` cabeças entre as origens pelo proporcional (maiores restos).
 * Origens com saldo 0 ficam de fora; a resposta traz TODAS as origens com saldo > 0, na ordem de desempate, cada uma
 * com a quantidade tirada (pode ser 0).
 * @param {OrigemComSaldo[]} origens
 * @param {number} quantidade
 * @returns {ParteDaOrigem[]}
 */
export const repartirProporcional = (origens, quantidade) => {
  if (!Number.isSafeInteger(quantidade) || quantidade <= 0) {
    throw erro('PROPORCIONAL_QUANTIDADE_INVALIDA', 'a quantidade tem de ser inteiro maior que zero', { quantidade });
  }
  const vistas = new Set();
  const comSaldo = [];
  for (const o of Array.isArray(origens) ? origens : []) {
    if (!Number.isSafeInteger(o?.saldo) || o.saldo < 0) {
      throw erro('PROPORCIONAL_SALDO_INVALIDO', 'o saldo de cada origem tem de ser inteiro maior ou igual a zero', { origem_id: o?.origem_id ?? null, saldo: o?.saldo ?? null });
    }
    if (vistas.has(o.origem_id)) throw erro('PROPORCIONAL_ORIGEM_REPETIDA', 'a mesma origem aparece duas vezes', { origem_id: o.origem_id });
    vistas.add(o.origem_id);
    if (o.saldo > 0) comSaldo.push(o);
  }
  const total = comSaldo.reduce((t, o) => t + o.saldo, 0);
  if (quantidade > total) {
    throw erro('PROPORCIONAL_SALDO_INSUFICIENTE', 'a quantidade passa do saldo das origens', { quantidade, saldo: total });
  }
  const ordenadas = [...comSaldo].sort(compararOrigens);
  const partes = ordenadas.map((o) => {
    const produto = quantidade * o.saldo;
    return { o, piso: Math.floor(produto / total), resto: produto % total };
  });
  let sobra = quantidade - partes.reduce((t, p) => t + p.piso, 0);
  // Maiores restos primeiro; empate pela ordem de desempate (a ordem estável de `ordenadas`).
  const porResto = partes.map((p, i) => ({ p, i })).sort((a, b) => b.p.resto - a.p.resto || a.i - b.i);
  for (const { p } of porResto) {
    if (sobra <= 0) break;
    if (p.resto <= 0) break;
    p.piso += 1;
    sobra -= 1;
  }
  return partes.map((p) => ({ origem_id: p.o.origem_id, saldo: p.o.saldo, quantidade: p.piso }));
};
