/**
 * Interações — a conta de um documento de compra fecha? (D-PROD-753)
 *
 * itens − desconto + acréscimo + frete + outras despesas = total, e a soma das parcelas = total. Conta exata, sem ponto
 * flutuante. O que o documento não traz fica como "não conferido": nunca vira zero para a conta fechar.
 */
import { ZERO, absoluto, arredondar, comparar, escreverDecimal, lerDecimal, multiplicar, somar, subtrair } from '../plataforma/decimal.js';
import { ehVazio } from '../plataforma/campos.js';

/** @typedef {{ conta: string, linha: number|null, esperado: string, lido: string }} Diferenca */

/**
 * @param {{ itens?: ReadonlyArray<{ quantidade?: any, valor_unitario?: any, total?: any }>, desconto?: any, acrescimo?: any, frete?: any, outras_despesas?: any, total?: any, parcelas?: ReadonlyArray<{ valor?: any }> }} doc
 * @param {{ casas?: number }} [o] casas da moeda do documento
 */
export const conferirContas = (doc, { casas = 2 } = {}) => {
  /** @type {Diferenca[]} */ const diferencas = [];
  /** @type {string[]} */ const naoConferidos = [];
  const ler = (/** @type {any} */ v) => (ehVazio(v) ? null : lerDecimal(v));
  const diferente = (/** @type {string} */ conta, /** @type {number|null} */ linha, /** @type {any} */ esperado, /** @type {any} */ lido) => {
    if (comparar(arredondar(esperado, casas), arredondar(lido, casas)) !== 0) diferencas.push({ conta, linha, esperado: escreverDecimal(arredondar(esperado, casas), casas), lido: escreverDecimal(arredondar(lido, casas), casas) });
  };
  let soma = ZERO;
  let somaCompleta = Boolean(doc.itens?.length);
  (doc.itens ?? []).forEach((item, i) => {
    const q = ler(item.quantidade); const u = ler(item.valor_unitario); const t = ler(item.total);
    if (q && u && t) {
      // O unitário impresso já vem arredondado: a folga é meio centavo dele vezes a quantidade.
      const folga = somar(multiplicar(absoluto(q), { n: 1n, d: 2n * 10n ** BigInt(casas) }), { n: 1n, d: 10n ** BigInt(casas) });
      if (comparar(absoluto(subtrair(multiplicar(q, u), t)), folga) > 0) diferente('item', i + 1, multiplicar(q, u), t);
    } else naoConferidos.push(`item ${i + 1}`);
    const vale = t ?? (q && u ? arredondar(multiplicar(q, u), casas) : null);
    if (vale) soma = somar(soma, vale); else somaCompleta = false;
  });
  const total = ler(doc.total);
  if (total && somaCompleta) {
    const mais = [doc.acrescimo, doc.frete, doc.outras_despesas].map(ler).reduce((a, v) => (v ? somar(/** @type {any} */ (a), v) : a), soma);
    diferente('total', null, subtrair(/** @type {any} */ (mais), ler(doc.desconto) ?? ZERO), total);
  } else naoConferidos.push('total');
  if (doc.parcelas?.length) {
    const ps = doc.parcelas.map((p) => ler(p.valor));
    if (total && ps.every(Boolean)) diferente('parcelas', null, total, ps.reduce((a, v) => somar(/** @type {any} */ (a), /** @type {any} */ (v)), ZERO));
    else naoConferidos.push('parcelas');
  }
  return { fecha: !diferencas.length && !naoConferidos.length, diferencas, naoConferidos };
};
