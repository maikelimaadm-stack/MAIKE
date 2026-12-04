// @ts-check
/**
 * REAJUSTE POR MEDIÇÃO NO PASTO VAZIO — D-PROD-440 (fatia 4 da missão do cocho, regra 4). Funções
 * PURAS: sem React, sem rede, sem storage, sem `new Date()` e sem import (o servidor tem um porte
 * exato em `backend/src/modules/suplementacaoEventos/reajustePorMedicao.js`; o teste de paridade do
 * smoke compara as duas versões). Números em kg; dias 'AAAA-MM-DD'.
 *
 * Quando o gado SAI de um pasto com cocho, a passagem dele fecha ESTIMADA (cabeças × esperado ×
 * dias × fator). Se o cocho é MEDIDO (leitura com a sobra em kg, ou o abastecimento seguinte) depois
 * que o gado saiu e ANTES de entrar outro, a medição diz quanto se comeu de fato:
 *  1. ELEGÍVEL: ninguém no pasto no dia da medição (o dia da movimentação conta no DESTINO: quem
 *     saiu no dia d já não está no dia d; quem entrou no dia d já está) e alguma passagem fechou
 *     antes dela (`medicaoNoPastoVazio`).
 *  2. ALVOS: as passagens que SAÍRAM (fim 'saiu', estimadas) até o dia da medição, que comeram
 *     (≥ 1 dia), ainda sem reajuste (o grupo recebe a diferença UMA vez só) e que não ficaram
 *     definitivas — fica definitiva a passagem depois da qual ENTROU gado novo (regra 5); a troca
 *     dentro do mesmo cocho não é gado novo.
 *  3. TOLERÂNCIA: 15% da BASE do ciclo. |sobra medida − saldo estimado| ≤ tolerância → mantém o
 *     estimado. Acima → reajusta: consumo = (último saldo medido ou base) − sobra medida − outros
 *     consumos já fechados no período (no mínimo 0) (`reajusteDaPassagem`).
 *  4. VÁRIAS passagens saíram antes da mesma medição: a diferença é dividida entre elas pelo
 *     esperado × dias de cada uma (sem esperado: pelo consumo estimado; sem isso, por igual). Nenhuma
 *     fica negativa; a última leva o resto do arredondamento (`dividirReajuste`).
 *  5. A relação da passagem reajustada (consumo ÷ esperado × dias) é a que ensina o fator do grupo
 *     (`relacaoDaPassagem`; o aprendizado é o da fatia 2).
 *
 * A passagem é lida de forma tolerante: o normalizado (`passagemDaLinha`, camelCase) ou os campos
 * gravados na linha (`passagem_*`).
 *
 * Arredondamentos: kg em 4 casas; relação em 6 casas (a mesma da fatia 2).
 */

/** Tolerância da medição: 15% da base do ciclo. */
export const TOLERANCIA_REAJUSTE = 0.15;

const EPS = 1e-9;
const MS_DIA = 86400000;
const DIA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** @param {unknown} v */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** @param {number} v @param {number} casas */
const arred = (v, casas) => Number(v.toFixed(casas));
/** @param {unknown} v Valor ≥ 0 (inválido → 0). */
const naoNegativo = (v) => Math.max(0, num(v) ?? 0);

/**
 * Dia 'AAAA-MM-DD' (ISO com hora vira o dia) em ms UTC, ou null.
 * @param {unknown} dia
 * @returns {number|null}
 */
