/**
 * D-PROD-721 — o desconto ou o acréscimo como a pessoa DIGITA (`{ tipo: 'VALOR'|'PERCENTUAL', texto }`), comum às duas
 * portas (entrada do Estoque e Lançamentos financeiros), e a ida e a volta para o formato do corpo da D-PROD-672
 * (`{ tipo: 'VALOR', valor }` | `{ tipo: 'PERCENTUAL', percentual }`). Sem `Number` em nenhuma conta.
 */
import { lerNumeroLocal, paraTextoDeEdicao, paraUnidades } from '@/lib/dinheiroDecimal';
import { t } from '@/lib/i18n';

export const AJUSTE_EM_VALOR = 'VALOR';
export const AJUSTE_EM_PERCENTUAL = 'PERCENTUAL';
const CASAS_DO_PERCENTUAL = 6;
export const LIMITES_DO_PERCENTUAL = Object.freeze({ inteiros: 3, casas: CASAS_DO_PERCENTUAL });

/** O servidor aceita até 12 dígitos inteiros num desconto ou acréscimo. */
const INTEIROS_DO_AJUSTE = 12;

/** @typedef {{ tipo: string, texto: string }} AjusteDigitado */

/** @returns {AjusteDigitado} */
export const ajusteEmBranco = () => ({ tipo: AJUSTE_EM_VALOR, texto: '' });

/** Alguma coisa digitada? @param {AjusteDigitado|null|undefined} a */
export const temAjusteDigitado = (a) => Boolean(String(a?.texto ?? '').trim());

/**
 * O ajuste gravado (formato do corpo) → o que aparece no campo.
 * @param {any} corpo @param {string} locale @param {{ casasMin?: number, casas: number }} dinheiro
 * @returns {AjusteDigitado}
 */
export const ajusteParaCampo = (corpo, locale, { casasMin = 0, casas }) => {
  if (!corpo || typeof corpo !== 'object') return ajusteEmBranco();
  if (corpo.tipo === AJUSTE_EM_PERCENTUAL) {
    return { tipo: AJUSTE_EM_PERCENTUAL, texto: paraTextoDeEdicao(String(corpo.percentual ?? '0'), locale, { casasMin: 0, casasMax: CASAS_DO_PERCENTUAL }) };
  }
  return { tipo: AJUSTE_EM_VALOR, texto: paraTextoDeEdicao(String(corpo.valor ?? '0'), locale, { casasMin, casasMax: casas }) };
};

/**
 * O digitado → o corpo (`null` = nenhum: vazio ou zero) ou o erro do campo.
 * @param {AjusteDigitado|null|undefined} digitado @param {string} locale @param {{ inteiros: number, casas: number }} limites do dinheiro
 * @returns {{ ajuste: null | { tipo: string, valor?: string, percentual?: string }, erro: string|null }}
 */
export const lerAjusteDigitado = (digitado, locale, limites) => {
  if (!temAjusteDigitado(digitado)) return { ajuste: null, erro: null };
  const percentual = digitado?.tipo === AJUSTE_EM_PERCENTUAL;
  const r = lerNumeroLocal(String(digitado?.texto), locale, percentual ? LIMITES_DO_PERCENTUAL : { ...limites, inteiros: Math.min(limites.inteiros, INTEIROS_DO_AJUSTE) });
  if (!r.ok) {
    const casas = percentual ? CASAS_DO_PERCENTUAL : limites.casas;
    return { ajuste: null, erro: percentual ? t("common.percentualInvalidoAteCasasDecimais", "Percentual inválido (até {{casas}} casas decimais).", { casas }) : casas ? t("common.valorInvalidoAteCasasDecimais", "Valor inválido (até {{casas}} casas decimais).", { casas }) : t("common.valorInvalidoEstaMoedaNaoTemCasas", "Valor inválido (esta moeda não tem casas decimais).") };
  }
  const v = String(r.valor);
  if (!/[1-9]/.test(v)) return { ajuste: null, erro: null };
  if (!percentual) return { ajuste: { tipo: AJUSTE_EM_VALOR, valor: v }, erro: null };
  if (paraUnidades(v, CASAS_DO_PERCENTUAL) > 100n * 10n ** BigInt(CASAS_DO_PERCENTUAL)) return { ajuste: null, erro: t("common.oPercentualVaiDe0A100", "O percentual vai de 0 a 100.") };
  return { ajuste: { tipo: AJUSTE_EM_PERCENTUAL, percentual: v }, erro: null };
};
