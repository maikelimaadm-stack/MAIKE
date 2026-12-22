/**
 * Rebanho por pasto × categoria, etapa 2 — as contas da ENTRADA DE ANIMAIS (compra) e o rótulo automático.
 *
 * Puro: sem banco. O mesmo código está espelhado no app em `src/domain/rebanho/compraDaEntrada.js` (a tela mostra as
 * contas na hora); o teste de paridade confere os dois.
 *
 * Preço em UMA forma (o usuário digita uma; as outras são calculadas):
 *  - `por_cabeca`: R$ por cabeça × cabeças;
 *  - `por_arroba`: R$ por @ × arrobas (peso vivo ÷ divisor, padrão 30);
 *  - `por_kg`: R$ por kg × kg;
 *  - `total`: R$ total.
 * O peso da conta é o da ORIGEM (o da nota/balança do vendedor, que é o que se paga); sem ele, o da chegada.
 * Despesas: frete, comissão e outras. Custo total = preço + despesas.
 */

import { ZERO_F, arredF as arred, comoNumeroF as comoNumero, divF, fr, fracaoDe, menosF, positivoF as positivo, somaF, vezesF } from '../../shared/fracaoExata.js';

export const FORMAS_DE_PRECO = Object.freeze(['por_cabeca', 'por_arroba', 'por_kg', 'total']);
export const DIVISOR_ARROBA_PADRAO = 30;
/** As casas da moeda quando a empresa não diz (Real). */
const CASAS_PADRAO = 2;

/** Tipos da entrada (o `tipo` que já existe no cadastro). Nascimento continua sendo manejo. */
export const TIPOS_DE_ENTRADA = Object.freeze(['Compra', 'Saldo inicial', 'Transferência', 'Ajuste', 'Inventário', 'Outros']);

/**
 * D-PROD-679: a conta é EXATA (`fracaoExata`), sem ponto flutuante, e arredonda uma vez só, no fim, meio para cima
 * (longe do zero), como o motor financeiro. Antes, `Math.round(v × 10^casas)` em `Number` errava o meio: 1,005 dava
 * 1,00 (o certo é 1,01) e 2,5 × 0,41 dava 1,02 (o certo é 1,03). Vale para as contas novas; a edição que não muda a
 * compra não recalcula (`loteService.atualizar`).
 */
/** @typedef {import('../../shared/fracaoExata.js').Fracao} Fracao */

/**
 * As contas da compra.
 * @param {{ linhas?: Array<{ cabecas: number, peso_medio_kg?: number|null, peso_origem_medio_kg?: number|null }>,
 *   cabecas?: number, peso_origem_total_kg?: number|null, peso_chegada_total_kg?: number|null,
 *   preco_forma?: string|null, preco_valor?: number|null, valor_frete?: number|null, valor_comissao?: number|null,
 *   valor_outras_despesas?: number|null, divisor_arroba?: number|null, casas_moeda?: number }} e `casas_moeda`: as casas da
 *   moeda da empresa nos totais (D-PROD-711: guarani não tem centavo, dinar tem três casas)
 */
