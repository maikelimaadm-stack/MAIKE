/**
 * D-PROD-580 — regras da tela para as despesas da entrada (D-PROD-576): frete, seguro, imposto, descarga ou outra,
 * rateadas entre os produtos por valor ou por quantidade. Serve ao formulário da entrada (lançar e editar) e à fatura
 * que chega depois (o detalhe da entrada). O servidor é quem rateia e grava; aqui só se monta e confere o que vai.
 */

import { deUnidades, lerNumeroLocal, paraUnidades, somar } from './dinheiroDecimal.js';
import { sinalDecimal } from './regional/formato.js';
import { t } from '@/lib/i18n';

export const LOCALE_DESPESA = undefined; // D-PROD-711: sem formato fixo, vale o da empresa aberta
/** O mesmo teto do servidor (`MAX_DESPESAS`). */
export const MAX_DESPESAS = 20;
/** Valor com até 4 casas (o custo da entrada guarda 4 casas). */
export const LIMITES_DESPESA = Object.freeze({ inteiros: 14, casas: 4 });
export const TAMANHO_DESCRICAO_DESPESA = 120;

export const TIPOS_DESPESA = Object.freeze([
  { value: 'FRETE', get label() { return t("inventory.frete", "Frete"); } },
  { value: 'SEGURO', get label() { return t("inventory.seguro", "Seguro"); } },
  { value: 'IMPOSTO', get label() { return t("inventory.imposto", "Imposto"); } },
  { value: 'DESCARGA', get label() { return t("inventory.descarga", "Descarga"); } },
  { value: 'OUTRA', get label() { return t("inventory.outra", "Outra"); } },
]);

export const CRITERIOS_DESPESA = Object.freeze([
  { value: 'VALOR', get label() { return t("inventory.peloValor", "Pelo valor"); } },
  { value: 'QUANTIDADE', get label() { return t("inventory.pelaQuantidade", "Pela quantidade"); } },
]);

/** @param {string} tipo */
export const rotuloDoTipoDespesa = (tipo) => TIPOS_DESPESA.find((t) => t.value === tipo)?.label ?? String(tipo ?? '');
/** @param {string} criterio */
export const rotuloDoCriterio = (criterio) => (criterio === 'QUANTIDADE' ? t("inventory.rateioPelaQuantidade", "Rateio pela quantidade") : t("inventory.rateioPeloValor", "Rateio pelo valor"));

const tamanho = (/** @type {unknown} */ t) => [...String(t ?? '').trim()].length;
/**
 * D-PROD-721 — as despesas também são do lançamento financeiro: lá o número segue o locale e as casas da moeda, e cada
 * despesa diz se é cobrada no próprio documento (`cobranca`). Sem contexto, valem as regras do Estoque.
 * @typedef {{ locale?: string, limites?: { inteiros: number, casas: number }, comCobranca?: boolean }} ContextoDespesa
 */
export const COBRANCA_NESTE_DOCUMENTO = 'NESTE_DOCUMENTO';
export const COBRANCA_FORA = 'FORA_DO_DOCUMENTO';
export const COBRANCAS_DESPESA = Object.freeze([
  { value: COBRANCA_NESTE_DOCUMENTO, get label() { return t("inventory.nesteLancamento", "Neste lançamento"); } },
  { value: COBRANCA_FORA, get label() { return t("inventory.aParteSoNoCusto", "À parte (só no custo)"); } },
]);
const lerValor = (/** @type {string} */ texto, /** @type {ContextoDespesa} */ c = {}) => lerNumeroLocal(texto, c.locale ?? LOCALE_DESPESA, c.limites ?? LIMITES_DESPESA);

/** Número gravado ("123.4500") → texto do campo ("123,45"; "123.45" onde o decimal é ponto). @param {unknown} v */
const paraCampo = (v) => {
  if (v === null || v === undefined || v === '') return '';
  const [inteiro, fracao = ''] = String(v).split('.');
  const casas = fracao.replace(/0+$/, '');
  return casas ? `${inteiro}${sinalDecimal()}${casas.length < 2 ? casas.padEnd(2, '0') : casas}` : inteiro;
};

