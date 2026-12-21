/**
 * D-PROD-155 (P3-01, rodada 4) — política "custo de aquisição líquido", em
 * BigInt (unidades mínimas da moeda), sem float. É a MESMA conta do
 * `planejarOperacao` do servidor; os dois lados batem com
 * tests/smoke/fixtures/rateioCabecalhoVetores.json. O servidor continua sendo a
 * autoridade: aqui ela serve ao formulário (apontar a linha antes de salvar) e
 * ao backend falso dos testes.
 *
 *  0. D-PROD-652 (etapa 03): desconto e acréscimo DA LINHA (`desconto`/`acrescimo` do item: VALOR, ou PERCENTUAL
 *     do bruto s_i, HALF_UP na moeda) → subtotal da linha (≤ 0 → `item_liquido_nao_positivo`, field `desconto`).
 *  1. Desconto D e acréscimo A GERAIS (valor, ou `desconto_percentual`/`acrescimo_percentual` da soma dos subtotais
 *     elegíveis) são rateados SEPARADAMENTE só entre as ELEGÍVEIS — as mercadorias; sem mercadoria, todas
 *     (D-PROD-652; antes TODAS as linhas, serviços inclusive) —, proporcionais ao subtotal, pelo método dos maiores
 *     restos (empate de resto → menor ordem).
 *  2. líquido do produto = subtotal − d_i + a_i (≤ 0 → `item_liquido_nao_positivo`).
 *  2b. D-PROD-652: despesas de aquisição (`despesas`: valor, critério VALOR ou QUANTIDADE, cobrança NESTE_DOCUMENTO
 *     ou FORA_DO_DOCUMENTO) rateadas entre as MERCADORIAS pelos maiores restos — por VALOR pesa o líquido do produto;
 *     por QUANTIDADE, a quantidade de estoque, só entre unidades iguais (`unidade_estoque` do item; senão
 *     `criterio_quantidade_unidades_diferentes`). As do documento somam no líquido (e nos títulos); as de fora, só
 *     no custo. `valor_desconto_rateado` = desconto da linha + parte do geral; `valor_acrescimo_rateado` = acréscimo
 *     da linha + parte do geral + despesas do documento; valor_liquido = s_i − desconto + acréscimo; Σ = total.
 *  3. Só PAGAR + MERCADORIA: custo_total = líquido + despesas de fora; custo_kg = HALF_UP(custo_total / kg, 8)
 *     (D-PROD-645, as 8 casas da entrada manual) e residuo_custo = HALF_UP(custo_total − kg × custo_kg, 8). Resíduo
 *     acima de max(1 unidade mínima, 0,001 × custo_total) → `custo_kg_nao_representavel` (0,1%; com 8 casas o
 *     resíduo é ≤ kg × 0,000000005, então quase nunca). O resíduo fica FORA do custo do lote.
 * Erros na ordem do servidor: ajuste da linha → líquido → despesas → custo (em cada etapa, a primeira linha).
 */
import { deUnidades, paraUnidades } from './dinheiroDecimal.js';

const CASAS_CUSTO = 8;
const CASAS_QUANTIDADE = 4;
const CASAS_RESIDUO = 8;

/** Divisão HALF_UP de não negativos. @param {bigint} n @param {bigint} d */
const dividirHalfUp = (n, d) => {
  const q = n / d;
  return (n % d) * 2n >= d ? q + 1n : q;
};

/**
 * Maiores restos: cada linha recebe o piso de total × s_i / B; a sobra vai 1
 * unidade por linha às de MAIOR resto (empate → menor ordem). Σ = total exato.
 * Também usado pela inicialização proporcional do rateio POR ITEM (D-PROD-156).
 * @param {bigint} total @param {bigint[]} pesos @returns {bigint[]}
 */
export const maioresRestos = (total, pesos) => {
  const base = pesos.reduce((s, p) => s + p, 0n);
  const linhas = pesos.map((p, i) => ({ i, valor: (total * p) / base, resto: (total * p) % base }));
  let sobra = total - linhas.reduce((s, l) => s + l.valor, 0n);
  const ordem = [...linhas].sort((a, b) => (a.resto === b.resto ? a.i - b.i : a.resto > b.resto ? -1 : 1));
  for (const linha of ordem) {
    if (sobra <= 0n) break;
    linha.valor += 1n;
    sobra -= 1n;
  }
  return linhas.map((l) => l.valor);
};

