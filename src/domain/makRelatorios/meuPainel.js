/** O painel montado pela pessoa (D-PROD-857), na tela: a lista, o que cada parte mostra e o que ainda dá para incluir. Puro. */
import { comLinha } from './lista';
import { comAEscolha, paraAFrente, pedidoDoCartao } from './painel';
import { periodoNaTela } from './palavras';
import { periodoDoIndicador } from './indicador';

/** @typedef {import('./lista').LinhaDoRelatorio} LinhaDoRelatorio @typedef {import('./palavras').SituacaoDoRelatorio} SituacaoDoRelatorio */
/** @typedef {{ id: string, nome: string, situacao: SituacaoDoRelatorio, documento: any }} LinhaDoPainel */
/** @param {{ publicados: any[], meus: any[], montados?: any[] }} r @returns {LinhaDoPainel[]} */
export const linhasDosPaineis = (r) => comLinha(r, (id, c, situacao) => ({ id, nome: c.nome, situacao, documento: c.documento }));
/** Os que se abrem para ver: o rascunho só aparece a quem monta, e o que saiu de uso, a ninguém. @param {readonly LinhaDoPainel[]} linhas */
export const paraVer = (linhas) => linhas.filter((l) => ['so_eu', 'todos', 'teste'].includes(l.situacao));

/** Os relatórios que se abrem. */
export const SE_ABREM = Object.freeze(['so_eu', 'todos']);
/** De onde vem o relatório da parte. @param {any} p */
export const chaveDaParte = (p) => (p.salvo ? `g:${p.salvo}` : `d:${p.relatorio}`);
/** @param {string} chave */
const daChave = (chave) => (chave.startsWith('g:') ? { salvo: chave.slice(2) } : { relatorio: chave.slice(2) });
/** A parte nova de um relatório da lista. @param {LinhaDoRelatorio} l */
export const parteDoRelatorio = (l) => ({ tipo: 'relatorio', ...daChave(l.id), mostra: l.grafico ? 'grafico' : 'tabela', largura: l.grafico ? 'meia' : 'inteira' });
/** Onde cada coisa da lista já está no painel. @param {any} doc @returns {Map<string, string>} */
export const jaIncluidos = (doc) => new Map(doc.partes.flatMap((/** @type {any} */ p) => (p.tipo === 'indicador' ? [[`i:${p.indicador}`, p.id]] : p.tipo === 'relatorio' ? [[chaveDaParte(p), p.id]] : [])));

/** O que o painel pode citar, para conferir na tela. @param {readonly LinhaDoRelatorio[]} relatorios @param {readonly any[]} indicadores */
export const existeNoPainel = (relatorios, indicadores) => ({
  indicadores: Object.fromEntries(indicadores.map((i) => [i.id, { nome: i.nome }])),
  relatorios: Object.fromEntries(relatorios.filter((l) => l.id.startsWith('d:') && l.situacao === 'todos').map((l) => [l.id.slice(2), { nome: l.nome }])),
});

/**
 * As partes na ordem dela, com os indicadores seguidos num grupo só. `fora`: as que esta pessoa não abre.
 * @param {any} doc @param {readonly LinhaDoRelatorio[]} relatorios @param {readonly any[]} indicadores
 * @returns {{ blocos: Array<{ id: string, tipo: 'indicadores', partes: any[] } | { id: string, tipo: 'titulo', parte: any } | { id: string, tipo: 'relatorio', parte: any, linha: LinhaDoRelatorio|null }>, fora: any[] }}
 */
export const blocosDoPainel = (doc, relatorios, indicadores) => {
  const porChave = new Map(relatorios.map((l) => [l.id, l]));
  const ve = new Set(indicadores.map((i) => i.id));
  /** @type {any[]} */
  const blocos = [];
  /** @type {any[]} */
  const fora = [];
  for (const parte of doc.partes) {
    const ultimo = blocos[blocos.length - 1];
    if (parte.tipo === 'titulo') blocos.push({ id: parte.id, tipo: 'titulo', parte });
    else if (parte.tipo === 'indicador') {
      if (!ve.has(parte.indicador)) fora.push(parte);
      else if (ultimo?.tipo === 'indicadores') ultimo.partes.push(parte);
      else blocos.push({ id: parte.id, tipo: 'indicadores', partes: [parte] });
    } else if (parte.tipo === 'relatorio') {
      const linha = porChave.get(chaveDaParte(parte)) ?? null;
      // Em rascunho, em teste ou fora de uso, ele aparece a quem monta, mas ainda não gera para ninguém.
      if (linha && !linha.motivo && SE_ABREM.includes(linha.situacao)) blocos.push({ id: parte.id, tipo: 'relatorio', parte, linha }); else fora.push(parte);
    }
  }
  return { blocos, fora };
};
/** O pedido de um relatório no período do painel; sem período, cada um no dele. @param {LinhaDoRelatorio} l @param {any} periodo @param {Record<string, string>} [recorte] */
export const pedidoDaParte = (l, periodo, recorte) => pedidoDoCartao({ id: l.id, chave: l.id, grupo: null, titulo: l.nome, por_tempo: l.por_tempo, periodo: l.periodo, so_de: l.so_de }, periodo, recorte);
/** O nome no cartão; quando ele não segue o período do painel, diz qual é o dele. @param {LinhaDoRelatorio} l @param {any} periodo @param {Record<string, string>} [recorte] */
export const tituloDaParte = (l, periodo, recorte = {}) => comAEscolha(l.periodo && (!periodo || paraAFrente(l.periodo)) ? `${l.nome} · ${periodoNaTela(l.periodo)}` : l.nome, l.so_de, recorte);
/** De quando é o indicador, onde o painel não diz: ele não tem período, ou o indicador é sempre o de agora. @param {any} i @param {any} periodo o do painel @returns {string} */
export const quandoDoIndicador = (i, periodo) => (i.periodo === null || (i.periodo && !periodo) ? periodoDoIndicador({ ...i, escolhido: periodo }) : '');
/** O mesmo contrato para um indicador. @param {any} i */
export const soDeDoIndicador = (i) => ({ recorte: {}, aceita: (i.recortes ?? []).map((/** @type {any} */ r) => r.campo) });
/** Por que cadastros alguma parte do painel se separa. @param {ReturnType<typeof blocosDoPainel>['blocos']} blocos @param {readonly any[]} indicadores @returns {string[]} */
export const aceitosDoPainel = (blocos, indicadores) => {
  const porId = new Map(indicadores.map((i) => [i.id, soDeDoIndicador(i).aceita]));
  return [...new Set(blocos.flatMap((b) => (b.tipo === 'relatorio' ? b.linha?.so_de.aceita ?? [] : b.tipo === 'indicadores' ? b.partes.flatMap((p) => porId.get(p.indicador) ?? []) : [])))];
};
/**
 * Para onde vai a parte, contando só as que aparecem: ao lado de uma escondida, mover um lugar não mudaria nada na tela.
 * @param {any} doc @param {readonly any[]} fora @param {string} id @returns {{ antes: number|null, depois: number|null }}
 */
export const vizinhosDaParte = (doc, fora, id) => {
  const vistas = doc.partes.filter((/** @type {any} */ p) => !fora.includes(p));
  const i = vistas.findIndex((/** @type {any} */ p) => p.id === id);
  const lugar = (/** @type {any} */ p) => (i >= 0 && p ? doc.partes.indexOf(p) : null);
  return { antes: lugar(vistas[i - 1]), depois: lugar(vistas[i + 1]) };
};
