/**
 * D-PROD-257 (Estoque → Entradas) — regras PURAS da entrada manual documentada: naturezas do motivo,
 * normalização do corpo, custo zero e fingerprint. Sem banco.
 * D-PROD-259: o motivo vem do CADASTRO (`motivo_id`); a natureza dele (SALDO_IMPLANTACAO | ENTRADA) é
 * gravada em `motivo` e decide as regras. A entrada ganha fornecedor, centros e, por item, lote e validade. A origem do motor da entrada
 * NUNCA aparece aqui: quem a conhece é o motor (P7 da D-PROD-177), por `aplicarEntradaDocumentada`.
 */
import { resolverUnidade } from '../produtos/produtoUnidadesConversao.js';
import { AppError } from '../../shared/errors/AppError.js';
import { CASAS_CUSTO, CASAS_CUSTO_UNITARIO, CASAS_PERCENTUAL, CASAS_QUANTIDADE, Dec, ZERO, arredondar, dec, piso, somar, unidadeMinima } from '../financeiro/decimalFinanceiro.js';
import { invalido, textoDoCorpo } from '../gestao/gestaoComum.js';
import { diaDoCorpo } from '../patrimonio/patrimonioComum.js';
import { TIPO_VALOR, distribuir, normalizarAjuste, valorDoAjuste } from '../financeiro/valoresAquisicao.js';

export const ENTIDADE = 'EntradaEstoque';
export const TIPO_CRIAR = 'estoque_entrada_criar';
export const TIPO_EXCLUIR = 'estoque_entrada_excluir';
/** D-PROD-271: a edição com substituição (estorno + lançamento novo) é idempotente por `operation_id`. */
export const TIPO_EDITAR = 'estoque_entrada_editar';

/** D-PROD-271: os 2 modos da edição (o mesmo domínio do CHECK de `EntradaEstoqueEvento.modo`). */
export const MODO_METADADOS = 'METADADOS';
export const MODO_SUBSTITUICAO = 'SUBSTITUICAO';
/** D-PROD-271: qualquer um destes no corpo do PATCH faz da edição uma SUBSTITUIÇÃO (o corpo é a versão nova completa). */
export const CAMPOS_FISICOS = Object.freeze(['motivo_id', 'data_entrada', 'fornecedor_id', 'documento_numero', 'centro_custo_id', 'centro_resultado_id', 'itens', 'despesas', 'desconto_geral', 'acrescimo_geral']);

/** D-PROD-672: os ajustes da linha e os gerais da entrada (desconto e acréscimo, em valor ou percentual). */
export const AJUSTES_DA_LINHA = Object.freeze(['desconto', 'acrescimo']);
export const AJUSTES_GERAIS = Object.freeze(['desconto_geral', 'acrescimo_geral']);

/** D-PROD-576: os tipos de despesa da entrada e os critérios do rateio (o mesmo domínio do CHECK de `EntradaEstoqueDespesa`). */
export const TIPOS_DESPESA = Object.freeze(['FRETE', 'SEGURO', 'IMPOSTO', 'DESCARGA', 'OUTRA']);
export const CRITERIO_VALOR = 'VALOR';
export const CRITERIO_QUANTIDADE = 'QUANTIDADE';
export const CRITERIOS_RATEIO = Object.freeze([CRITERIO_VALOR, CRITERIO_QUANTIDADE]);
export const MAX_DESPESAS = 20;
const TAMANHO_DESCRICAO_DESPESA = 120;
/** D-PROD-576: a fatura que chega depois (POST /estoque/entradas/:id/despesas) é idempotente por `operation_id`. */
export const TIPO_DESPESAS = 'estoque_entrada_despesas';

export const STATUS_CONFIRMADA = 'CONFIRMADA';
export const STATUS_EXCLUIDA = 'EXCLUIDA';

/** D-PROD-259: as 2 NATUREZAS do motivo (CHECK do banco). O nome do motivo é do cadastro. */
export const MOTIVO_IMPLANTACAO = 'SALDO_IMPLANTACAO';
export const MOTIVO_ENTRADA = 'ENTRADA';
export const NATUREZAS = Object.freeze([MOTIVO_IMPLANTACAO, MOTIVO_ENTRADA]);

/** Sufixo do `tipo_detalhado` do movimento, por natureza; o texto do movimento leva o nome do motivo. */
export const ROTULOS_DA_NATUREZA = Object.freeze({
  [MOTIVO_IMPLANTACAO]: { slug: 'saldo_implantacao', texto: 'Entrada de saldo de implantação do estoque' },
  [MOTIVO_ENTRADA]: { slug: 'manual', texto: 'Entrada manual' },
});

export const MOTIVO_ACAO_MINIMO = 3;
const TAMANHO_LOTE = 64;
export const MAX_ITENS = 50;

export const PADRAO_DECIMAL = /^\d{1,10}(\.\d{1,4})?$/;
/** D-PROD-552: o custo unitário aceita até 8 casas (DECIMAL(18,8)); a quantidade continua com 4 (`PADRAO_DECIMAL`). */
export const PADRAO_CUSTO = /^\d{1,10}(\.\d{1,8})?$/;
export const PADRAO_OPERATION_ID = /^[A-Za-z0-9_.:-]{8,128}$/;
const DECIMAIS_DO_CORPO = Object.freeze(['quantidade', 'custo_unitario']);