let sequencia = 0;
/** Uma despesa nova (a `chave` é só da tela). */
export const linhaVaziaDespesa = () => ({
  chave: `d${++sequencia}`,
  tipo: 'FRETE',
  descricao: '',
  valor: '',
  criterio: 'VALOR',
  fornecedor: /** @type {null | { id: string, rotulo: string }} */ (null),
  documento_numero: '',
});

/** As despesas gravadas (detalhe da entrada) → linhas do formulário. @param {any} entrada */
export const despesasDaEntrada = (entrada) =>
  (Array.isArray(entrada?.despesas) ? entrada.despesas : []).map((/** @type {any} */ d) => ({
    ...linhaVaziaDespesa(),
    tipo: String(d.tipo ?? 'OUTRA'),
    descricao: String(d.descricao ?? ''),
    valor: paraCampo(d.valor),
    criterio: d.criterio === 'QUANTIDADE' ? 'QUANTIDADE' : 'VALOR',
    fornecedor: d.fornecedor_id ? { id: String(d.fornecedor_id), rotulo: String(d.fornecedor_nome ?? '') } : null,
    documento_numero: String(d.documento_numero ?? ''),
  }));

/**
 * Confere as despesas; os erros vêm com a chave `despesas.<i>.<campo>` (e `despesas` para a lista).
 * @param {any[]} linhas @param {ContextoDespesa} [c]
 */
export const validarDespesas = (linhas, c = {}) => {
  const casas = (c.limites ?? LIMITES_DESPESA).casas;
  /** @type {Record<string, string>} */
  const erros = {};
  const lista = Array.isArray(linhas) ? linhas : [];
  if (lista.length > MAX_DESPESAS) erros.despesas = t("inventory.noMaximoDespesasPorEntrada", "No máximo {{MAX_DESPESAS}} despesas por entrada.", { MAX_DESPESAS });
  lista.forEach((d, i) => {
    const p = `despesas.${i}.`;
    if (!TIPOS_DESPESA.some((t) => t.value === d.tipo)) erros[`${p}tipo`] = t("inventory.escolhaOTipo2", "Escolha o tipo.");
    const valor = lerValor(d.valor, c);
    if (!valor.ok) erros[`${p}valor`] = valor.motivo === 'vazio' ? t("inventory.informeOValor", "Informe o valor.") : casas ? t("common.valorInvalidoAteCasasDecimais", "Valor inválido (até {{casas}} casas decimais).", { casas }) : t("common.valorInvalidoEstaMoedaNaoTemCasas", "Valor inválido (esta moeda não tem casas decimais).");
    else if (!/[1-9]/.test(String(valor.valor))) erros[`${p}valor`] = t("inventory.oValorDeveSerMaiorQueZero", "O valor deve ser maior que zero.");
    if (d.tipo === 'OUTRA' && !tamanho(d.descricao)) erros[`${p}descricao`] = t("inventory.descrevaADespesa", "Descreva a despesa.");
    if (tamanho(d.descricao) > TAMANHO_DESCRICAO_DESPESA) erros[`${p}descricao`] = t("inventory.noMaximoCaracteres", "No máximo {{TAMANHO_DESCRICAO_DESPESA}} caracteres.", { TAMANHO_DESCRICAO_DESPESA });
    if (tamanho(d.documento_numero) > 64) erros[`${p}documento_numero`] = t("inventory.noMaximo64Caracteres", "No máximo 64 caracteres.");
  });
  return erros;
};

