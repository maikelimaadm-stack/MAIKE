/**
 * Os registros por trás de uma linha do relatório agrupado (D-PROD-852). `dentro` diz de qual linha: `{ bem: 'TRATOR', data_mes: '2026-11' }`,
 * com os valores que a própria linha mostra; menos grupos que os do relatório servem para o subtotal. Não há conta nova: são as linhas que
 * entraram naquele número, separadas pela mesma chave que as juntou, e mostradas como lista. Puro.
 */
import { ErroPlataforma, ehNumerico } from '../index.js';
import { dataDoPeriodo, doMapa } from '../leitura.js';
import { TOTAIS_DA_LISTA, agrupado, colunasDoRelatorio, idDoGrupo } from './definicao.js';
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
/** Só as linhas que entraram naquela. @param {any} doc @param {Record<string, any>} dentro @param {Array<Record<string, any>>} linhas @param {OQueExiste} existe */
export const linhasDaLinha = (doc, dentro, linhas, existe) => {
  const grupos = gruposDe(doc, dentro);
  const colunas = new Map(colunasDoRelatorio(doc, existe).map((c) => [c.id, c]));
  const chave = JSON.stringify(grupos.map((g) => semCaixa(dentro[idDoGrupo(g)] ?? null)));
  return linhas.filter((l) => JSON.stringify(grupos.map((g) => semCaixa(valorDoGrupo(g, l, colunas.get(idDoGrupo(g)))))) === chave);
};
/** Código que só o sistema usa não diz nada a quem lê. @param {any} c */
const paraLer = (c) => !c.cadastro && !c.interno && !c.id.endsWith('_id');
/**
 * O documento da lista: a data, o que o relatório soma (com o mesmo total, e à vista sem rolar) e os textos que dizem qual registro é. O que é
 * igual em todas, porque a linha já diz, não se repete. @param {any} doc já conferido para quem abre @param {OQueExiste} existe @param {Record<string, any>} dentro @returns {any}
 */
export const documentoDoDetalhe = (doc, existe, dentro) => {
  const fonte = /** @type {any} */ (doMapa(existe.fontes, doc.fonte));
  const campo = (/** @type {string} */ id) => fonte.campos.find((/** @type {any} */ c) => c.id === id);
  const iguais = new Set(gruposDe(doc, dentro).filter((g) => !g.por || g.por === 'dia').map((g) => g.campo));
  const unidades = new Set(fonte.campos.map((/** @type {any} */ c) => c.unidade_de).filter(Boolean));
  const data = dataDoPeriodo(fonte, doc.periodo);
  /** De cada número, a conta que vai no total: a soma, se houver. @type {Map<string, string|null>} */ const somados = new Map();
  for (const { campo: id, conta } of doc.colunas) if (id && campo(id) && (!somados.get(id) || conta === 'soma')) somados.set(id, ehNumerico(campo(id).tipo) && TOTAIS_DA_LISTA.includes(conta) ? conta : null);
  const comTotal = (/** @type {any} */ c) => Boolean(somados.get(c.id));
  const serve = (/** @type {any} */ c) => c && (!iguais.has(c.id) || comTotal(c)) && !unidades.has(c.id) && paraLer(c);
  const doRelatorio = [...somados.keys()].map(campo).filter((c) => ehNumerico(c.tipo));
  const textos = fonte.campos.filter((/** @type {any} */ c) => c !== data && !ehNumerico(c.tipo) && c.tipo !== 'booleano' && serve(c)).slice(0, TEXTOS);
  const vistos = [...new Set([data, ...doRelatorio, ...textos, ...fonte.campos.filter((/** @type {any} */ c) => ehNumerico(c.tipo))])].filter(serve).slice(0, COLUNAS_DO_DETALHE);
  // O código da coluna é curto: o do campo de um módulo ligado passa do que uma coluna aceita.
  const colunas = vistos.map((c, i) => ({ id: `c${i + 1}`, campo: c.id, ...(comTotal(c) ? { total: somados.get(c.id) } : {}) }));
  return {
    ...doc, grupos: [], colunas, comparar: null, indicadores: [], subtotais: false, totais: true, limite: null, ordenar: colunas.filter((c) => c.campo === data?.id).map((c) => ({ coluna: c.id, sentido: 'decresce' })),
    cruzar: undefined, grafico: undefined, indicador: undefined, destaques: undefined, painel: undefined,
  };
};
/** Na planilha, só o que ela pode levar: as colunas que o relatório não tinha não impedem de baixar o que ele já deixa. @param {any} doc o do detalhe @param {(campo: string) => boolean} pode */
export const soAsQueSaem = (doc, pode) => {
  const colunas = doc.colunas.filter((/** @type {any} */ c) => pode(c.campo));
  return { ...doc, colunas, ordenar: doc.ordenar.filter((/** @type {any} */ o) => colunas.some((/** @type {any} */ c) => c.id === o.coluna)) };
};

/** A coluna que ninguém preencheu em registro nenhum desta linha só toma lugar. @template {{ colunas: any[], linhas: any[] }} T @param {T} pronto @returns {T} */
export const semColunasVazias = (pronto) => {
  const cheias = pronto.colunas.filter((c) => pronto.linhas.some((l) => (l.valores[c.id] ?? '') !== ''));
  return { ...pronto, colunas: cheias.length ? cheias : pronto.colunas };
};