const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const tamanho = (t) => [...t].length;

/** Decimal só como TEXTO (nunca número do JSON, já corrompido pelo float). Roda no `preValidation`. @param {unknown} corpo */
export const recusarCoercaoEntrada = (corpo) => {
  if (!ehObjeto(corpo)) return;
  const c = /** @type {Record<string, any>} */ (corpo);
  const itens = Array.isArray(c.itens) ? c.itens : [];
  for (const item of itens) {
    if (!ehObjeto(item)) continue;
    for (const chave of DECIMAIS_DO_CORPO) {
      const v = item[chave];
      if (v !== undefined && v !== null && typeof v !== 'string') {
        throw new AppError('REQUEST_VALIDATION_FAILED', `${chave} deve ser texto decimal (ex.: "80.5"), nunca número`, {
          details: { field: chave, reason: 'valor_deve_ser_texto', campo: chave },
        });
      }
    }
  }
  // D-PROD-672: o valor e o percentual dos ajustes (da linha e gerais) também só como texto.
  const ajustes = [...AJUSTES_GERAIS.map((k) => [c[k], k]), ...itens.flatMap((it) => (ehObjeto(it) ? AJUSTES_DA_LINHA.map((k) => [it[k], k]) : []))];
  for (const [a, campo] of ajustes) {
    if (!ehObjeto(a)) continue;
    for (const chave of ['valor', 'percentual']) {
      const v = a[chave];
      if (v !== undefined && v !== null && typeof v !== 'string') {
        throw new AppError('REQUEST_VALIDATION_FAILED', `${campo}.${chave} deve ser texto decimal (ex.: "10.5"), nunca número`, {
          details: { field: campo, reason: 'valor_deve_ser_texto', campo: chave },
        });
      }
    }
  }
  // D-PROD-576: o valor da despesa também só como texto.
  for (const d of Array.isArray(c.despesas) ? c.despesas : []) {
    if (!ehObjeto(d)) continue;
    if (d.valor !== undefined && d.valor !== null && typeof d.valor !== 'string') {
      throw new AppError('REQUEST_VALIDATION_FAILED', 'valor deve ser texto decimal (ex.: "80.5"), nunca número', {
        details: { field: 'valor', reason: 'valor_deve_ser_texto', campo: 'valor' },
      });
    }
  }
};

/** Chave de identidade do documento: aparada e em maiúsculas (a normalização da P3). @param {string|null|undefined} t */
export const chaveDoDocumento = (t) => (typeof t === 'string' && t.trim() ? t.trim().toUpperCase() : null);

/**
 * Custo zero: só com a declaração explícita `custo_zero = true` (D-PROD-259: o motivo do cadastro já diz
 * por quê; não há mais justificativa obrigatória). Custo > 0 com `custo_zero` é incoerente.
 * @param {{ custo_unitario: string, custo_zero: boolean }} p
 */
export const conferirCustoZero = (p) => {
  const zero = dec(p.custo_unitario).eq(0);
  if (!zero) {
    if (p.custo_zero) throw new AppError('ENTRADA_ESTOQUE_CUSTO_ZERO', 'custo_zero só vale com custo zero; nada foi gravado', { details: { field: 'custo_unitario', reason: 'custo_zero_com_custo' } });
    return;
  }
  if (!p.custo_zero) {
    throw new AppError('ENTRADA_ESTOQUE_CUSTO_ZERO', 'custo zero exige a declaração explícita; informe o custo ou marque "sem custo"; nada foi gravado', {
      details: { field: 'custo_unitario', reason: 'custo_zero_nao_declarado' },
    });
  }
};

const decimalDoCorpo = (valor, campo, indice, padrao = PADRAO_DECIMAL, casas = CASAS_QUANTIDADE) => {
  if (typeof valor !== 'string' || !padrao.test(valor)) {
    throw invalido(`${campo} tem formato inválido`, { field: campo, reason: 'formato', indice });
  }
  return dec(valor).toFixed(casas);
};

const idOpcional = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * D-PROD-576 — despesas da entrada (frete, seguro, imposto, descarga, outra) → lista normalizada, na ordem. Ausente →
 * `undefined` (na criação vale nenhuma; na edição, as vigentes ficam); `[]` → nenhuma. O critério padrão é o VALOR.
 * @param {unknown} bruto
 * @returns {Array<{ tipo: string, descricao: string|null, valor: string, criterio: string, fornecedor_id: string|null, documento_numero: string|null }>|undefined}
 */
