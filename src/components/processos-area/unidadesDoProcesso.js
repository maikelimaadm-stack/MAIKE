/**
 * A unidade do produto no planejamento (processos de área): o produto previsto (dose por ha) e o produto gasto no
 * "Lançar" da etapa escolhem a unidade numa lista, como o Lançar atividade: a de estoque e as conversões ATIVAS com uso
 * em saída do produto (`src/components/lancar-atividade/regrasDaTela.js`). Vale igual na web, no Android e no iOS.
 *
 * A dose prevista gravada na unidade de estoque (a efetiva ou a do cadastro, como o SACO legado de um produto em KG) é
 * dose em unidade de estoque; gravada na sigla de uma conversão, é dose nessa unidade.
 */
import { converterQuantidade, unidadeDaDosePrevista, unidadesDoProduto } from "@/components/lancar-atividade/regrasDaTela";
import { unidadeDeEstoqueDoProduto } from "@/lib/unidadeLancamentoRegras";

/**
 * As opções do campo Unidade do produto (valor = a sigla). A unidade já gravada que não está mais na lista continua,
 * para a edição não perder o que foi lançado. Sem produto, só a gravada (ou nada).
 * @param {any} produto @param {string} [atual]
 * @returns {Array<{ value: string, label: string }>}
 */
export const opcoesDeUnidadeDoProduto = (produto, atual = "") => {
  const lista = unidadesDoProduto(produto).map((u) => ({ value: u.id, label: u.rotulo }));
  const gravada = String(atual || "").trim().toUpperCase();
  if (gravada && !lista.some((o) => o.value === gravada)) lista.unshift({ value: gravada, label: gravada });
  return lista;
};

/** A unidade que já vem escolhida para o produto: a de estoque. @param {any} produto */
export const unidadeInicialDoProduto = (produto) => (produto ? unidadeDeEstoqueDoProduto(produto) : "KG");

/** A unidade da dose prevista, como a tela mostra (a mesma regra do Lançar atividade). */
export const unidadeDaDose = unidadeDaDosePrevista;

/**
 * Ao trocar a unidade, a mesma quantidade (ou dose) na nova unidade, em texto do campo. Sem produto, o texto como está.
 * @param {string} texto @param {any} produto @param {string} de @param {string} para
 */
export const trocarUnidade = (texto, produto, de, para) => (produto && de && para && de !== para ? converterQuantidade(String(texto ?? ""), produto, de, para) : String(texto ?? ""));