/** @param {bigint} x */
const abs = (x) => (x < 0n ? -x : x);

const CASAS_PCT = 6;
const CEM_PCT = 100n * 10n ** BigInt(CASAS_PCT);

/**
 * Ajuste (desconto ou acréscimo) sobre a base, em unidades mínimas: VALOR exato; PERCENTUAL HALF_UP.
 * @param {{ tipo: string, valor?: string|null, percentual?: string|null }|null|undefined} ajuste @param {bigint} base @param {number} casas
 */
const valorDoAjuste = (ajuste, base, casas) => {
  if (!ajuste) return 0n;
  if (ajuste.tipo === 'PERCENTUAL') return dividirHalfUp(base * paraUnidades(ajuste.percentual || '0', CASAS_PCT), CEM_PCT);
  return paraUnidades(ajuste.valor || '0', casas);
};

/**
 * @typedef {{ tipo: string, valor?: string|null, percentual?: string|null }} AjusteDaLinha
 * @typedef {{ ordem?: number, tipo_item: string, valor_total: string, quantidade_estoque?: string|null, unidade_estoque?: string|null,
 *   desconto?: AjusteDaLinha|null, acrescimo?: AjusteDaLinha|null }} ItemDoRateio
 * @typedef {{ valor: string, criterio: string, cobranca: string }} DespesaDoRateio
 * @typedef {{
 *   ordem: number,
 *   valor_desconto_item: string,
 *   valor_acrescimo_item: string,
 *   valor_despesas_documento: string,
 *   valor_despesas_externas: string,
 *   valor_desconto_rateado: string,
 *   valor_acrescimo_rateado: string,
 *   valor_liquido: string,
 *   custo_total: string|null,
 *   custo_kg: string|null,
 *   residuo_custo: string|null,
 * }} ItemRateado
 * @typedef {{ field: string, reason: string, details: Record<string, any> }} ErroDoRateio
 */

/**
 * Valores por linha (ajustes, geral, despesas) e custo líquido.
 * @param {{ direcao: string, casas: number, valor_desconto?: string|null, valor_acrescimo?: string|null, desconto_percentual?: string|null,
 *   acrescimo_percentual?: string|null, despesas?: DespesaDoRateio[]|null, itens: ItemDoRateio[] }} entrada
 *   valores em texto canônico (dinheiro na escala da moeda; kg com até 4 casas; percentual com até 6)
 * @returns {{ itens: ItemRateado[], residuo_total: string|null, tem_residuo: boolean, erro: ErroDoRateio|null,
 *   resumo: Record<string, string|null> } | null}
 *   null quando não há base para ratear (sem itens ou algum bruto ≤ 0)
 */