export const normalizarDespesas = (bruto) => {
  if (bruto === undefined) return undefined;
  if (bruto === null) return [];
  if (!Array.isArray(bruto) || bruto.length > MAX_DESPESAS) throw invalido(`informe até ${MAX_DESPESAS} despesas`, { field: 'despesas', reason: 'quantidade_de_despesas' });
  return bruto.map((d, indice) => {
    const x = /** @type {Record<string, any>} */ (ehObjeto(d) ? d : {});
    const tipo = typeof x.tipo === 'string' ? x.tipo.trim().toUpperCase() : '';
    if (!TIPOS_DESPESA.includes(tipo)) throw invalido('tipo de despesa inválido (frete, seguro, imposto, descarga ou outra)', { field: 'tipo', reason: 'tipo_despesa', indice });
    const criterio = x.criterio === undefined || x.criterio === null ? CRITERIO_VALOR : typeof x.criterio === 'string' ? x.criterio.trim().toUpperCase() : '';
    if (!CRITERIOS_RATEIO.includes(criterio)) throw invalido('critério do rateio inválido (por valor ou por quantidade)', { field: 'criterio', reason: 'criterio', indice });
    const valor = decimalDoCorpo(x.valor, 'valor', indice, PADRAO_DECIMAL, CASAS_CUSTO);
    if (!dec(valor).gt(0)) throw new AppError('ENTRADA_ESTOQUE_INVALIDA', 'o valor da despesa deve ser maior que zero; nada foi gravado', { details: { field: 'valor', reason: 'despesa_zero', indice } });
    const descricao = textoDoCorpo(x.descricao, 'descricao') ?? null;
    if (descricao && tamanho(descricao) > TAMANHO_DESCRICAO_DESPESA) throw invalido(`a descrição da despesa passa de ${TAMANHO_DESCRICAO_DESPESA} caracteres`, { field: 'descricao', reason: 'tamanho', indice });
    if (tipo === 'OUTRA' && !descricao) throw invalido('descreva a despesa do tipo "outra"', { field: 'descricao', reason: 'obrigatorio', indice });
    const documento = textoDoCorpo(x.documento_numero, 'documento_numero') ?? null;
    if (documento && tamanho(documento) > 64) throw invalido('o documento da despesa passa de 64 caracteres', { field: 'documento_numero', reason: 'tamanho', indice });
    return { tipo, descricao, valor, criterio, fornecedor_id: idOpcional(x.fornecedor_id), documento_numero: documento };
  });
};

/** D-PROD-576: as duas listas de despesas são iguais (na ordem)? */
export const mesmasDespesas = (a, b) => a.length === b.length && a.every((x, i) => {
  const y = b[i];
  return x.tipo === y.tipo && (x.descricao ?? null) === (y.descricao ?? null) && dec(x.valor).eq(dec(y.valor)) && x.criterio === y.criterio
    && (x.fornecedor_id ?? null) === (y.fornecedor_id ?? null) && (x.documento_numero ?? null) === (y.documento_numero ?? null);
});

/**
 * D-PROD-576 — RATEIO das despesas entre as linhas: cada despesa é dividida pelo peso de cada linha — o valor da linha
 * (`valor_total`, o digitado) no critério VALOR, a quantidade na unidade de estoque no critério QUANTIDADE. Se no VALOR
 * todas as linhas valem zero (todas "sem custo"), divide pela quantidade. Em 4 casas, sem sobra nem falta: cada parte
 * é truncada e os centésimos de centavo que faltam vão, um a um, às linhas de maior resto (empate: a primeira).
 * Devolve a parte de cada linha (soma de todas as despesas), na ordem das linhas.
 * @param {Array<{ valor_total: any, valor_liquido?: any, quantidade_estoque: any }>} linhas
 * @param {Array<{ valor: any, criterio: string }>} despesas
 * @returns {import('decimal.js').default[]}
 */
export const ratearDespesas = (linhas, despesas) => {
  const partes = linhas.map(() => ZERO);
  if (!linhas.length) return partes;
  const unidade = unidadeMinima(CASAS_CUSTO);
  for (const d of despesas) {
    // D-PROD-672: no critério VALOR pesa o LÍQUIDO da linha (com desconto e acréscimo); sem ajuste é o `valor_total`.
    let pesos = linhas.map((l) => dec(d.criterio === CRITERIO_QUANTIDADE ? l.quantidade_estoque : l.valor_liquido ?? l.valor_total));
    let total = somar(pesos);
    if (!total.gt(0)) {
      pesos = linhas.map((l) => dec(l.quantidade_estoque));
      total = somar(pesos);
    }
    const valor = dec(d.valor);
    const exatas = pesos.map((p) => valor.times(p).dividedBy(total));
    const baixas = exatas.map((x) => piso(x, CASAS_CUSTO));
    const faltam = valor.minus(somar(baixas)).dividedBy(unidade).toDecimalPlaces(0, Dec.ROUND_HALF_UP).toNumber();
    const ordem = exatas.map((x, i) => ({ i, resto: x.minus(baixas[i]) })).sort((a, b) => b.resto.comparedTo(a.resto) || a.i - b.i);
    for (let k = 0; k < faltam; k += 1) {
      const i = ordem[k % ordem.length].i;
      baixas[i] = baixas[i].plus(unidade);
    }
    for (const [i, b] of baixas.entries()) partes[i] = partes[i].plus(b);
  }
  return partes;
};