export function contasDaCompra(e) {
  const linhas = Array.isArray(e?.linhas) ? e.linhas : [];
  /** @param {unknown} v */
  const ouZero = (v) => fracaoDe(v) ?? ZERO_F;
  const cabecasF = linhas.length ? linhas.reduce((s, l) => somaF(s, ouZero(l.cabecas)), ZERO_F) : ouZero(e?.cabecas);
  // peso total: o informado no cabeçalho ou a soma das linhas (peso médio × cabeças)
  /** @param {string} campo @returns {Fracao|null} */
  const somaLinhas = (campo) => {
    if (!linhas.length) return null;
    let total = ZERO_F;
    for (const l of linhas) {
      const p = fracaoDe(l[campo]);
      if (p === null) return null;
      total = somaF(total, vezesF(p, ouZero(l.cabecas)));
    }
    return total;
  };
  const pesoOrigem = fracaoDe(e?.peso_origem_total_kg) ?? somaLinhas('peso_origem_medio_kg');
  const pesoChegada = fracaoDe(e?.peso_chegada_total_kg) ?? somaLinhas('peso_medio_kg');
  const quebraKg = pesoOrigem !== null && pesoChegada !== null ? menosF(pesoOrigem, pesoChegada) : null;
  const quebraPct = quebraKg !== null && positivo(pesoOrigem) ? vezesF(/** @type {Fracao} */ (divF(quebraKg, /** @type {Fracao} */ (pesoOrigem))), fr(100n)) : null;

  const casas = e?.casas_moeda ?? CASAS_PADRAO;
  const divisorInformado = fracaoDe(e?.divisor_arroba);
  const divisorF = divisorInformado !== null && divisorInformado.n !== 0n ? divisorInformado : fr(BigInt(DIVISOR_ARROBA_PADRAO));
  const pesoConta = pesoOrigem ?? pesoChegada;
  const arrobas = pesoConta !== null ? divF(pesoConta, divisorF) : null;

  const forma = FORMAS_DE_PRECO.includes(String(e?.preco_forma)) ? String(e.preco_forma) : null;
  const valor = fracaoDe(e?.preco_valor);
  /** @type {Fracao|null} */
  let precoTotal = null;
  if (forma && valor !== null) {
    if (forma === 'total') precoTotal = valor;
    else if (forma === 'por_cabeca') precoTotal = vezesF(valor, cabecasF);
    else if (forma === 'por_kg') precoTotal = pesoConta !== null ? vezesF(valor, pesoConta) : null;
    else if (forma === 'por_arroba') precoTotal = arrobas !== null ? vezesF(valor, arrobas) : null;
  }
  const despesas = [e?.valor_frete, e?.valor_comissao, e?.valor_outras_despesas].reduce((s, v) => somaF(s, ouZero(v)), ZERO_F);
  const custoTotal = precoTotal !== null ? somaF(precoTotal, despesas) : null;
  /** @param {Fracao|null} total @param {Fracao|null} base */
  const por = (total, base) => (total !== null && positivo(base) ? divF(total, /** @type {Fracao} */ (base)) : null);
  return {
    cabecas: comoNumero(cabecasF),
    peso_origem_total_kg: arred(pesoOrigem, 4),
    peso_chegada_total_kg: arred(pesoChegada, 4),
    quebra_kg: arred(quebraKg, 4),
    quebra_percentual: arred(quebraPct, 2),
    divisor_arroba: comoNumero(divisorF),
    arrobas: arred(arrobas, 4),
    preco_total: arred(precoTotal, casas),
    despesas: arred(despesas, casas),
    custo_total: arred(custoTotal, casas),
    // sem e com despesas
    preco_por_cabeca: arred(por(precoTotal, cabecasF), 4),
    preco_por_arroba: arred(por(precoTotal, arrobas), 4),
    preco_por_kg: arred(por(precoTotal, pesoConta), 4),
    custo_por_cabeca: arred(por(custoTotal, cabecasF), 4),
    custo_por_arroba: arred(por(custoTotal, arrobas), 4),
    custo_por_kg: arred(por(custoTotal, pesoConta), 4),
  };
}

const dataBr = (d) => {
  if (!d) return '';
  const s = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};

/**
 * O rótulo automático da entrada (só para consulta e rastreio; ninguém digita nome de lote):
 * "{Tipo} · {Fornecedor ou cidade/UF} · {dd/mm/aaaa}"; sem fornecedor nem cidade, "{Tipo} · Nº {número} · {data}".
 * @param {{ tipo?: string|null, fornecedor_nome?: string|null, cidade_origem?: string|null,
 *   estado_origem?: string|null, numero_entrada?: string|number|null, data_entrada?: any }} e
 */
export function rotuloDaEntrada(e) {
  const tipo = String(e?.tipo || 'Entrada').trim() || 'Entrada';
  const cidade = [e?.cidade_origem, e?.estado_origem].map((x) => String(x || '').trim()).filter(Boolean).join('/');
  const quem = String(e?.fornecedor_nome || '').trim() || cidade || (e?.numero_entrada ? `Nº ${e.numero_entrada}` : '');
  return [tipo, quem, dataBr(e?.data_entrada)].filter(Boolean).join(' · ').slice(0, 255);
}
