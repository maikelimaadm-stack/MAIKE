/**
 * Unidade Animal (UA) no servidor: CÓPIA da conta de `src/domain/pastagem/unidadeAnimal.js` (a tela). O servidor usa
 * esta cópia na ocupação das áreas; `backend/tests/uaForragem.test.mjs` compara as duas, caso a caso.
 *
 * D-PROD-465: a UA tem UMA regra só, a do proprietário: 1 UA = 450 kg de peso vivo. Grupo sem peso → sem UA (null).
 * Para a forragem, 1 UA come 10 kg de matéria seca (MS) por dia (≈ 2,2% do peso vivo).
 */

/** 1 UA = 450 kg de peso vivo. */
export const KG_POR_UA = 450;
/** 1 UA come 10 kg de MS por dia. */
export const KG_MS_POR_UA_DIA = 10;
/** A regra em uma linha, para legendas. */
export const TEXTO_UA = `1 UA = ${KG_POR_UA} kg`;

/** @param {unknown} v @returns {number|null} */
const positivo = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * UA de UMA cabeça: peso vivo ÷ 450 kg (sem peso → null).
 * @param {{ peso_kg?: unknown }} [animal]
 * @returns {number|null}
 */
export const uaPorCabeca = ({ peso_kg } = {}) => {
  const peso = positivo(peso_kg);
  return peso === null ? null : peso / KG_POR_UA;
};

/**
 * UA total de um grupo (lote/posição): cabeças × peso médio ÷ 450. Sem cabeças → 0; sem peso → null.
 * @param {{ quantidade_cabecas?: unknown, peso_medio_kg?: unknown }} grupo
 * @returns {number|null}
 */
export const uaDoGrupo = (grupo) => {
  const cab = Number(grupo?.quantidade_cabecas) || 0;
  if (cab <= 0) return 0;
  const porCabeca = uaPorCabeca({ peso_kg: grupo?.peso_medio_kg });
  return porCabeca === null ? null : porCabeca * cab;
};

/**
 * Soma de UA de vários grupos. `medidos` = cabeças com UA conhecida (para dizer "sem peso").
 * @param {any[]} grupos
 * @returns {{ ua: number, cabecas: number, medidos: number }}
 */
export const somarUa = (grupos) => {
  let ua = 0;
  let cabecas = 0;
  let medidos = 0;
  for (const g of Array.isArray(grupos) ? grupos : []) {
    const cab = Number(g?.quantidade_cabecas) || 0;
    if (cab <= 0) continue;
    cabecas += cab;
    const u = uaDoGrupo(g);
    if (u !== null) {
      ua += u;
      medidos += cab;
    }
  }
  return { ua, cabecas, medidos };
};