// ─── desconto e acréscimo (D-PROD-672) ──────────────────────────────────────

/**
 * D-PROD-672 — ajuste do corpo (`{ tipo: 'VALOR', valor }` | `{ tipo: 'PERCENTUAL', percentual }` | nulo) → `{ tipo,
 * informado }` com o informado canônico em 6 casas, ou `null` (nenhum; zero também é nenhum). O valor cabe nas 4 casas
 * do Estoque; o percentual, de 0 a 100 (`valoresAquisicao.normalizarAjuste`).
 * @param {unknown} bruto @param {string} field @param {number} [indice]
 * @returns {{ tipo: string, informado: string } | null}
 */
export const ajusteDoCorpo = (bruto, field, indice) => {
  let a;
  try {
    a = normalizarAjuste(bruto, field);
  } catch (erro) {
    const x = /** @type {any} */ (erro);
    if (indice !== undefined && x?.details) x.details = { ...x.details, indice };
    throw erro;
  }
  if (!a) return null;
  if (a.tipo === TIPO_VALOR && a.informado.decimalPlaces() > CASAS_CUSTO) {
    throw invalido(`o valor de ${field} tem mais de ${CASAS_CUSTO} casas`, { field, reason: 'casas_decimais_excedidas', casas: CASAS_CUSTO, ...(indice !== undefined ? { indice } : {}) });
  }
  return { tipo: a.tipo, informado: a.informado.toFixed(CASAS_PERCENTUAL) };
};

/** Os dois ajustes são iguais? (nulo = nenhum). @param {{ tipo: string, informado: any }|null|undefined} a @param {{ tipo: string, informado: any }|null|undefined} b */
export const mesmoAjuste = (a, b) => (!a && !b) || (Boolean(a) && Boolean(b) && a?.tipo === b?.tipo && dec(a?.informado).eq(dec(b?.informado)));

/** O ajuste gravado (tipo + informado) → a forma normalizada, ou `null`. @param {any} tipo @param {any} informado */
export const ajusteGravado = (tipo, informado) => (tipo ? { tipo, informado: dec(informado).toFixed(CASAS_PERCENTUAL) } : null);

/** O ajuste normalizado → a forma do corpo (para o detalhe e o snapshot). @param {{ tipo: string, informado: any }|null} a */
export const ajusteParaCorpo = (a) => {
  if (!a) return null;
  return a.tipo === TIPO_VALOR ? { tipo: a.tipo, valor: dec(a.informado).toFixed(CASAS_CUSTO) } : { tipo: a.tipo, percentual: dec(a.informado).toFixed(CASAS_PERCENTUAL) };
};

/**
 * D-PROD-672 — a conta dos ajustes da entrada, PURA e nas 4 casas do Estoque (as mesmas regras da compra na Central):
 *  1. bruto da linha = `valor_total` (quantidade × custo unitário digitado);
 *  2. desconto e acréscimo DA LINHA: em valor, ou em percentual sobre o BRUTO (HALF_UP em 4 casas);
 *  3. subtotal = bruto − desconto da linha + acréscimo da linha;
 *  4. desconto e acréscimo GERAIS: em valor, ou em percentual sobre a soma dos subtotais das linhas com custo; rateados
 *     entre elas proporcionais ao subtotal, pelos maiores restos em 0,0001 (empate → a primeira);
 *  5. líquido = subtotal − desconto geral rateado + acréscimo geral rateado; tem de ser > 0 (a linha "sem custo" fica em 0).
 * A linha "sem custo" (`custo_zero`) não aceita ajuste (400) e não entra no rateio do geral. Sem nenhum ajuste, o
 * líquido de cada linha é o próprio `valor_total` e `ajustada` é falso: nada muda na conta de sempre.
 * @param {Array<{ valor_total: any, custo_zero?: boolean, desconto?: any, acrescimo?: any }>} linhas
 * @param {{ desconto_geral?: any, acrescimo_geral?: any }} [geral]
 */