/** As despesas no formato do corpo (já conferidas). @param {any[]} linhas @param {ContextoDespesa} [c] */
export const corpoDasDespesas = (linhas, c = {}) =>
  (Array.isArray(linhas) ? linhas : []).map((d) => ({
    tipo: d.tipo,
    descricao: tamanho(d.descricao) ? String(d.descricao).trim() : null,
    valor: /** @type {any} */ (lerValor(d.valor, c)).valor,
    criterio: d.criterio === 'QUANTIDADE' ? 'QUANTIDADE' : 'VALOR',
    ...(c.comCobranca ? { cobranca: d.cobranca === COBRANCA_FORA ? COBRANCA_FORA : COBRANCA_NESTE_DOCUMENTO } : {}),
    fornecedor_id: d.fornecedor?.id ?? null,
    documento_numero: tamanho(d.documento_numero) ? String(d.documento_numero).trim() : null,
  }));

/** Soma das despesas válidas (texto canônico, '' sem nenhuma). @param {any[]} linhas @param {ContextoDespesa} [c] */
export const totalDasDespesas = (linhas, c = {}) => {
  const valores = (Array.isArray(linhas) ? linhas : []).map((d) => lerValor(d.valor, c)).filter((v) => v.ok).map((v) => /** @type {any} */ (v).valor);
  return valores.length ? somar(valores, 4) : '';
};

/** Soma das despesas gravadas no detalhe ('' sem nenhuma). @param {any} entrada */
export const totalDasDespesasGravadas = (entrada) => {
  const valores = (Array.isArray(entrada?.despesas) ? entrada.despesas : []).map((/** @type {any} */ d) => String(d.valor ?? '0'));
  return valores.length ? somar(valores, 4) : '';
};

// ─── prévia do rateio (D-PROD-672) ─────────────────────────────────────────

/** Divisão inteira com o resto (BigInt, não negativos). @param {bigint} a @param {bigint} b */
const divResto = (a, b) => [a / b, a % b];

/**
 * D-PROD-672 — a PRÉVIA do rateio das despesas entre as linhas, a mesma conta do servidor (`ratearDespesas`): cada
 * despesa dividida pelo peso de cada linha — o LÍQUIDO da linha (`valor_liquido`, com desconto e acréscimo; sem ele, o
 * `valor_total`) no critério VALOR, a quantidade de estoque no critério QUANTIDADE; sem peso no VALOR (todas valendo
 * zero), pela quantidade. Em 0,0001, sem sobra nem falta: cada parte truncada e as unidades que faltam vão às linhas de
 * maior resto (empate: a primeira). Devolve a parte de cada linha (soma de todas as despesas), em texto canônico com 4
 * casas. Sem `Number` em nenhuma conta.
 * @param {Array<{ valor_total: string, valor_liquido?: string|null, quantidade_estoque: string }>} linhas
 * @param {Array<{ valor: string, criterio?: string }>} despesas
 * @returns {string[]}
 */
export const ratearDespesasPrevia = (linhas, despesas) => {
  const lista = Array.isArray(linhas) ? linhas : [];
  const partes = lista.map(() => 0n);
  if (!lista.length) return [];
  for (const d of Array.isArray(despesas) ? despesas : []) {
    const valor = paraUnidades(d.valor, 4);
    let pesos = lista.map((l) => paraUnidades(d.criterio === 'QUANTIDADE' ? l.quantidade_estoque : l.valor_liquido ?? l.valor_total, 4));
    let total = pesos.reduce((t, p) => t + p, 0n);
    if (total <= 0n) {
      pesos = lista.map((l) => paraUnidades(l.quantidade_estoque, 4));
      total = pesos.reduce((t, p) => t + p, 0n);
    }
    if (total <= 0n) continue;
    const contas = pesos.map((p) => divResto(valor * p, total));
    let faltam = valor - contas.reduce((t, [q]) => t + q, 0n);
    const ordem = contas.map(([, r], i) => ({ i, r })).sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i));
    const baixas = contas.map(([q]) => q);
    for (let k = 0; faltam > 0n; k += 1, faltam -= 1n) baixas[ordem[k % ordem.length].i] += 1n;
    baixas.forEach((b, i) => { partes[i] += b; });
  }
  return partes.map((u) => deUnidades(u, 4));
};
