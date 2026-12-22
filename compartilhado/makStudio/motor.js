/**
 * MAK Studio — ligação com o motor de fórmulas e condições da plataforma (`compartilhado/plataforma`).
 *
 * O Studio NÃO tem motor próprio: traduz os seus campos para os do motor comum (o mesmo dos relatórios, indicadores e
 * automações) e guarda as fórmulas e condições exatamente na gramática dele: árvores de dados com campos citados pelo
 * id, nunca texto executável.
 *
 * Unidade: o registro guarda o que a pessoa digitou, na unidade do campo, e o motor sabe qual é. Hora com minuto ou m³
 * com litro não se somam nem se comparam sem uma conversão escrita na fórmula. Percentual e quantidade são número puro.
 */

import {
  avaliarCondicao, avaliarFormula, validarCondicao, validarFormula,
} from '../plataforma/index.js';
import { casasDoCampo, grandezaDoCampo, tipoDe, unidadeDoCampo, vazio } from './tipos.js';

/**
 * @typedef {import('../plataforma/campos.js').Campo} CampoDoMotor
 * @typedef {{ ok: boolean, dependencias: string[], erros: Array<{ codigo: string, mensagem: string, caminho: string }> }} ResultadoDaConferencia
 */

/** A medida que o motor confere: a grandeza e a unidade em que o número foi guardado. @param {Record<string, any>} campo */
const medidaNoMotor = (campo) => {
  const grandeza = grandezaDoCampo(campo);
  if (!grandeza) return {};
  return typeof grandeza === 'string' && campoTemUnidade(campo) ? { grandeza, unidade: unidadeDoCampo(campo) ?? undefined } : { grandeza };
};
const campoTemUnidade = (/** @type {Record<string, any>} */ campo) => Boolean(campo?.unidade ?? tipoDe(campo?.tipo)?.unidade);

/** Um campo do Studio como o motor o vê; `null` = não pode ser citado numa conta. @param {Record<string, any>} campo @returns {CampoDoMotor|null} */
export const campoNoMotor = (campo) => {
  const base = tipoDe(campo?.tipo)?.base;
  const varios = campo?.multiplo === true;
  switch (base) {
    case 'texto': case 'texto_longo': case 'hora': return { tipo: 'texto' };
    case 'sequencia': return { tipo: 'inteiro' };
    case 'numero': return { tipo: casasDoCampo(campo) === 0 ? 'inteiro' : 'decimal', casas: casasDoCampo(campo), ...medidaNoMotor(campo) };
    case 'data': return { tipo: 'data' };
    case 'data_hora': return { tipo: 'instante' };
    case 'logico': return { tipo: 'booleano' };
    case 'opcao': return { tipo: 'opcao', opcoes: (campo.opcoes ?? []).map((/** @type {any} */ o) => o?.id) };
    case 'opcoes': return { tipo: 'tabela', campos: { opcao: { tipo: 'opcao', opcoes: (campo.opcoes ?? []).map((/** @type {any} */ o) => o?.id) } } };
    case 'vinculo': return varios ? { tipo: 'tabela', campos: { id: { tipo: 'texto' } } } : { tipo: 'texto' };
    case 'arquivos': return { tipo: 'tabela', campos: {} };
    case 'linhas': return { tipo: 'tabela', campos: camposNoMotor((campo.campos ?? []).filter((/** @type {any} */ f) => f?.aposentado !== true)) };
    default: return null;
  }
};
/** @param {Array<Record<string, any>>} campos @returns {Record<string, CampoDoMotor>} */
export const camposNoMotor = (campos) => Object.fromEntries(campos.flatMap((c) => {
  const m = campoNoMotor(c);
  return m && typeof c?.id === 'string' ? [[c.id, m]] : [];
}));

/** @param {Record<string, any>} campo @param {any} valor */
const valorNoMotor = (campo, valor) => {
  if (vazio(valor)) return Array.isArray(valor) ? [] : null;
  const base = tipoDe(campo.tipo)?.base;
  if (base === 'vinculo') return Array.isArray(valor) ? valor.map((v) => ({ id: v.id })) : valor.id;
  if (base === 'opcoes') return valor.map((/** @type {string} */ opcao) => ({ opcao }));
  if (base === 'arquivos') return valor.map(() => ({}));
  if (base === 'linhas') return valor.map((/** @type {any} */ l) => valoresNoMotor(campo.campos ?? [], l.valores ?? {}));
  return valor;
};
/** Os valores do registro na forma que o motor lê (e a mesma que relatórios e automações recebem). @param {Array<Record<string, any>>} campos @param {Record<string, any>} valores @returns {Record<string, any>} */
export const valoresNoMotor = (campos, valores) => Object.fromEntries(campos.filter((c) => campoNoMotor(c)).map((c) => [c.id, valorNoMotor(c, valores?.[c.id])]));

/** A árvore de um total de itens: é uma agregação comum do motor. @param {Record<string, any>} total */
export const arvoreDoTotal = (total) => ({
  op: 'se_vazio',
  args: [{ agregar: total?.operacao ?? 'soma', tabela: total?.itens, ...(total?.campo ? { valor: { campo: total.campo } } : {}) }, { valor: '0' }],
});
/** A conta de um campo calculado, ou `null`. @param {Record<string, any>} campo */
export const contaDoCampo = (campo) => (campo?.tipo === 'formula' ? campo.formula : campo?.tipo === 'totalizador' ? arvoreDoTotal(campo.total) : null);

/**
 * O motor preso a um conjunto de campos (o registro inteiro, ou os campos de um item).
 * @param {Array<Record<string, any>>} campos @param {{ hoje?: string }} [o]
 */
export const motorDe = (campos, o = {}) => {
  const mapa = camposNoMotor(campos);
  return {
    /** @param {any} arvore @returns {ResultadoDaConferencia} */
    conferirFormula: (arvore) => validarFormula(arvore, { campos: mapa }),
    /** @param {any} arvore @returns {ResultadoDaConferencia} */
    conferirCondicao: (arvore) => validarCondicao(arvore, { campos: mapa }),
    /** `valor` nulo sem erro = faltou preencher ou dividiu por zero. @param {any} arvore @param {Record<string, any>} valores @param {number} casas */
    calcular: (arvore, valores, casas) => {
      const r = /** @type {any} */ (avaliarFormula(arvore, valoresNoMotor(campos, valores), { campos: mapa, hoje: o.hoje, casas }));
      return { ok: r.ok === true, valor: r.valor ?? null, motivo: r.motivo ?? r.erro?.codigo ?? null };
    },
    /** @param {any} arvore @param {Record<string, any>} valores @returns {boolean} */
    vale: (arvore, valores) => avaliarCondicao(arvore, valoresNoMotor(campos, valores), { campos: mapa, hoje: o.hoje }),
  };
};