export const calcularAjustes = (linhas, geral = {}) => {
  const descontoGeral = geral.desconto_geral ?? null;
  const acrescimoGeral = geral.acrescimo_geral ?? null;
  const calc = linhas.map((l, indice) => {
    const bruto = dec(l.valor_total);
    if (l.custo_zero && (l.desconto || l.acrescimo)) {
      throw invalido('a linha sem custo não tem desconto nem acréscimo', { field: l.desconto ? 'desconto' : 'acrescimo', reason: 'ajuste_em_custo_zero', indice });
    }
    const descontoItem = valorDoAjuste(l.desconto ?? null, bruto, CASAS_CUSTO, 'desconto');
    const acrescimoItem = valorDoAjuste(l.acrescimo ?? null, bruto, CASAS_CUSTO, 'acrescimo');
    return { bruto, descontoItem, acrescimoItem, subtotal: bruto.minus(descontoItem).plus(acrescimoItem) };
  });
  const elegiveis = linhas.map((l, i) => (l.custo_zero ? -1 : i)).filter((i) => i >= 0);
  const baseGeral = somar(elegiveis.map((i) => calc[i].subtotal));
  const rateio = (ajuste, field) => {
    const partes = linhas.map(() => ZERO);
    if (!ajuste) return { valor: null, partes };
    if (!elegiveis.length || !baseGeral.gt(0)) {
      throw new AppError('ENTRADA_ESTOQUE_INVALIDA', `${field === 'desconto_geral' ? 'o desconto geral' : 'o acréscimo geral'} precisa de ao menos uma linha com custo; nada foi gravado`, {
        details: { field, reason: 'ajuste_geral_sem_linha' },
      });
    }
    const valor = valorDoAjuste(ajuste, baseGeral, CASAS_CUSTO, field);
    const daLinha = distribuir(valor, elegiveis.map((i) => calc[i].subtotal), CASAS_CUSTO);
    elegiveis.forEach((i, j) => { partes[i] = daLinha[j]; });
    return { valor, partes };
  };
  const dg = rateio(descontoGeral, 'desconto_geral');
  const ag = rateio(acrescimoGeral, 'acrescimo_geral');
  const porLinha = calc.map((c, indice) => {
    const valorDesconto = c.descontoItem.plus(dg.partes[indice]);
    const valorAcrescimo = c.acrescimoItem.plus(ag.partes[indice]);
    const liquido = c.subtotal.minus(dg.partes[indice]).plus(ag.partes[indice]);
    const ajustada = valorDesconto.gt(0) || valorAcrescimo.gt(0);
    if (ajustada && !liquido.gt(0)) {
      throw new AppError('ENTRADA_ESTOQUE_INVALIDA', 'o desconto deixa a linha com valor líquido zero ou negativo; reduza o desconto; nada foi gravado', {
        details: { field: 'desconto', reason: 'liquido_nao_positivo', indice, liquido: liquido.toFixed(CASAS_CUSTO) },
      });
    }
    return {
      bruto: c.bruto, descontoItem: c.descontoItem, acrescimoItem: c.acrescimoItem, subtotal: c.subtotal,
      descontoGeral: dg.partes[indice], acrescimoGeral: ag.partes[indice], valorDesconto, valorAcrescimo, liquido, ajustada,
    };
  });
  const soma = (k) => somar(porLinha.map((x) => x[k]));
  return {
    linhas: porLinha,
    valorDescontoGeral: dg.valor,
    valorAcrescimoGeral: ag.valor,
    resumo: {
      subtotal_bruto: soma('bruto'), descontos_itens: soma('descontoItem'), acrescimos_itens: soma('acrescimoItem'), subtotal: soma('subtotal'),
      desconto_geral: dg.valor ?? ZERO, acrescimo_geral: ag.valor ?? ZERO, valor_liquido_produtos: soma('liquido'),
    },
  };
};

/**
 * D-PROD-576 — o efeito da linha COM a parte das despesas: o valor que entra no estoque (`valorMovimento` = valor digitado
 * + parte) e o custo da camada (`custoKg` = valorMovimento ÷ quantidade na unidade de estoque, 8 casas). Sem despesa, o
 * custo é o de sempre (`efeitoDoItem`), sem nenhuma conta nova.
 * @param {{ quantidadeEstoque: any, custoKg: any, valorTotal: any, valorLiquido?: any, ajustada?: boolean }} ef @param {any} parte
 */
export const efeitoComDespesas = (ef, parte) => {
  const p = dec(parte ?? 0);
  // D-PROD-672: a linha com desconto ou acréscimo parte do LÍQUIDO (custo = (líquido + despesas) ÷ quantidade de estoque).
  const ajustada = ef.ajustada === true;
  if (!p.gt(0) && !ajustada) return { custoKg: dec(ef.custoKg), valorMovimento: dec(ef.valorTotal), parte: null };
  const valorMovimento = dec(ajustada ? ef.valorLiquido : ef.valorTotal).plus(p);
  return { custoKg: arredondar(valorMovimento.dividedBy(dec(ef.quantidadeEstoque)), CASAS_CUSTO_UNITARIO), valorMovimento, parte: p.gt(0) ? p : null };
};