const msDoDia = (dia) => {
  if (typeof dia !== 'string') return null;
  const m = DIA.exec(dia.slice(0, 10));
  if (!m) return null;
  const [ano, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(ano, mes - 1, d);
  const r = new Date(t);
  if (r.getUTCFullYear() !== ano || r.getUTCMonth() !== mes - 1 || r.getUTCDate() !== d) return null;
  return t;
};

/**
 * Lê o primeiro campo presente (normalizado ou gravado na linha).
 * @param {any} p @param {string[]} nomes
 */
const campo = (p, nomes) => {
  for (const n of nomes) {
    if (p && Object.prototype.hasOwnProperty.call(p, n) && p[n] !== undefined) return p[n];
  }
  return undefined;
};

/**
 * @typedef {{ original: any, de: number, ate: number|null, cabecas: number, esperadoDiaKg: number|null,
 *   estimada: boolean, fim: string|null, consumoKg: number|null, reajustada: boolean }} PassagemLida
 */

/**
 * A passagem como as contas precisam (dias em ms UTC). Sem `de` válido → null (fica fora).
 * @param {any} p
 * @returns {PassagemLida|null}
 */
const lerPassagem = (p) => {
  if (!p || typeof p !== 'object') return null;
  const de = msDoDia(campo(p, ['de', 'passagem_de']));
  if (de === null) return null;
  const ateBruto = campo(p, ['ate', 'passagem_ate']);
  const ate = ateBruto === null || ateBruto === undefined ? null : msDoDia(ateBruto);
  const cabecas = naoNegativo(campo(p, ['cabecas', 'passagem_cabecas']));
  const porCabeca = num(campo(p, ['esperadoCabDiaKg', 'esperado_cab_dia_kg', 'passagem_esperado_cab_dia_kg']));
  const fim = campo(p, ['fim', 'passagem_fim']);
  const reajuste = campo(p, ['reajuste', 'passagem_reajuste']);
  return {
    original: p,
    de,
    ate: ate !== null && ate < de ? de : ate,
    cabecas,
    esperadoDiaKg: porCabeca === null || porCabeca < 0 ? null : cabecas * porCabeca,
    estimada: campo(p, ['estimada', 'passagem_estimada']) === true,
    fim: typeof fim === 'string' ? fim : null,
    consumoKg: num(campo(p, ['consumoKg', 'consumo_kg', 'passagem_consumo_kg'])),
    reajustada: Boolean(reajuste) && typeof reajuste === 'object',
  };
};

/** @param {unknown} passagens @returns {PassagemLida[]} */
const lerPassagens = (passagens) =>
  (Array.isArray(passagens) ? passagens : []).map(lerPassagem).filter((p) => p !== null);

/** No cocho no dia `t` (ms)? [de, ate), com cabeças. @param {PassagemLida} p @param {number} t */
const presenteEm = (p, t) => p.cabecas > 0 && p.de <= t && (p.ate === null || t < p.ate);

/** Dias que a passagem comeu: [de, ate). @param {PassagemLida} p */
const diasComidos = (p) => (p.ate === null ? 0 : Math.max(0, Math.round((p.ate - p.de) / MS_DIA)));

/**
 * A medição do dia `dia` é no PASTO VAZIO depois que o gado saiu? E quais passagens ela reajusta.
 * `alvos` são as passagens recebidas (os mesmos objetos), em ordem de início.
 * @param {{ passagens: unknown, dia: string }} p
 * @returns {{ elegivel: boolean, alvos: any[] }}
 */
export const medicaoNoPastoVazio = ({ passagens, dia }) => {
  const t = msDoDia(dia);
  const lidas = lerPassagens(passagens);
  if (t === null || !lidas.length || lidas.some((p) => presenteEm(p, t))) return { elegivel: false, alvos: [] };
  const fechadas = lidas.filter((p) => p.ate !== null && p.ate <= t);
  if (!fechadas.length) return { elegivel: false, alvos: [] };
  // Troca dentro do mesmo cocho: a passagem nova começa no dia em que a anterior fechou por troca.
  const inicioDeTroca = new Set(fechadas.filter((p) => p.fim === 'troca_no_cocho').map((p) => p.ate));
  /** Entrou gado novo depois que `p` saiu (e até a medição)? @param {PassagemLida} p */
  const ficouDefinitiva = (p) => lidas.some((q) => q !== p && q.cabecas > 0 && q.de >= /** @type {number} */ (p.ate) && q.de <= t
    && !inicioDeTroca.has(q.de));
  const alvos = fechadas
    .filter((p) => p.fim === 'saiu' && p.estimada && !p.reajustada && diasComidos(p) > 0 && !ficouDefinitiva(p))
    .sort((a, b) => a.de - b.de || /** @type {number} */ (a.ate) - /** @type {number} */ (b.ate));
  return { elegivel: true, alvos: alvos.map((p) => p.original) };
};

/**
 * A sobra medida está FORA da tolerância (15% da base) em relação ao saldo estimado? Sem base > 0,
 * sem sobra ou sem saldo estimado → não (não há como comparar).
 * @param {{ baseKg: unknown, sobraMedidaKg: unknown, saldoEstimadoKg: unknown }} p
 * @returns {{ fora: boolean, limiteKg: number, diferencaKg: number|null }}
 */
export const foraDaTolerancia = ({ baseKg, sobraMedidaKg, saldoEstimadoKg }) => {
  const base = naoNegativo(baseKg);
  const limiteKg = arred(base * TOLERANCIA_REAJUSTE, 4);
  const sobra = num(sobraMedidaKg);
  const saldo = num(saldoEstimadoKg);
  if (!(base > 0) || sobra === null || saldo === null) return { fora: false, limiteKg, diferencaKg: null };
  const diferencaKg = arred(Math.max(0, sobra) - Math.max(0, saldo), 4);
  return { fora: Math.abs(diferencaKg) > limiteKg + EPS, limiteKg, diferencaKg };
};

/**
 * Reajuste da(s) passagem(ns) de quem saiu pela medição no pasto vazio. Dentro da tolerância → mantém
 * (consumo novo = o estimado, diferença 0). Fora → consumo = (ponto medido ou base) − sobra medida −
 * outros consumos já fechados no período, no mínimo 0; diferença = consumo novo − estimado.
 * @param {{ baseKg: unknown, pontoMedidoKg?: unknown, sobraMedidaKg: unknown, saldoEstimadoKg: unknown,
 *   outrosFechadosKg?: unknown, consumoEstimadoKg: unknown }} p
 * @returns {{ reajusta: boolean, consumoNovoKg: number, diferencaKg: number, limiteKg: number }}
 */
export const reajusteDaPassagem = ({ baseKg, pontoMedidoKg = null, sobraMedidaKg, saldoEstimadoKg, outrosFechadosKg = 0, consumoEstimadoKg }) => {
  const estimado = arred(naoNegativo(consumoEstimadoKg), 4);
  const { fora, limiteKg } = foraDaTolerancia({ baseKg, sobraMedidaKg, saldoEstimadoKg });
  if (!fora) return { reajusta: false, consumoNovoKg: estimado, diferencaKg: 0, limiteKg };
  const ponto = num(pontoMedidoKg);
  const referencia = ponto !== null ? Math.max(0, ponto) : naoNegativo(baseKg);
  const consumoNovoKg = arred(Math.max(0, referencia - naoNegativo(sobraMedidaKg) - naoNegativo(outrosFechadosKg)), 4);
  return { reajusta: true, consumoNovoKg, diferencaKg: arred(consumoNovoKg - estimado, 4), limiteKg };
};

/**
 * Divide o consumo novo entre as passagens que saíram antes da mesma medição: a diferença (consumo
 * novo − Σ estimados) vai pelo esperado × dias de cada uma (sem esperado: pelo estimado; sem isso,
 * por igual). Nenhuma fica negativa; a última leva o resto do arredondamento.
 * @param {{ alvos: unknown, consumoNovoKg: unknown }} p
 * @returns {Array<{ alvo: any, deKg: number, paraKg: number, diferencaKg: number }>}
 */
export const dividirReajuste = ({ alvos, consumoNovoKg }) => {
  const lidas = lerPassagens(alvos);
  if (!lidas.length) return [];
  const de = lidas.map((p) => arred(naoNegativo(p.consumoKg), 4));
  const somaDe = de.reduce((t, v) => t + v, 0);
  const total = arred(naoNegativo(consumoNovoKg), 4);
  const diferenca = total - somaDe;
  const pesosEsperado = lidas.map((p) => (p.esperadoDiaKg ?? 0) * diasComidos(p));
  const somaEsperado = pesosEsperado.reduce((t, v) => t + v, 0);
  const pesos = somaEsperado > 0 ? pesosEsperado : somaDe > 0 ? de : lidas.map(() => 1);
  const somaPesos = pesos.reduce((t, v) => t + v, 0);
  /** @type {number[]} */
  const para = [];
  let restante = total;
  lidas.forEach((_, i) => {
    const ultima = i === lidas.length - 1;
    const valor = ultima ? restante : arred(Math.max(0, de[i] + (diferenca * pesos[i]) / somaPesos), 4);
    const limitado = arred(Math.max(0, Math.min(valor, restante)), 4);
    para.push(limitado);
    restante = arred(restante - limitado, 4);
  });
  return lidas.map((p, i) => ({ alvo: p.original, deKg: de[i], paraKg: para[i], diferencaKg: arred(para[i] - de[i], 4) }));
};

/**
 * Relação da passagem (consumo ÷ esperado × dias), 6 casas — a que ensina o fator do grupo no reajuste.
 * Sem esperado ou sem dias → null (não aprende).
 * @param {{ consumoKg: unknown, passagem: unknown }} p
 * @returns {number|null}
 */
export const relacaoDaPassagem = ({ consumoKg, passagem }) => {
  const p = lerPassagem(passagem);
  const consumo = num(consumoKg);
  if (!p || consumo === null || p.esperadoDiaKg === null) return null;
  const esperado = p.esperadoDiaKg * diasComidos(p);
  return esperado > 0 ? arred(Math.max(0, consumo) / esperado, 6) : null;
};

/**
 * Dias que a passagem comeu no cocho ([de, ate); aberta → 0).
 * @param {unknown} passagem
 * @returns {number}
 */
export const diasDaPassagemReajustada = (passagem) => {
  const p = lerPassagem(passagem);
  return p ? diasComidos(p) : 0;
};
