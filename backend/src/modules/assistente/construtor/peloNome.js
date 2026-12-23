/**
 * MAK IA — o que a IA cita pelo nome que a pessoa lê vira o código do Studio (D-PROD-832): "Quantidade" por `c_quantidade`,
 * "Valores" por `g_valores`. Só quando um, e só um, tem aquele nome; na dúvida fica como veio, e a conferência devolve. Puro.
 */
import { ehObjeto, semAcento } from '../../../../../compartilhado/makStudio/index.js';

/** Onde se cita um campo só, e onde se cita uma lista deles. */
const CITA = new Set(['campo', 'vinculo', 'itens', 'agrupar', 'quadro_por', 'calendario_por']);
const CITA_VARIOS = new Set(['campos', 'filtros_rapidos', 'totais', 'grupos', 'colunas']);
const CITA_GRUPO = new Set(['grupo_acesso', 'grupo']);

/** Procura do lugar mais perto para o mais longe: dentro de um item, primeiro os campos do item. @param {any} v @param {any[][]} niveis */
const codigoDe = (v, niveis) => {
  if (typeof v !== 'string' || niveis.some((l) => l.some((c) => c?.id === v))) return v;
  for (const l of niveis) {
    // O campo que este pedido cria aparece duas vezes: no pedido e, já criado, no módulo.
    const servem = new Set(l.filter((c) => c?.aposentado !== true && semAcento(c?.rotulo) === semAcento(v)).map((c) => c.id));
    if (servem.size) return servem.size === 1 ? [...servem][0] : v;
  }
  return v;
};
/** @param {any} v @param {any[][]} niveis @returns {any} */
const varios = (v, niveis) => (Array.isArray(v) ? v.map((x) => varios(x, niveis)) : codigoDe(v, niveis));
const camposDe = (/** @type {any} */ c) => (Array.isArray(c?.campos) ? c.campos : []);

/**
 * @param {any} no @param {any[][]} niveis @param {any[]} grupos @returns {any}
 */
const andar = (no, niveis, grupos) => {
  if (Array.isArray(no)) return no.map((x) => andar(x, niveis, grupos));
  if (!ehObjeto(no)) return no;
  const aqui = no.tipo === 'subtabela' ? [camposDe(no), ...niveis] : niveis;
  // `{ itens, campo }`: o campo é um dos de dentro daquela lista.
  const lista = typeof no.itens === 'string' ? codigoDe(no.itens, niveis) : null;
  const daLista = lista ? [camposDe(niveis.flat().find((c) => c?.id === lista))] : null;
  return Object.fromEntries(Object.entries(no).map(([k, v]) => {
    if (CITA_GRUPO.has(k)) return [k, codigoDe(v, [grupos])];
    if (CITA.has(k) && typeof v === 'string') return [k, codigoDe(v, k === 'campo' && daLista ? daLista : aqui)];
    if (CITA_VARIOS.has(k) && Array.isArray(v)) return [k, v.map((x) => (ehObjeto(x) ? andar(x, aqui, grupos) : varios(x, aqui)))];
    return [k, andar(v, aqui, grupos)];
  }));
};
/**
 * Uma alteração com os códigos no lugar dos nomes. @param {any} a @param {any[]} campos os do módulo, inclusive os que este pedido cria @param {any[]} grupos
 */
export const comOsCodigos = (a, campos, grupos) => {
  if (!ehObjeto(a)) return a;
  const nomes = grupos.map((g) => ({ id: g?.id, rotulo: g?.nome }));
  if (typeof a.lista !== 'string') return andar(a, [campos], nomes);
  const { lista, ...resto } = a;
  const qual = codigoDe(lista, [campos]);
  return { ...andar(resto, [camposDe(campos.find((c) => c?.id === qual)), campos], nomes), lista: qual };
};
