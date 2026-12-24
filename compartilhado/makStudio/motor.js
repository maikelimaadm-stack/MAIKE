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
  avaliarCondicao, avaliarFormula, converterGrandeza, unidadeCanonica, validarCondicao, validarFormula,
} from '../plataforma/index.js';
import { casasDoCampo, grandezaDoCampo, levaFormula, tipoDe, unidadeDoCampo, vazio } from './tipos.js';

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

/**
 * Um campo do Studio como o motor o vê; `null` = não pode ser citado numa conta.
 * @param {Record<string, any>} campo @param {readonly Record<string, any>[]} [campos] os do mesmo módulo @returns {CampoDoMotor|null}
 */
export const campoNoMotor = (campo, campos = []) => {
  const base = tipoDe(campo?.tipo)?.base;
  const varios = campo?.multiplo === true;
  switch (base) {
    case 'texto': case 'texto_longo': case 'hora': return { tipo: 'texto' };
    case 'sequencia': return { tipo: 'inteiro' };
    // Sempre decimal: o campo que hoje é inteiro pode ter registro antigo com casas, e a média de inteiros também tem.
    case 'numero': return { tipo: 'decimal', casas: casasDoCampo(campo, campos) || 2, ...medidaNoMotor(campo) };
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
  const m = campoNoMotor(c, campos);
  return m && typeof c?.id === 'string' ? [[c.id, m]] : [];
}));

/** @param {Record<string, any>} campo @param {any} valor */
export const valorNoMotor = (campo, valor) => {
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
export const contaDoCampo = (campo) => (levaFormula(campo?.tipo) ? campo.formula : campo?.tipo === 'totalizador' ? arvoreDoTotal(campo.total) : null);

/** Os números escritos dentro de uma conta; o que se compara numa condição não é fator de nada. @param {any} no @returns {string[]} */
const numerosEscritos = (no) => {
  if (Array.isArray(no)) return no.flatMap(numerosEscritos);
  if (no === null || typeof no !== 'object') return [];
  return Object.entries(no).flatMap(([k, x]) => (k === 'condicao' || k === 'onde' ? [] : k === 'valor' && typeof x === 'string' ? (/^-?\d+(\.\d+)?$/.test(x) ? [x] : []) : numerosEscritos(x)));
};
/**
 * A conta está na mesma medida do campo, mas noutra unidade (5 toneladas guardadas como "5 kg")? Quem escreveu o fator na
 * conta (× 1000) já converteu. Medida composta ou diferente é escolha de quem montou: preço por m³ é só "dinheiro" no campo.
 * @param {Record<string, any>} campo @param {{ grandeza?: any }} conta o que `conferirFormula` devolveu
 */
export const unidadeTrocada = (campo, conta) => {
  const unidade = grandezaDoCampo(campo) ? unidadeDoCampo(campo) : null;
  const grandeza = grandezaDoCampo(campo);
  const [chave, outra] = Object.keys(conta.grandeza ?? {});
  if (!unidade || typeof grandeza !== 'string' || !chave || outra || conta.grandeza[chave] !== 1 || chave.split(':')[0] !== grandeza) return false;
  const r = converterGrandeza(conta.grandeza, unidade);
  if (!r || r.fator.n === r.fator.d) return false;
  const { n, d } = r.fator;
  return !numerosEscritos(contaDoCampo(campo)).some((v) => { const [i, f = ''] = v.replace('-', '').split('.'); const [a, b] = [BigInt(i + f), 10n ** BigInt(f.length)]; return a * d === n * b || a * n === d * b; });
};
/** Em que unidade o número do campo está. O calculado que não diz a sua está na da conta. @param {Array<Record<string, any>>} campos @param {Record<string, any>|undefined} campo @returns {string|null} */
export const unidadeGuardada = (campos, campo) => {
  if (!campo) return null;
  const conta = grandezaDoCampo(campo) ? null : contaDoCampo(campo);
  if (!conta) return unidadeDoCampo(campo);
  const g = /** @type {any} */ (motorDe(campos).conferirFormula(conta)).grandeza;
  return g && Object.keys(g).length === 1 ? unidadeCanonica(g) || null : null;
};

/**
 * O número está na medida que o outro módulo espera? Dinheiro: em dinheiro ou sem medida. Estoque: uma medida só, que se conte ou
 * se pese; kg × R$ não é quantidade de nada. @param {string|undefined} medida @param {Array<Record<string, any>>} campos @param {Record<string, any>} campo
 */
export const medidaServe = (medida, campos, campo) => {
  if (!medida) return true;
  if (campo.tipo === 'percentual') return false;
  const g = grandezaDoCampo(campo);
  const conta = g ? null : contaDoCampo(campo);
  const partes = Object.entries(typeof g === 'string' ? { [g]: 1 } : g ?? (conta && /** @type {any} */ (motorDe(campos).conferirFormula(conta)).grandeza) ?? {});
  if (partes.length > 1 || (partes.length && partes[0][1] !== 1)) return false;
  const nome = partes.length ? partes[0][0].split(':')[0] : null;
  return nome === null || (medida === 'dinheiro' ? nome === 'dinheiro' : !['dinheiro', 'tempo', 'dias'].includes(nome));
};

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
    conferirCondicao: (arvore) => validarCondicao(arvore, { campos: mapa, acusarTrocados: true }),
    /** `valor` nulo sem erro = faltou preencher ou dividiu por zero. @param {any} arvore @param {Record<string, any>} valores @param {number} casas */
    calcular: (arvore, valores, casas) => {
      const r = /** @type {any} */ (avaliarFormula(arvore, valoresNoMotor(campos, valores), { campos: mapa, hoje: o.hoje, casas }));
      return { ok: r.ok === true, valor: r.valor ?? null, motivo: r.motivo ?? r.erro?.codigo ?? null };
    },
    /** @param {any} arvore @param {Record<string, any>} valores @returns {boolean} */
    vale: (arvore, valores) => avaliarCondicao(arvore, valoresNoMotor(campos, valores), { campos: mapa, hoje: o.hoje }),
  };
};