/** Corpo da criação → entrada normalizada (texto higienizado, decimais canônicos). @param {unknown} corpo */
export const normalizarCriacao = (corpo) => {
  const c = /** @type {Record<string, any>} */ (corpo ?? {});
  if (typeof c.operation_id !== 'string' || !PADRAO_OPERATION_ID.test(c.operation_id)) {
    throw invalido('operation_id inválido', { field: 'operation_id', reason: 'formato' });
  }
  const motivoId = idOpcional(c.motivo_id);
  if (!motivoId) throw invalido('escolha o motivo da entrada', { field: 'motivo_id', reason: 'obrigatorio' });
  const dataEntrada = diaDoCorpo(c.data_entrada, 'data_entrada');
  if (!dataEntrada) throw invalido('data_entrada é obrigatória', { field: 'data_entrada' });
  const documento = textoDoCorpo(c.documento_numero, 'documento_numero') ?? null;
  const observacao = textoDoCorpo(c.observacao, 'observacao') ?? null;
  if (documento && tamanho(documento) > 64) throw invalido('documento_numero passa de 64 caracteres', { field: 'documento_numero', reason: 'tamanho' });
  const bruto = Array.isArray(c.itens) ? c.itens : [];
  if (!bruto.length || bruto.length > MAX_ITENS) throw invalido(`informe de 1 a ${MAX_ITENS} itens`, { field: 'itens', reason: 'quantidade_de_itens' });
  const itens = bruto.map((i, indice) => {
    const it = /** @type {Record<string, any>} */ (i ?? {});
    // D-PROD-288 / D-PROD-371: a unidade de estoque do produto (KG, L, SC, UN...) ou a sigla de uma unidade de conversão
    // dele (conferida contra o cadastro depois).
    if (typeof it.unidade !== 'string' || !it.unidade.trim() || it.unidade.trim().length > 8) throw invalido('unidade inválida (a de estoque ou uma unidade de conversão do produto)', { field: 'unidade', reason: 'unidade', indice });
    it.unidade = it.unidade.trim().toUpperCase();
    const quantidade = decimalDoCorpo(it.quantidade, 'quantidade', indice);
    if (!dec(quantidade).gt(0)) throw new AppError('ENTRADA_ESTOQUE_INVALIDA', 'a quantidade deve ser maior que zero; nada foi gravado', { details: { field: 'quantidade', reason: 'quantidade_zero', indice } });
    const custo = decimalDoCorpo(it.custo_unitario, 'custo_unitario', indice, PADRAO_CUSTO, CASAS_CUSTO_UNITARIO);
    const custo_zero = it.custo_zero === true;
    conferirCustoZero({ custo_unitario: custo, custo_zero });
    const lote = textoDoCorpo(it.lote_fabricante, 'lote_fabricante') ?? null;
    if (lote && tamanho(lote) > TAMANHO_LOTE) throw invalido(`o lote passa de ${TAMANHO_LOTE} caracteres`, { field: 'lote_fabricante', reason: 'tamanho', indice });
    const validade = diaDoCorpo(it.data_validade, 'data_validade') ?? null;
    // D-PROD-672: desconto e acréscimo da linha (nunca na linha "sem custo").
    const desconto = ajusteDoCorpo(it.desconto, 'desconto', indice);
    const acrescimo = ajusteDoCorpo(it.acrescimo, 'acrescimo', indice);
    if (custo_zero && (desconto || acrescimo)) {
      throw invalido('a linha sem custo não tem desconto nem acréscimo', { field: desconto ? 'desconto' : 'acrescimo', reason: 'ajuste_em_custo_zero', indice });
    }
    return {
      produto_id: it.produto_id, local_estoque_id: it.local_estoque_id, unidade: it.unidade, quantidade, custo_unitario: custo, custo_zero,
      lote_fabricante: lote, data_validade: validade, desconto, acrescimo,
    };
  });
  // D-PROD-574: o mesmo produto no mesmo depósito pode vir em várias linhas (lotes, validades ou custos diferentes).
  // Cada linha é identificada pela ordem e vira a sua própria camada e o seu próprio movimento; nada é somado.
  return {
    empresa_id: c.empresa_id, operation_id: c.operation_id, motivo_id: motivoId, data_entrada: dataEntrada, documento_numero: documento, observacao,
    fornecedor_id: idOpcional(c.fornecedor_id), centro_custo_id: idOpcional(c.centro_custo_id), centro_resultado_id: idOpcional(c.centro_resultado_id), itens,
    despesas: normalizarDespesas(c.despesas), // D-PROD-576
    // D-PROD-672: os ajustes gerais (ausentes = nenhum, também na edição com substituição: o corpo é a versão completa).
    desconto_geral: ajusteDoCorpo(c.desconto_geral, 'desconto_geral'), acrescimo_geral: ajusteDoCorpo(c.acrescimo_geral, 'acrescimo_geral'),
  };
};

/**
 * D-PROD-576 — corpo da fatura que chega depois (POST /estoque/entradas/:id/despesas): a lista NOVA e completa de despesas
 * (pode ser vazia, para tirar todas), a versão lida e o motivo.
 * @param {string} id @param {unknown} corpo
 */
export const normalizarDespesasDepois = (id, corpo) => {
  const c = /** @type {Record<string, any>} */ (corpo ?? {});
  if (typeof c.operation_id !== 'string' || !PADRAO_OPERATION_ID.test(c.operation_id)) throw invalido('operation_id inválido', { field: 'operation_id', reason: 'formato' });
  const motivo = textoDoCorpo(c.motivo, 'motivo');
  if (!motivo) throw invalido('informe o motivo da mudança nas despesas', { field: 'motivo', reason: 'obrigatorio' });
  if (tamanho(motivo) < MOTIVO_ACAO_MINIMO) throw invalido(`o motivo deve ter ao menos ${MOTIVO_ACAO_MINIMO} caracteres`, { field: 'motivo', reason: 'motivo_curto' });
  const despesas = normalizarDespesas(c.despesas);
  if (despesas === undefined) throw invalido('informe a lista de despesas', { field: 'despesas', reason: 'obrigatorio' });
  return { id, empresa_id: c.empresa_id, versao: c.versao, operation_id: c.operation_id, motivo, despesas };
};

