/**
 * Base compartilhada — períodos em DIA CIVIL (texto AAAA-MM-DD), sem relógio do aparelho.
 *
 * "Hoje" vem de quem chama, já no fuso da propriedade (`hojeNoFuso` / `diaCivil.js`): aqui não há `new Date()` do
 * momento, então a mesma definição com o mesmo "hoje" dá sempre o mesmo período (é o que permite refazer um cálculo).
 */
import { ErroPlataforma } from './erros.js';

const RE_DIA = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_DIA = 86_400_000;

/** @param {unknown} dia */
export const ehDia = (dia) => {
  const m = RE_DIA.exec(typeof dia === 'string' ? dia : '');
  // Ano digitado pela metade (0027) não é uma data.
  if (!m || Number(m[1]) < 1000) return false;
  const t = new Date(`${dia}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === dia;
};
const exigirDia = (dia) => {
  if (!ehDia(dia)) throw new ErroPlataforma('DATA_INVALIDA', 'data fora do formato AAAA-MM-DD');
  return /** @type {string} */ (dia);
};
const emMs = (dia) => Date.parse(`${exigirDia(dia)}T00:00:00Z`);

/** @param {string} dia @param {number} n */
export const somarDias = (dia, n) => {
  const t = new Date(emMs(dia) + n * MS_DIA);
  if (Number.isNaN(t.getTime()) || t.getUTCFullYear() < 1000 || t.getUTCFullYear() > 9999) throw new ErroPlataforma('DATA_INVALIDA', 'data fora do intervalo');
  return t.toISOString().slice(0, 10);
};
/** Dias de `a` até `b` (b − a). @param {string} a @param {string} b */
export const diasEntre = (a, b) => Math.round((emMs(b) - emMs(a)) / MS_DIA);

const dia = (ano, mes, d) => new Date(Date.UTC(ano, mes, d)).toISOString().slice(0, 10);
const partes = (x) => x.split('-').map(Number);
const inicioDoMes = (x) => `${x.slice(0, 7)}-01`;
const fimDoMes = (x) => { const [a, m] = partes(x); return dia(a, m, 0); };
/** Primeiro dia do mês, `n` meses depois. */
const mesesDepois = (x, n) => { const [a, m] = partes(x); return dia(a, m - 1 + n, 1); };

/** Tipos de período que uma definição pode guardar. `dias` só vale em `ultimos_dias` e `proximos_dias`. */
export const TIPOS_PERIODO = Object.freeze([
  'hoje', 'ontem', 'ultimos_dias', 'proximos_dias', 'mes_atual', 'mes_ate_hoje', 'mes_anterior', 'ano_atual', 'ano_ate_hoje', 'ano_anterior', 'intervalo',
]);

/** `campo`: por qual data da lista; sem ele, a que a lista usa sempre. @typedef {{ tipo: string, dias?: number, de?: string, ate?: string, campo?: string }} PeriodoDefinido @typedef {{ de: string, ate: string }} Periodo */

/**
 * Transforma a definição num intervalo fechado de dias.
 * @param {PeriodoDefinido} p @param {string} hoje @returns {Periodo}
 */
export const resolverPeriodo = (p, hoje) => {
  exigirDia(hoje);
  const ano = Number(hoje.slice(0, 4));
  const n = p?.dias;
  const comDias = () => {
    if (!Number.isInteger(n) || /** @type {number} */ (n) < 1 || /** @type {number} */ (n) > 3660) throw new ErroPlataforma('PERIODO_INVALIDO', 'dias do período deve ser de 1 a 3660');
    return /** @type {number} */ (n);
  };
  switch (p?.tipo) {
    case 'hoje': return { de: hoje, ate: hoje };
    case 'ontem': return { de: somarDias(hoje, -1), ate: somarDias(hoje, -1) };
    case 'ultimos_dias': return { de: somarDias(hoje, 1 - comDias()), ate: hoje };
    case 'proximos_dias': return { de: hoje, ate: somarDias(hoje, comDias() - 1) };
    case 'mes_atual': return { de: inicioDoMes(hoje), ate: fimDoMes(hoje) };
    case 'mes_ate_hoje': return { de: inicioDoMes(hoje), ate: hoje };
    case 'mes_anterior': { const de = mesesDepois(hoje, -1); return { de, ate: fimDoMes(de) }; }
    case 'ano_atual': return { de: `${hoje.slice(0, 4)}-01-01`, ate: `${hoje.slice(0, 4)}-12-31` };
    case 'ano_ate_hoje': return { de: `${hoje.slice(0, 4)}-01-01`, ate: hoje };
    case 'ano_anterior': return { de: dia(ano - 1, 0, 1), ate: dia(ano - 1, 11, 31) };
    case 'intervalo': {
      const r = { de: exigirDia(p.de), ate: exigirDia(p.ate) };
      if (r.de > r.ate) throw new ErroPlataforma('PERIODO_INVALIDO', 'o início do período vem depois do fim');
      return r;
    }
    default: throw new ErroPlataforma('PERIODO_INVALIDO', `período desconhecido: ${p?.tipo}`);
  }
};

/** Comparações possíveis entre períodos. */
/** O mesmo pedido de período, e não só as mesmas datas hoje. @param {any} a @param {any} b */
export const mesmoPeriodo = (a, b) => ['tipo', 'dias', 'de', 'ate'].every((k) => (a[k] ?? null) === (b[k] ?? null));

export const TIPOS_COMPARACAO = Object.freeze(['periodo_anterior', 'mesmo_periodo_ano_anterior']);

/** O mesmo dia `n` meses antes; 31 num mês de 30 (ou 29/02) vira o último dia do mês. */
const mesesAntes = (x, n) => {
  const primeiro = mesesDepois(x, -n);
  const ultimo = fimDoMes(primeiro);
  const mesmo = `${primeiro.slice(0, 7)}-${x.slice(8)}`;
  return mesmo > ultimo ? ultimo : mesmo;
};

/**
 * O período de comparação.
 *  - `periodo_anterior`: meses inteiros comparam com o mesmo número de meses inteiros antes; do dia 1 até um dia do mesmo
 *    mês compara com o mês anterior até o mesmo dia; o resto, com o mesmo número de dias logo antes;
 *  - `mesmo_periodo_ano_anterior`: os mesmos dias, um ano antes (29/02 vira 28/02).
 * @param {Periodo} p @param {string} [comparacao] @returns {Periodo}
 */
export const periodoDeComparacao = ({ de, ate }, comparacao = 'periodo_anterior') => {
  if (diasEntre(de, ate) < 0) throw new ErroPlataforma('PERIODO_INVALIDO', 'o início do período vem depois do fim');
  if (comparacao === 'mesmo_periodo_ano_anterior') {
    const fim = ate === fimDoMes(ate) ? fimDoMes(mesesAntes(inicioDoMes(ate), 12)) : mesesAntes(ate, 12);
    return { de: mesesAntes(de, 12), ate: fim };
  }
  if (comparacao !== 'periodo_anterior') throw new ErroPlataforma('PERIODO_INVALIDO', `comparação desconhecida: ${comparacao}`);
  const comecaNoDia1 = de.endsWith('-01');
  if (comecaNoDia1 && ate === fimDoMes(ate)) {
    const [a1, m1] = partes(de);
    const [a2, m2] = partes(ate);
    return { de: mesesDepois(de, -((a2 - a1) * 12 + (m2 - m1) + 1)), ate: somarDias(de, -1) };
  }
  if (comecaNoDia1 && de.slice(0, 7) === ate.slice(0, 7)) return { de: mesesDepois(de, -1), ate: mesesAntes(ate, 1) };
  return { de: somarDias(de, -(diasEntre(de, ate) + 1)), ate: somarDias(de, -1) };
};

/**
 * A comparação de um período que ainda corre: o mesmo trecho do período de antes, até o dia que corresponde a hoje. "Este ano"
 * em 15/06 compara com 01/01 a 15/06 do ano passado. Período que já acabou, ou ainda não começou, compara inteiro.
 * @param {Periodo} p o período inteiro @param {string} hoje @param {string} [comparacao] @returns {Periodo}
 */
export const periodoDeComparacaoAteHoje = (p, hoje, comparacao = 'periodo_anterior') => {
  const antes = periodoDeComparacao(p, comparacao);
  if (p.de > hoje || p.ate <= hoje) return antes;
  const [[a, m], [a0, m0]] = [partes(p.de), partes(antes.de)];
  const corresponde = p.de.slice(8) === antes.de.slice(8) ? mesesAntes(hoje, (a - a0) * 12 + (m - m0)) : somarDias(antes.de, diasEntre(p.de, hoje));
  return { de: antes.de, ate: corresponde < antes.ate ? corresponde : antes.ate };
};

/** O passo seguinte de um eixo de datas. */
const SEGUINTE = Object.freeze(/** @type {Record<string, (v: string) => string>} */ ({
  dia: (v) => somarDias(v, 1),
  mes: (v) => { const [a, m] = v.split('-').map(Number); return m === 12 ? `${String(a + 1).padStart(4, '0')}-01` : `${v.slice(0, 5)}${String(m + 1).padStart(2, '0')}`; },
  ano: (v) => String(Number(v) + 1).padStart(4, '0'),
}));
/** Todos os dias, meses ou anos entre o primeiro e o último; `null` se passar do que cabe. @param {string[]} valores em ordem @param {string} por @param {number} cabem */
export const semBuracos = (valores, por, cabem) => {
  const r = [];
  for (let v = valores[0]; v <= valores[valores.length - 1]; v = SEGUINTE[por](v)) { if (r.length === cabem) return null; r.push(v); }
  return r;
};