export const ratearCabecalho = ({ direcao, casas, valor_desconto, valor_acrescimo, desconto_percentual, acrescimo_percentual, despesas, itens }) => {
  if (!Array.isArray(itens) || !itens.length) return null;
  const brutos = itens.map((i) => paraUnidades(i.valor_total, casas));
  if (brutos.some((s) => s <= 0n)) return null;
  const ordemDe = (/** @type {number} */ i) => (Number.isInteger(itens[i].ordem) ? /** @type {number} */ (itens[i].ordem) : i + 1);
  const dinheiro = (/** @type {bigint} */ u) => deUnidades(u, casas);
  const ehMercadoria = (/** @type {number} */ i) => itens[i].tipo_item === 'MERCADORIA';
  /** @type {ErroDoRateio|null} */
  let erro = null;

  // 0. ajustes da linha
  const descItem = itens.map((it, i) => valorDoAjuste(it.desconto, brutos[i], casas));
  const acrItem = itens.map((it, i) => valorDoAjuste(it.acrescimo, brutos[i], casas));
  const subtotais = brutos.map((b, i) => b - descItem[i] + acrItem[i]);
  subtotais.forEach((st, i) => {
    if (!erro && st <= 0n) {
      erro = {
        field: 'desconto',
        reason: 'item_liquido_nao_positivo',
        details: {
          colecao: 'itens', indice: i, item_ordem: ordemDe(i), valor_total: dinheiro(brutos[i]), valor_desconto_item: dinheiro(descItem[i]),
          valor_acrescimo_item: dinheiro(acrItem[i]), subtotal: dinheiro(st),
        },
      };
    }
  });
  // 1. geral só entre as elegíveis (as mercadorias; sem mercadoria, todas)
  const mercadorias = itens.map((_, i) => i).filter(ehMercadoria);
  const elegiveis = mercadorias.length ? mercadorias : itens.map((_, i) => i);
  const pesosGeral = elegiveis.map((i) => (subtotais[i] > 0n ? subtotais[i] : 0n));
  const baseGeral = pesosGeral.reduce((t, x) => t + x, 0n);
  const geral = (/** @type {string|null|undefined} */ pct, /** @type {string|null|undefined} */ valor) =>
    pct && paraUnidades(pct, CASAS_PCT) > 0n ? dividirHalfUp(baseGeral * paraUnidades(pct, CASAS_PCT), CEM_PCT) : paraUnidades(valor || '0', casas);
  const descontoGeral = geral(desconto_percentual, valor_desconto);
  const acrescimoGeral = geral(acrescimo_percentual, valor_acrescimo);
  const nasElegiveis = (/** @type {bigint} */ valor) => {
    const porLinha = itens.map(() => 0n);
    if (baseGeral <= 0n) return porLinha;
    maioresRestos(valor, pesosGeral).forEach((v, k) => { porLinha[elegiveis[k]] = v; });
    return porLinha;
  };
  const desconto = nasElegiveis(descontoGeral);
  const acrescimo = nasElegiveis(acrescimoGeral);
  const liquidosProduto = subtotais.map((st, i) => st - desconto[i] + acrescimo[i]);
  const conferirLiquido = (/** @type {number} */ i) => {
    if (erro || liquidosProduto[i] > 0n) return;
    erro = {
      field: 'valor_desconto',
      reason: 'item_liquido_nao_positivo',
      details: {
        colecao: 'itens', indice: i, item_ordem: ordemDe(i), valor_total: dinheiro(brutos[i]), valor_desconto_rateado: dinheiro(descItem[i] + desconto[i]),
        valor_acrescimo_rateado: dinheiro(acrItem[i] + acrescimo[i]), valor_liquido: dinheiro(liquidosProduto[i]),
      },
    };
  };
  // 2b. despesas de aquisição entre as mercadorias. Com despesa, todos os líquidos são conferidos antes (o rateio por
  // valor pesa o líquido); sem despesa, linha a linha com o custo, como o servidor.
  const listaDespesas = Array.isArray(despesas) ? despesas : [];
  if (listaDespesas.length) itens.forEach((_, i) => conferirLiquido(i));
  const despDoc = itens.map(() => 0n);
  const despExt = itens.map(() => 0n);
  listaDespesas.forEach((d, k) => {
    if (erro || !mercadorias.length) return;
    const porQuantidade = d.criterio === 'QUANTIDADE';
    if (porQuantidade) {
      const siglas = [...new Set(mercadorias.map((i) => itens[i].unidade_estoque ?? null))];
      if (siglas.length > 1) {
        erro = { field: 'despesas', reason: 'criterio_quantidade_unidades_diferentes', details: { indice: k, unidades: siglas } };
        return;
      }
    }
    const qtd = (/** @type {number} */ i) => (itens[i].quantidade_estoque ? paraUnidades(itens[i].quantidade_estoque, CASAS_QUANTIDADE) : 0n);
    let pesos = mercadorias.map((i) => (porQuantidade ? qtd(i) : liquidosProduto[i] > 0n ? liquidosProduto[i] : 0n));
    if (pesos.reduce((t, x) => t + x, 0n) <= 0n) pesos = mercadorias.map(qtd);
    if (pesos.reduce((t, x) => t + x, 0n) <= 0n) return;
    const alvo = d.cobranca === 'NESTE_DOCUMENTO' ? despDoc : despExt;
    maioresRestos(paraUnidades(d.valor, casas), pesos).forEach((v, j) => { alvo[mercadorias[j]] += v; });
  });
  const liquidos = liquidosProduto.map((l, i) => l + despDoc[i]);

  // 3. custo (só PAGAR + MERCADORIA). Escala 12: custo × 10^(12−casas) ÷ kg(4) dá o custo em 8 casas; o resíduo (12
  // casas) volta a 8 com HALF_UP (longe do zero no meio, como o Decimal do servidor).
  const fatorLiquido = 10n ** BigInt(12 - casas);
  const umaUnidade = 10n ** BigInt(CASAS_RESIDUO);
  const RELATIVO_8 = 100000n; // 0,001 × 10^8 (limite relativo de 0,1%)
  /** @param {bigint} n 12 casas → 8 casas, HALF_UP longe do zero */
  const para8 = (n) => (n < 0n ? -dividirHalfUp(-n, 10000n) : dividirHalfUp(n, 10000n));
  let residuoTotal = /** @type {bigint|null} */ (null);
  let temResiduo = false;
  const rateados = itens.map((item, i) => {
    conferirLiquido(i);
    let custoTotal = /** @type {string|null} */ (null);
    let custo = /** @type {string|null} */ (null);
    let residuo = /** @type {string|null} */ (null);
    const kg = item.quantidade_estoque ? paraUnidades(item.quantidade_estoque, CASAS_QUANTIDADE) : 0n;
    const custoU = liquidos[i] + despExt[i];
    if (direcao === 'PAGAR' && item.tipo_item === 'MERCADORIA' && kg > 0n && liquidos[i] > 0n) {
      const custo12 = custoU * fatorLiquido;
      const custoKgU = dividirHalfUp(custo12, kg);
      const residuoU = para8(custo12 - kg * custoKgU);
      custoTotal = dinheiro(custoU);
      custo = deUnidades(custoKgU, CASAS_CUSTO);
      residuo = deUnidades(residuoU, CASAS_RESIDUO);
      residuoTotal = (residuoTotal ?? 0n) + residuoU;
      if (residuoU !== 0n) temResiduo = true;
      // |r| > max(10^-casas, 0,001 × custo), em inteiros: os dois lados × 10^(8+casas). |r| vira |residuoU| × 10^casas;
      // 10^-casas vira 10^8; 0,001 × custo vira custo_u × 10^5.
      const limite = umaUnidade > custoU * RELATIVO_8 ? umaUnidade : custoU * RELATIVO_8;
      if (!erro && abs(residuoU) * 10n ** BigInt(casas) > limite) {
        erro = {
          field: 'valor_unitario',
          reason: 'custo_kg_nao_representavel',
          details: {
            colecao: 'itens',
            indice: i,
            item_ordem: ordemDe(i),
            valor_liquido: dinheiro(liquidos[i]),
            ...(despExt[i] > 0n ? { custo_total: custoTotal } : {}),
            quantidade_estoque: deUnidades(kg, CASAS_QUANTIDADE),
            custo_kg: custo,
            residuo_custo: residuo,
          },
        };
      }
    }
    return {
      ordem: ordemDe(i),
      valor_desconto_item: dinheiro(descItem[i]),
      valor_acrescimo_item: dinheiro(acrItem[i]),
      valor_despesas_documento: dinheiro(despDoc[i]),
      valor_despesas_externas: dinheiro(despExt[i]),
      valor_desconto_rateado: dinheiro(descItem[i] + desconto[i]),
      valor_acrescimo_rateado: dinheiro(acrItem[i] + acrescimo[i] + despDoc[i]),
      valor_liquido: dinheiro(liquidos[i]),
      custo_total: custoTotal,
      custo_kg: custo,
      residuo_custo: residuo,
    };
  });
  const soma = (/** @type {bigint[]} */ xs) => xs.reduce((t, x) => t + x, 0n);
  const brutoTotal = soma(brutos);
  const totalDescItens = soma(descItem);
  const totalAcrItens = soma(acrItem);
  const titulos = soma(liquidos);
  const resumo = {
    subtotal_bruto: dinheiro(brutoTotal),
    descontos_itens: dinheiro(totalDescItens),
    acrescimos_itens: dinheiro(totalAcrItens),
    subtotal: dinheiro(brutoTotal - totalDescItens + totalAcrItens),
    desconto_geral: dinheiro(descontoGeral),
    acrescimo_geral: dinheiro(acrescimoGeral),
    valor_liquido_produtos: dinheiro(soma(mercadorias.map((i) => liquidosProduto[i]))),
    despesas_documento: dinheiro(soma(despDoc)),
    despesas_externas: dinheiro(soma(despExt)),
    custo_total_aquisicao: direcao === 'PAGAR' && mercadorias.length ? dinheiro(soma(mercadorias.map((i) => liquidos[i] + despExt[i]))) : null,
    valor_titulos: dinheiro(titulos),
  };
  return { itens: rateados, residuo_total: residuoTotal === null ? null : deUnidades(residuoTotal, CASAS_RESIDUO), tem_residuo: temResiduo, erro, resumo };
};
