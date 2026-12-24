/**
 * Os registros por trás de uma linha do relatório agrupado (D-PROD-852). `dentro` diz de qual linha: `{ bem: 'TRATOR', data_mes: '2026-11' }`,
 * com os valores que a própria linha mostra; menos grupos que os do relatório servem para o subtotal. Não há conta nova: são as linhas que
 * entraram naquele número, separadas pela mesma chave que as juntou, e mostradas como lista. Puro.
 */
import { ErroPlataforma, ehNumerico } from '../index.js';
import { dataDoPeriodo, doMapa } from '../leitura.js';
import { TOTAIS_DA_LISTA, agrupado, idDoGrupo } from './definicao.js';
import { semCaixa, valorDoGrupo } from './montar.js';

/** @typedef {import('./definicao.js').OQueExiste} OQueExiste */
/** Mais do que isto não cabe na janela; a planilha do relatório em lista leva as outras. */
export const COLUNAS_DO_DETALHE = 9;
const TEXTOS = 5;

/** Os grupos de que a linha fala. @param {any} doc @param {Record<string, any>} dentro @returns {any[]} */
const gruposDe = (doc, dentro) => {
  const grupos = (doc.grupos ?? []).filter((/** @type {any} */ g) => Object.hasOwn(dentro, idDoGrupo(g)));
  if (!agrupado(doc) || grupos.length !== Object.keys(dentro).length) throw new ErroPlataforma('DETALHE_INVALIDO', 'esta linha não é deste relatório', 'dentro');
  return grupos;
};
/** Só as linhas que entraram naquela. @param {any} doc @param {Record<string, any>} dentro @param {Array<Record<string, any>>} linhas */
export const linhasDaLinha = (doc, dentro, linhas) => {
  const grupos = gruposDe(doc, dentro);
  const chave = JSON.stringify(grupos.map((g) => semCaixa(dentro[idDoGrupo(g)] ?? null)));
  return linhas.filter((l) => JSON.stringify(grupos.map((g) => semCaixa(valorDoGrupo(g, l)))) === chave);
};
/**
 * O documento da lista: a data, o que o relatório soma (com o mesmo total, e à vista sem rolar) e os textos que dizem qual registro é. O que é igual em todas, porque
 * a linha já diz, não se repete. @param {any} doc já conferido para quem abre @param {OQueExiste} existe @param {Record<string, any>} dentro @returns {any}
 */
export const documentoDoDetalhe = (doc, existe, dentro) => {
  const fonte = /** @type {any} */ (doMapa(existe.fontes, doc.fonte));
  const iguais = new Set(gruposDe(doc, dentro).filter((g) => !g.por || g.por === 'dia').map((g) => g.campo));
  const unidades = new Set(fonte.campos.map((/** @type {any} */ c) => c.unidade_de).filter(Boolean));
  const serve = (/** @type {any} */ c) => c && !iguais.has(c.id) && !unidades.has(c.id) && !c.cadastro;
  const campo = (/** @type {string} */ id) => fonte.campos.find((/** @type {any} */ c) => c.id === id);
  const data = dataDoPeriodo(fonte, doc.periodo);
  /** @type {Map<string, any>} */ const somados = new Map();
  for (const c of doc.colunas) if (c.campo && !somados.has(c.campo)) somados.set(c.campo, c);
  const textos = fonte.campos.filter((/** @type {any} */ c) => c !== data && !ehNumerico(c.tipo) && c.tipo !== 'booleano' && !somados.has(c.id));
  const numeros = [...[...somados.keys()].map(campo), ...fonte.campos.filter((/** @type {any} */ c) => ehNumerico(c.tipo) && !somados.has(c.id))];
  const somadosAntes = numeros.slice(0, somados.size);
  const vistos = [...new Set([data, ...somadosAntes, ...textos.filter(serve).slice(0, TEXTOS), ...numeros])].filter(serve).slice(0, COLUNAS_DO_DETALHE);
  const colunas = vistos.map((c) => { const { conta } = somados.get(c.id) ?? {}; return { id: c.id, campo: c.id, ...(TOTAIS_DA_LISTA.includes(conta) && ehNumerico(c.tipo) ? { total: conta } : {}) }; });
  return {
    ...doc, grupos: [], colunas, comparar: null, indicadores: [], subtotais: false, totais: true, limite: null, ordenar: data && serve(data) ? [{ coluna: data.id, sentido: 'decresce' }] : [],
    cruzar: undefined, grafico: undefined, indicador: undefined, destaques: undefined, painel: undefined,
  };
};

/** A coluna que ninguém preencheu em registro nenhum desta linha só toma lugar. @template {{ colunas: any[], linhas: any[] }} T @param {T} pronto @returns {T} */
export const semColunasVazias = (pronto) => {
  const cheias = pronto.colunas.filter((c) => pronto.linhas.some((l) => (l.valores[c.id] ?? '') !== ''));
  return { ...pronto, colunas: cheias.length ? cheias : pronto.colunas };
};
