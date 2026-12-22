/**
 * MAK Studio — ligação com o motor de fórmulas e condições da plataforma (`compartilhado/plataforma`).
 *
 * O Studio NÃO tem motor próprio: traduz os seus campos para os do motor comum (o mesmo dos relatórios, indicadores e
 * automações) e guarda as fórmulas e condições exatamente na gramática dele: árvores de dados com campos citados pelo
 * id, nunca texto executável.
 *
 * Unidade: o motor conta na unidade canônica (kg, ha, L, km, h). Um campo guardado em outra (m³, minuto, saca) entra na
 * conta como número puro, e por isso o motor recusa somá-lo com quem está na canônica, em vez de somar errado.
 */

import {
  avaliarCondicao, avaliarFormula, lerGrandeza, unidadeCanonica, validarCondicao, validarFormula,
} from '../plataforma/index.js';
import { casasDoCampo, grandezaDoCampo, tipoDe, unidadeDoCampo, vazio } from './tipos.js';

/**
 * @typedef {import('../plataforma/campos.js').Campo} CampoDoMotor
 * @typedef {{ ok: boolean, dependencias: string[], erros: Array<{ codigo: string, mensagem: string, caminho: string }> }} ResultadoDaConferencia
 */

/** Grandeza que o motor pode usar: só quando o número está mesmo na unidade canônica. @param {Record<string, any>} campo */
const grandezaNoMotor = (campo) => {
  const g = grandezaDoCampo(campo);
  if (!g) return undefined;
  const canonica = unidadeCanonica(lerGrandeza(g));
  return unidadeDoCampo(campo) === canonica ? g : undefined;
};

/** Um campo do Studio como o motor o vê; `null` = não pode ser citado numa conta. @param {Record<string, any>} campo @returns {CampoDoMotor|null} */
export const campoNoMotor = (campo) => {
  const base = tipoDe(campo?.tipo)?.base;
  const varios = campo?.multiplo === true;
  switch (base) {
    case 'texto': case 'texto_longo': case 'hora': return { tipo: 'texto' };
    case 'sequencia': return { tipo: 'inteiro' };
    case 'numero': return { tipo: casasDoCampo(campo) === 0 ? 'inteiro' : 'decimal', casas: casasDoCampo(campo), grandeza: grandezaNoMotor(campo) };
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