/** Canônico das despesas para o fingerprint (ordem fixa). */
const despesasDoFingerprint = (despesas) => despesas.map((d) => [d.tipo, d.descricao, d.valor, d.criterio, d.fornecedor_id, d.documento_numero]);

/** @param {ReturnType<typeof normalizarDespesasDepois>} e */
export const fingerprintDasDespesasDepois = (e) => ({ v: 1, id: e.id, empresa_id: e.empresa_id, versao: e.versao, motivo: e.motivo, despesas: despesasDoFingerprint(e.despesas) });

/** Corpo da exclusão. @param {string} id @param {unknown} corpo */
export const normalizarExclusao = (id, corpo) => {
  const c = /** @type {Record<string, any>} */ (corpo ?? {});
  if (typeof c.operation_id !== 'string' || !PADRAO_OPERATION_ID.test(c.operation_id)) throw invalido('operation_id inválido', { field: 'operation_id', reason: 'formato' });
  const motivo = textoDoCorpo(c.motivo, 'motivo');
  if (!motivo) throw invalido('informe o motivo da exclusão', { field: 'motivo', reason: 'obrigatorio' });
  if (tamanho(motivo) < MOTIVO_ACAO_MINIMO) throw invalido(`o motivo da exclusão deve ter ao menos ${MOTIVO_ACAO_MINIMO} caracteres`, { field: 'motivo', reason: 'motivo_curto' });
  return { id, empresa_id: c.empresa_id, versao: c.versao, operation_id: c.operation_id, motivo };
};

const motivoDaEdicao = (c) => {
  const motivoEdicao = textoDoCorpo(c.motivo_edicao, 'motivo_edicao');
  if (!motivoEdicao) throw invalido('informe o motivo da edição', { field: 'motivo_edicao', reason: 'obrigatorio' });
  if (tamanho(motivoEdicao) < MOTIVO_ACAO_MINIMO) throw invalido(`o motivo da edição deve ter ao menos ${MOTIVO_ACAO_MINIMO} caracteres`, { field: 'motivo_edicao', reason: 'motivo_curto' });
  return motivoEdicao;
};

/**
 * Corpo da edição (D-PROD-271). Só `observacao` (+ `versao`, `motivo_edicao`) → METADADOS, como antes
 * (`operation_id`, se vier, não é usado). Qualquer campo físico (`CAMPOS_FISICOS`) → SUBSTITUICAO: o corpo é
 * a versão nova COMPLETA, normalizada e validada como a criação (`normalizarCriacao`: `operation_id`,
 * `motivo_id`, `data_entrada` e `itens` obrigatórios; opcional ausente = vazio na versão nova).
 * @param {string} id @param {unknown} corpo
 */
export const normalizarEdicao = (id, corpo) => {
  const c = /** @type {Record<string, any>} */ (corpo ?? {});
  const motivoEdicao = motivoDaEdicao(c);
  if (CAMPOS_FISICOS.some((k) => c[k] !== undefined)) {
    return { modo: MODO_SUBSTITUICAO, id, empresa_id: c.empresa_id, versao: c.versao, motivo_edicao: motivoEdicao, entrada: normalizarCriacao(c) };
  }
  return { modo: MODO_METADADOS, id, empresa_id: c.empresa_id, versao: c.versao, motivo_edicao: motivoEdicao, observacao: textoDoCorpo(c.observacao, 'observacao') };
};

/** Fingerprint canônico (ordem FIXA de chaves; v2 da D-PROD-259). @param {ReturnType<typeof normalizarCriacao>} e */
export const fingerprintDaCriacao = (e) => ({
  v: 2,
  empresa_id: e.empresa_id,
  motivo_id: e.motivo_id,
  data_entrada: e.data_entrada,
  fornecedor_id: e.fornecedor_id,
  documento_numero: e.documento_numero,
  centro_custo_id: e.centro_custo_id,
  centro_resultado_id: e.centro_resultado_id,
  observacao: e.observacao,
  itens: e.itens.map((i) => [
    i.produto_id, i.local_estoque_id, i.unidade, i.quantidade, i.custo_unitario, i.custo_zero, i.lote_fabricante, i.data_validade,
    // D-PROD-672: só na linha com ajuste (o fingerprint de um corpo sem ajuste é o mesmo de antes).
    ...(i.desconto || i.acrescimo ? [ajusteDoFingerprint(i.desconto), ajusteDoFingerprint(i.acrescimo)] : []),
  ]),
  // D-PROD-576: só quando o corpo traz despesas (o fingerprint de um corpo sem elas é o mesmo de antes).
  ...(e.despesas !== undefined ? { despesas: despesasDoFingerprint(e.despesas) } : {}),
  // D-PROD-672: só quando o corpo traz ajuste geral.
  ...(e.desconto_geral ? { desconto_geral: ajusteDoFingerprint(e.desconto_geral) } : {}),
  ...(e.acrescimo_geral ? { acrescimo_geral: ajusteDoFingerprint(e.acrescimo_geral) } : {}),
});
/** D-PROD-672: canônico do ajuste no fingerprint. @param {{ tipo: string, informado: string }|null|undefined} a */
const ajusteDoFingerprint = (a) => (a ? [a.tipo, a.informado] : null);
/**
 * D-PROD-271 — fingerprint canônico da edição com substituição (ordem FIXA de chaves): a entrada, a versão
 * lida, o motivo da edição e a versão nova inteira (o mesmo canônico da criação).
 * @param {{ id: string, empresa_id: any, versao: any, motivo_edicao: string, entrada: ReturnType<typeof normalizarCriacao> }} e
 */
