/**
 * MAK Studio — a visão guardada: a lista de um módulo como a pessoa a deixou. O documento tem uma lista fechada de chaves e
 * nada nele é executado: cada pedaço é conferido contra a definição, ao gravar e ao abrir.
 *
 *   busca    o texto procurado
 *   filtros  [{ campo, op, v1, v2, valores }]: a condição e os valores marcados, sem depender do idioma (código da opção, número com
 *            ponto, dia ISO); o que só existe escrito vai como { texto }
 *   ordem    { campo, direcao }
 *   colunas  os campos à vista, na ordem
 *   forma    { modo, campo }: `campo` só no quadro e no calendário
 *
 * O que falta no documento está como o módulo abre. O que saiu do módulo ou que a pessoa não vê
 * sai do documento, e só se diz quantos são.
 */

import { LIMITES, ehObjeto, textoLimpo } from './constantes.js';
import { ORDENS_DO_REGISTRO } from './consulta.js';
import { MODOS_DA_LISTA } from './definicao.js';
import { listaDoModulo, visoesDoModulo } from './tela.js';

/** A coluna da situação do registro, que não é um campo. */
export const COLUNA_DA_SITUACAO = '_situacao';
/** As condições do filtro de coluna que o sistema já tem; `''` = só os valores marcados. */
export const CONDICOES_DA_LISTA = Object.freeze(['', 'ig', 'dif', 'mai', 'maie', 'men', 'mene', 'entre', 'com', 'ter', 'cont', 'ncont']);

/** @typedef {string|number|boolean|string[]|{ texto: string }} ValorGuardado */
/** @typedef {{ campo: string, op: string, v1: string, v2: string, valores: ValorGuardado[]|null }} FiltroGuardado */
/** @typedef {{ busca?: string, filtros?: FiltroGuardado[], ordem?: { campo: string, direcao: 'asc'|'desc' }, colunas?: string[], forma?: { modo: string, campo?: string } }} DadosDaVisao */

const soAs = (/** @type {any} */ o, /** @type {readonly string[]} */ chaves) => ehObjeto(o) && Object.keys(o).every((k) => chaves.includes(k));
const texto = (/** @type {any} */ v, max = 300) => typeof v === 'string' && v.length <= max && textoLimpo(v);
const valorServe = (/** @type {any} */ v) => texto(v) || typeof v === 'boolean' || Number.isSafeInteger(v) || (Array.isArray(v) && v.length <= LIMITES.opcoes && v.every((x) => texto(x, 64))) || (soAs(v, ['texto']) && texto(v.texto, LIMITES.textoLongo));
const filtroServe = (/** @type {any} */ f) => soAs(f, ['campo', 'op', 'v1', 'v2', 'valores']) && texto(f.campo, 64) && CONDICOES_DA_LISTA.includes(f.op) && texto(f.v1) && texto(f.v2)
  && (f.valores === null ? f.op !== '' : Array.isArray(f.valores) && f.valores.length > 0 && f.valores.length <= LIMITES.valoresNaVisao && f.valores.every(valorServe));
/** @type {Record<string, (v: any) => boolean>} */
const SERVE = {
  busca: (v) => texto(v, 100),
  filtros: (v) => Array.isArray(v) && v.length <= LIMITES.campos + 1 && v.every(filtroServe) && new Set(v.map((f) => f.campo)).size === v.length,
  ordem: (v) => soAs(v, ['campo', 'direcao']) && texto(v.campo, 64) && ['asc', 'desc'].includes(v.direcao),
  colunas: (v) => Array.isArray(v) && v.length > 0 && v.length <= LIMITES.campos + 1 && v.every((x) => texto(x, 64)) && new Set(v).size === v.length,
  forma: (v) => soAs(v, ['modo', 'campo']) && MODOS_DA_LISTA.includes(v.modo) && (['quadro', 'calendario'].includes(v.modo) ? texto(v.campo, 64) : v.campo === undefined),
};

/**
 * Confere o documento e tira dele o que esta pessoa não vê. @param {Record<string, any>} def @param {import('./acesso.js').GruposDaPessoa} grupos @param {any} dados
 * @returns {{ ok: true, dados: DadosDaVisao, fora: number }|{ ok: false }} `fora`: quantos campos saíram, nunca quais
 */
export const conferirVisao = (def, grupos, dados) => {
  if (!soAs(dados, Object.keys(SERVE)) || !Object.entries(dados).every(([k, v]) => SERVE[k](v)) || JSON.stringify(dados).length > LIMITES.letrasDaVisao) return { ok: false };
  // Só o que esta pessoa tem na lista dela: o filtro de uma coluna que saiu não acharia nada, e ela nem o veria ligado.
  const lista = listaDoModulo(def, grupos);
  const [daLista, formas] = [new Set([COLUNA_DA_SITUACAO, ...[...lista.colunas, ...lista.filtros.filter((/** @type {any} */ f) => f.rapido)].map((c) => c.id)]), visoesDoModulo(def, grupos)];
  /** @type {Set<string>} */ const fora = new Set();
  const fica = (/** @type {string} */ id, /** @type {boolean} */ sim) => { if (!sim) fora.add(id); return sim; };
  const { busca, filtros, ordem, colunas, forma } = /** @type {DadosDaVisao} */ (dados);
  const doModo = forma?.campo === undefined || fica(forma.campo, formas[/** @type {'quadro'|'calendario'} */ (forma.modo)].some((c) => c.id === forma.campo));
  const ficam = (filtros ?? []).filter((f) => fica(f.campo, daLista.has(f.campo)));
  const aVista = (colunas ?? []).filter((id) => fica(id, daLista.has(id)));
  const emOrdem = ordem && (ORDENS_DO_REGISTRO.includes(ordem.campo) || ordem.campo === lista.ordem.campo || fica(ordem.campo, daLista.has(ordem.campo)));
  return {
    ok: true,
    dados: {
      ...(busca ? { busca } : {}), ...(ficam.length ? { filtros: ficam } : {}), ...(emOrdem ? { ordem } : {}),
      ...(aVista.length ? { colunas: aVista } : {}), ...(forma && doModo ? { forma } : {}),
    },
    fora: fora.size,
  };
};
