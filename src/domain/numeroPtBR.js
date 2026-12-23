/**
 * Leitura de número decimal em formato brasileiro (DBT-25, fechado na P1.4).
 *
 * `parseFloat('12,5')` devolve `12`: o parser para na vírgula e **descarta a
 * parte decimal em silêncio**. Numa área de pastagem isso significa gravar 12
 * hectares onde o usuário digitou 12,5 — sem erro, sem aviso, sem rastro.
 *
 * Módulo puro: sem React, sem provider, sem `window`.
 */
import { lerNumeroLocal } from "../lib/dinheiroDecimal.js";
import { digitadoComVirgula } from "../lib/regional/formato.js";

/**
 * O número que a PESSOA digitou, no formato da empresa. É o leitor dos campos de tela.
 *
 * Um ponto que separa grupos de 3 é milhar: `'1.250'` → 1250, `'1.250,50'` → 1250.5. Fora desse lugar, ou começando por
 * zero, é o ponto do teclado do aparelho: `'12.5'` → 12.5, `'0.300'` → 0.3 (DBT-25). Em empresa com ponto decimal vale
 * o espelho (`'1,250'` → 1250; `'1.250'` → 1.25). Vazio, texto ou milhar fora do lugar (`'1.2,3'`) → `null`.
 *
 * NUNCA passe aqui um valor que veio do servidor ou do banco: `'12.500'` gravado é 12,5 e viraria 12500. O campo é
 * preenchido com `decimalNoCampo` e só então lido aqui; valor canônico em texto é `Number(...)`.
 *
 * @param {unknown} valor texto do campo (um número já numérico passa direto)
 * @returns {number|null}
 */
export const lerDigitado = (valor) => {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  const texto = String(valor ?? '').trim();
  const negativo = texto.startsWith('-');
  const lido = lerNumeroLocal(negativo ? texto.slice(1) : texto, undefined, { inteiros: 15, casas: 20 });
  if (!lido.ok) return null;
  return negativo ? -Number(lido.valor) : Number(lido.valor);
};

/**
 * Converte texto em número, aceitando vírgula **ou** ponto como separador
 * decimal. O ponto sozinho é SEMPRE decimal (`'12.500'` → 12.5): serve para
 * valor que pode ser canônico. O que a pessoa digita num campo é `lerDigitado`.
 *
 * Regras, todas exercitadas por teste:
 *
 * - `'12,5'` e `'12.5'` → `12.5`;
 * - `'1.234,56'` → `1234.56` — o ponto é separador de milhar quando existe
 *   vírgula depois dele;
 * - `''`, `'   '`, `null` e `undefined` → `null` (campo opcional em branco);
 * - texto sem número → `null`, nunca `NaN`: `NaN` atravessa comparação e
 *   `JSON.stringify` sem reclamar e vira `null` no servidor de qualquer jeito,
 *   só que mais tarde e sem explicação;
 * - número já numérico passa direto;
 * - empresa com ponto decimal (D-PROD-711): `'1,234.5'` → `1234.5` e `'1,234'` → `1234`.
 *
 * @param {unknown} valor
 * @returns {number|null}
 */
export const parseDecimalPtBR = (valor) => {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (valor === null || valor === undefined) return null;

  const texto = digitadoComVirgula(String(valor).trim());
  if (!texto) return null;

  const temVirgula = texto.includes(',');
  // Com vírgula presente, o ponto só pode ser separador de milhar.
  const normalizado = temVirgula ? texto.replace(/\./g, '').replace(',', '.') : texto;

  const numero = Number(normalizado);
  return Number.isFinite(numero) ? numero : null;
};

/**
 * Mesma leitura, arredondada para inteiro.
 *
 * `parseInt('12,5')` também para na vírgula, mas ali o resultado — 12 — é o
 * pretendido. O que muda é `'1.234'`: `parseInt` devolvia 1.
 *
 * @param {unknown} valor
 * @returns {number|null}
 */
export const parseInteiroPtBR = (valor) => {
  const numero = parseDecimalPtBR(valor);
  return numero === null ? null : Math.trunc(numero);
};
