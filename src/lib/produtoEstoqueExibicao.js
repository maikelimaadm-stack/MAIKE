/**
 * D-PROD-567 — como a lista, o cartão e a Ficha do Produto mostram o estoque: na unidade de ESTOQUE do cadastro
 * (`unidade_estoque` do servidor, D-PROD-371: KG, L, SC, UN...; o SACO legado guarda kg), com até 4 casas (o servidor
 * guarda 4; antes cortava em 2), e o alerta de mínimo só quando há mínimo e o saldo está ABAIXO dele (mínimo 0 e
 * saldo 0 não é "abaixo do mínimo").
 */
import { numeroNaTela } from "./regional/formato.js";

/**
 * A unidade de estoque do produto para mostrar ("kg", "L", "SC"...). Sem `unidade_estoque` (resposta antiga), a regra
 * de antes: L quando o estoque é em litros, senão a unidade de medida.
 * @param {any} produto @returns {string}
 */
export const unidadeDeEstoqueDoProduto = (produto) => {
  const sigla = String(produto?.unidade_estoque ?? '').trim().toUpperCase();
  if (!sigla) return produto?.unidade_principal_estoque === 'L' ? 'L' : String(produto?.unidade_medida ?? '');
  if (sigla === 'KG' || sigla === 'SACO') return 'kg';
  return sigla;
};

/**
 * A quantidade de estoque em pt-BR, com 2 a 4 casas ("120,50", "1,2345"). Vazio ou inválido: "0,00".
 * @param {unknown} valor @returns {string}
 */
export const formatarEstoqueDoProduto = (valor) => {
  const n = Number(valor ?? 0);
  return numeroNaTela(Number.isFinite(n) ? n : 0, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
};

/**
 * O saldo está abaixo do mínimo cadastrado? Só com mínimo maior que zero.
 * @param {any} produto @returns {boolean}
 */
export const estoqueAbaixoDoMinimo = (produto) => {
  const minimo = Number(produto?.estoque_minimo ?? 0);
  const atual = Number(produto?.estoque_atual ?? 0);
  return Number.isFinite(minimo) && Number.isFinite(atual) && minimo > 0 && atual < minimo;
};
