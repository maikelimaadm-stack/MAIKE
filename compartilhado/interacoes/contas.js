/**
 * Interações — a conta de um documento de compra fecha? (D-PROD-753)
 *
 * itens (com o desconto e o acréscimo de cada linha) − desconto geral + acréscimo geral + frete + outras despesas = total,
 * e a soma das parcelas = total. Conta exata, sem ponto flutuante. O que o documento não traz fica como "não conferido":
 * nunca vira zero para a conta fechar.
 */
import { CEM, ZERO, absoluto, arredondar, comparar, dividir, escreverDecimal, lerDecimal, multiplicar, somar, subtrair } from '../plataforma/decimal.js';
import { ehVazio } from '../plataforma/campos.js';

/** @typedef {{ conta: string, linha: number|null, esperado: string, lido: string }} Diferenca */
/** Desconto ou acréscimo: o valor, ou o percentual sobre a base. @typedef {{ tipo?: string|null, valor?: any, percentual?: any }|string|number|null|undefined} Ajuste */

const ler = (/** @type {any} */ v) => (ehVazio(v) ? null : lerDecimal(v));
/** O ajuste em dinheiro; `null` = sem ajuste. @param {Ajuste} a @param {any} base @param {number} casas */
const emDinheiro = (a, base, casas) => {
  if (a === null || a === undefined || typeof a !== 'object') return ler(a);
  const p = a.tipo === 'VALOR' ? null : ler(a.percentual);
  return p ? arredondar(dividir(multiplicar(base, p), CEM), casas) : ler(a.valor);
};

/**
 * @param {{ itens?: ReadonlyArray<{ quantidade?: any, valor_unitario?: any, total?: any, desconto?: Ajuste, acrescimo?: Ajuste }>, bruto?: any, desconto?: Ajuste, acrescimo?: Ajuste, frete?: any, outras_despesas?: any, total?: any, parcelas?: ReadonlyArray<{ valor?: any }> }} doc
 * @param {{ casas?: number }} [o] casas da moeda do documento
 */
export const conferirContas = (doc, { casas = 2 } = {}) => {
  /** @type {Diferenca[]} */ const diferencas = [];
  /** @type {string[]} */ const naoConferidos = [];
  const diferente = (/** @type {string} */ conta, /** @type {number|null} */ linha, /** @type {any} */ esperado, /** @type {any} */ lido) => {
    if (comparar(arredondar(esperado, casas), arredondar(lido, casas)) !== 0) diferencas.push({ conta, linha, esperado: escreverDecimal(arredondar(esperado, casas), casas), lido: escreverDecimal(arredondar(lido, casas), casas) });
  };
  /** @param {any} base @param {Ajuste} desconto @param {Ajuste} acrescimo */
  const ajustar = (base, desconto, acrescimo) => somar(subtrair(base, emDinheiro(desconto, base, casas) ?? ZERO), emDinheiro(acrescimo, base, casas) ?? ZERO);
  const bruto = ler(doc.bruto);
  let soma = bruto ?? ZERO;
  let somaCompleta = Boolean(doc.itens?.length || bruto);
  (doc.itens ?? []).forEach((item, i) => {
    const q = ler(item.quantidade); const u = ler(item.valor_unitario); const t = ler(item.total);
    if (q && u && t) {
      // O unitário impresso já vem arredondado: a folga é meio centavo dele vezes a quantidade.
      const folga = somar(multiplicar(absoluto(q), { n: 1n, d: 2n * 10n ** BigInt(casas) }), { n: 1n, d: 10n ** BigInt(casas) });
      if (comparar(absoluto(subtrair(multiplicar(q, u), t)), folga) > 0) diferente('item', i + 1, multiplicar(q, u), t);
    } else if (!q || !u) naoConferidos.push(`item ${i + 1}`);
    const vale = t ?? (q && u ? arredondar(multiplicar(q, u), casas) : null);
    if (vale) soma = somar(soma, ajustar(vale, item.desconto, item.acrescimo)); else somaCompleta = false;
  });
  const total = ler(doc.total);
  const calculado = somaCompleta ? [doc.frete, doc.outras_despesas].map(ler).reduce((a, v) => (v ? somar(/** @type {any} */ (a), v) : a), ajustar(soma, doc.desconto, doc.acrescimo)) : null;
  if (total && calculado) diferente('total', null, calculado, total);
  else naoConferidos.push('total');
  if (doc.parcelas?.length) {
    const ps = doc.parcelas.map((p) => ler(p.valor));
    if (total && ps.every(Boolean)) diferente('parcelas', null, total, ps.reduce((a, v) => somar(/** @type {any} */ (a), /** @type {any} */ (v)), ZERO));
    else naoConferidos.push('parcelas');
  }
  return { fecha: !diferencas.length && !naoConferidos.length, diferencas, naoConferidos, calculado: calculado ? escreverDecimal(arredondar(calculado, casas), casas) : null };
};

/**
 * A conta de um corpo do sistema (o lido do papel ou o que vai ser gravado) contra os totais impressos no papel. Os nomes
 * são os que as rotas de compra já usam. Despesa cobrada à parte não está neste papel e fica fora da soma. Corpo sem itens
 * e sem valor não tem conta: `null`.
 * @param {any} corpo @param {{ total?: any }|null|undefined} papel @param {{ casas?: number }} [o]
 */
export const contaDoCorpo = (corpo, papel, o) => {
  const conta = corpo?.financeiro?.documento ?? {};
  const parcelas = corpo?.parcelas ?? conta.parcelas;
  if (!Array.isArray(corpo?.itens) && !Array.isArray(parcelas) && ehVazio(corpo?.valor_bruto)) return null;
  const aParte = (/** @type {any} */ d) => d?.cobranca === 'FORA_DO_DOCUMENTO' || !ehVazio(d?.fornecedor_id) || !ehVazio(d?.documento_numero);
  const geral = (/** @type {string} */ nome) => corpo[`${nome}_geral`] ?? { valor: corpo[`valor_${nome}`], percentual: corpo[`${nome}_percentual`] };
  const despesas = (corpo.despesas ?? []).filter((/** @type {any} */ d) => !ehVazio(d?.valor) && !aParte(d));
  return conferirContas({
    itens: (corpo.itens ?? []).map((/** @type {any} */ i) => ({ quantidade: i.quantidade, valor_unitario: i.valor_unitario ?? i.custo_unitario, desconto: i.desconto, acrescimo: i.acrescimo })),
    bruto: corpo.itens?.length ? null : corpo.valor_bruto, desconto: geral('desconto'), acrescimo: geral('acrescimo'), total: papel?.total, parcelas,
    outras_despesas: despesas.length ? escreverDecimal(despesas.reduce((/** @type {any} */ s, /** @type {any} */ d) => somar(s, lerDecimal(d.valor)), ZERO)) : null,
  }, o);
};