export const fingerprintDaSubstituicao = (e) => ({
  v: 1,
  id: e.id,
  empresa_id: e.empresa_id,
  versao: e.versao,
  motivo_edicao: e.motivo_edicao,
  versao_nova: fingerprintDaCriacao(e.entrada),
});
/** @param {ReturnType<typeof normalizarExclusao>} e */
export const fingerprintDaExclusao = (e) => ({ v: 1, id: e.id, empresa_id: e.empresa_id, versao: e.versao, motivo: e.motivo });

/**
 * D-PROD-271 — a versão nova é FISICAMENTE igual à vigente? (cabeçalho físico e linhas, na ordem). Quando é,
 * a edição não mexe no estoque: só a observação pode ter mudado (vira METADADOS) ou nada mudou.
 * @param {{ motivo_id: string|null, data_entrada: string, fornecedor_id: string|null, documento_numero: string|null,
 *   centro_custo_id: string|null, centro_resultado_id: string|null }} atual cabeçalho vigente (dia em AAAA-MM-DD)
 * @param {Array<{ produto_id: string, local_estoque_id: string, unidade: string, quantidade: any, custo_unitario: any,
 *   custo_zero: boolean, lote_fabricante: string|null, data_validade: string|null, desconto?: any, acrescimo?: any }>} linhas linhas vigentes, por ordem
 * @param {ReturnType<typeof normalizarCriacao>} nova
 */
export const mesmaVersaoFisica = (atual, linhas, nova, despesasAtuais = []) => {
  const cab = ['motivo_id', 'data_entrada', 'fornecedor_id', 'documento_numero', 'centro_custo_id', 'centro_resultado_id'];
  if (cab.some((k) => (atual[k] ?? null) !== (nova[k] ?? null))) return false;
  // D-PROD-672: desconto e acréscimo (da linha e gerais) mudam o custo: são físicos.
  if (AJUSTES_GERAIS.some((k) => !mesmoAjuste(atual[k], nova[k]))) return false;
  // D-PROD-576: as despesas mudam o custo das linhas (ausentes no corpo = as vigentes ficam).
  if (nova.despesas !== undefined && !mesmasDespesas(despesasAtuais, nova.despesas)) return false;
  if (linhas.length !== nova.itens.length) return false;
  return nova.itens.every((n, i) => {
    const a = linhas[i];
    return a.produto_id === n.produto_id && a.local_estoque_id === n.local_estoque_id && a.unidade === n.unidade
      && dec(a.quantidade).eq(dec(n.quantidade)) && dec(a.custo_unitario).eq(dec(n.custo_unitario)) && a.custo_zero === n.custo_zero
      && (a.lote_fabricante ?? null) === (n.lote_fabricante ?? null) && (a.data_validade ?? null) === (n.data_validade ?? null)
      && mesmoAjuste(a.desconto, n.desconto) && mesmoAjuste(a.acrescimo, n.acrescimo);
  });
};

/**
 * Quantidade e custo na unidade de ESTOQUE do Produto (kg, ou L). SACO usa o peso do saco do Produto;
 * o custo da camada é o custo por unidade informada ÷ fator, em `CASAS_CUSTO_UNITARIO` (8, D-PROD-552); o total da
 * linha continua em `CASAS_CUSTO` (4).
 * @param {{ unidade: string, quantidade: string, custo_unitario: string }} item
 * @param {{ unidade_principal_estoque: string, peso_por_saco_kg: any }} produto
 */
export const efeitoDoItem = (item, produto) => {
  // D-PROD-288: a unidade de estoque ou uma conversão ativa do produto com uso em compra/entrada; o motor converte.
  const r = resolverUnidade(produto, item.unidade, {
    uso: 'compra',
    erro: (reason, mensagem, extra = {}) => new AppError('ENTRADA_ESTOQUE_INVALIDA', mensagem.replace('do lançamento', 'da entrada'), { details: { field: 'unidade', reason, ...extra } }),
  });
  const fator = r.fator;
  const quantidadeEstoque = r.quantidadeEstoque(item.quantidade);
  const custoKg = r.custoEstoque(item.custo_unitario, CASAS_CUSTO_UNITARIO);
  const valorTotal = arredondar(dec(item.quantidade).times(dec(item.custo_unitario)), CASAS_CUSTO);
  return { fator, quantidadeEstoque, custoKg, valorTotal };
};
