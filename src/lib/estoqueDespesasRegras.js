/**
 * D-PROD-580 — regras da tela para as despesas da entrada (D-PROD-576): frete, seguro, imposto, descarga ou outra,
 * rateadas entre os produtos por valor ou por quantidade. Serve ao formulário da entrada (lançar e editar) e à fatura
 * que chega depois (o detalhe da entrada). O servidor é quem rateia e grava; aqui só se monta e confere o que vai.
 */

import { lerNumeroLocal, somar } from './dinheiroDecimal.js';

export const LOCALE_DESPESA = 'pt-BR';
/** O mesmo teto do servidor (`MAX_DESPESAS`). */
export const MAX_DESPESAS = 20;
/** Valor com até 4 casas (o custo da entrada guarda 4 casas). */
export const LIMITES_DESPESA = Object.freeze({ inteiros: 14, casas: 4 });
export const TAMANHO_DESCRICAO_DESPESA = 120;

export const TIPOS_DESPESA = Object.freeze([
  { value: 'FRETE', label: 'Frete' },
  { value: 'SEGURO', label: 'Seguro' },
  { value: 'IMPOSTO', label: 'Imposto' },
  { value: 'DESCARGA', label: 'Descarga' },
  { value: 'OUTRA', label: 'Outra' },
]);

export const CRITERIOS_DESPESA = Object.freeze([
  { value: 'VALOR', label: 'Pelo valor' },
  { value: 'QUANTIDADE', label: 'Pela quantidade' },
]);

/** @param {string} tipo */
export const rotuloDoTipoDespesa = (tipo) => TIPOS_DESPESA.find((t) => t.value === tipo)?.label ?? String(tipo ?? '');
/** @param {string} criterio */
export const rotuloDoCriterio = (criterio) => (criterio === 'QUANTIDADE' ? 'Rateio pela quantidade' : 'Rateio pelo valor');

const tamanho = (/** @type {unknown} */ t) => [...String(t ?? '').trim()].length;
const lerValor = (/** @type {string} */ texto) => lerNumeroLocal(texto, LOCALE_DESPESA, LIMITES_DESPESA);

/** Número gravado ("123.4500") → texto do campo ("123,45"). @param {unknown} v */
const paraCampo = (v) => {
  if (v === null || v === undefined || v === '') return '';
  const [inteiro, fracao = ''] = String(v).split('.');
  const casas = fracao.replace(/0+$/, '');
  return casas ? `${inteiro},${casas.length < 2 ? casas.padEnd(2, '0') : casas}` : inteiro;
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
 * @param {any[]} linhas
 */
export const validarDespesas = (linhas) => {
  /** @type {Record<string, string>} */
  const erros = {};
  const lista = Array.isArray(linhas) ? linhas : [];
  if (lista.length > MAX_DESPESAS) erros.despesas = `No máximo ${MAX_DESPESAS} despesas por entrada.`;
  lista.forEach((d, i) => {
    const p = `despesas.${i}.`;
    if (!TIPOS_DESPESA.some((t) => t.value === d.tipo)) erros[`${p}tipo`] = 'Escolha o tipo.';
    const valor = lerValor(d.valor);
    if (!valor.ok) erros[`${p}valor`] = valor.motivo === 'vazio' ? 'Informe o valor.' : 'Valor inválido (até 4 casas decimais).';
    else if (!/[1-9]/.test(String(valor.valor))) erros[`${p}valor`] = 'O valor deve ser maior que zero.';
    if (d.tipo === 'OUTRA' && !tamanho(d.descricao)) erros[`${p}descricao`] = 'Descreva a despesa.';
    if (tamanho(d.descricao) > TAMANHO_DESCRICAO_DESPESA) erros[`${p}descricao`] = `No máximo ${TAMANHO_DESCRICAO_DESPESA} caracteres.`;
    if (tamanho(d.documento_numero) > 64) erros[`${p}documento_numero`] = 'No máximo 64 caracteres.';
  });
  return erros;
};

/** As despesas no formato do corpo (já conferidas). @param {any[]} linhas */
export const corpoDasDespesas = (linhas) =>
  (Array.isArray(linhas) ? linhas : []).map((d) => ({
    tipo: d.tipo,
    descricao: tamanho(d.descricao) ? String(d.descricao).trim() : null,
    valor: /** @type {any} */ (lerValor(d.valor)).valor,
    criterio: d.criterio === 'QUANTIDADE' ? 'QUANTIDADE' : 'VALOR',
    fornecedor_id: d.fornecedor?.id ?? null,
    documento_numero: tamanho(d.documento_numero) ? String(d.documento_numero).trim() : null,
  }));

/** Soma das despesas válidas (texto canônico, '' sem nenhuma). @param {any[]} linhas */
export const totalDasDespesas = (linhas) => {
  const valores = (Array.isArray(linhas) ? linhas : []).map((d) => lerValor(d.valor)).filter((v) => v.ok).map((v) => /** @type {any} */ (v).valor);
  return valores.length ? somar(valores, 4) : '';
};

/** Soma das despesas gravadas no detalhe ('' sem nenhuma). @param {any} entrada */
export const totalDasDespesasGravadas = (entrada) => {
  const valores = (Array.isArray(entrada?.despesas) ? entrada.despesas : []).map((/** @type {any} */ d) => String(d.valor ?? '0'));
  return valores.length ? somar(valores, 4) : '';
};
