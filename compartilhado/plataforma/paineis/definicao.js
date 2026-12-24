/**
 * Painel (D-PROD-857) — uma página com os relatórios, os gráficos e os indicadores que a pessoa escolheu, na ordem dela. O painel
 * não guarda conta nenhuma: cada parte aponta para um relatório ou indicador, e quem abre vê com a própria permissão.
 *
 * { formato, tipo: 'painel', nome, descricao, periodo, partes }
 *   periodo   nulo = cada parte no período dela; escolhido, vale para todas as que têm período
 *   partes    { id, tipo: 'indicador', indicador }
 *             { id, tipo: 'relatorio', relatorio: id do de todos | salvo: id do que é só da pessoa, mostra: grafico | tabela, largura: meia | inteira }
 *             { id, tipo: 'titulo', texto }
 *
 * Puro: serve à tela e ao servidor.
 */
import { ehObjeto } from '../alteracoes.js';
import { conferirLeitura, doMapa } from '../leitura.js';

/** @typedef {{ codigo: string, caminho: string, mensagem: string, impede: 'rascunho'|'publicacao' }} Problema */
/** @typedef {{ indicadores: Record<string, any>, relatorios?: Record<string, { nome: string }> }} OQueExisteNoPainel `relatorios`: os de todos, em uso */
export const FORMATO_PAINEL = 1;
export const TIPO_PAINEL = 'painel';
export const LIMITES_PAINEL = Object.freeze({ partes: 16, nome: 120, titulo: 60, texto: 600 });
export const MOSTRAS = Object.freeze(['grafico', 'tabela']);
export const LARGURAS = Object.freeze(['meia', 'inteira']);
/** O indicador que nasce de um relatório guardado só pela pessoa. */
const INDICADOR_SO_DELA = 'proprio.s_';
const RE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const CHAVES = Object.freeze(/** @type {Record<string, string[]>} */ ({
  indicador: ['id', 'tipo', 'indicador'], relatorio: ['id', 'tipo', 'relatorio', 'salvo', 'mostra', 'largura'], titulo: ['id', 'tipo', 'texto'],
}));

/** @param {string} [nome] */
export const painelVazio = (nome = '') => ({ formato: FORMATO_PAINEL, tipo: TIPO_PAINEL, nome, descricao: '', periodo: null, partes: /** @type {any[]} */ ([]) });

/** Duas partes que mostrariam a mesma coisa. @param {any} p */
export const oQueMostra = (p) => (p?.tipo === 'indicador' ? `i:${p.indicador}` : p?.tipo === 'relatorio' ? `r:${p.relatorio ?? ''}:${p.salvo ?? ''}:${p.mostra}` : null);

/**
 * Todos os problemas de uma vez. `daTela`: o aplicativo instalado pode ser mais antigo que o servidor, e a parte que ele ainda
 * não conhece não impede de ver nem de guardar. `paraTodos`: o que é só da pessoa não serve num painel de todos.
 * @param {any} doc @param {{ existe?: OQueExisteNoPainel, daTela?: boolean, paraTodos?: boolean }} contexto @returns {{ ok: boolean, guardavel: boolean, problemas: Problema[] }}
 */
export const conferirPainel = (doc, { existe, daTela = false, paraTodos = false } = {}) => {
  const lim = LIMITES_PAINEL;
  /** @type {Problema[]} */
  const problemas = [];
  const barra = (/** @type {string} */ codigo, /** @type {string} */ caminho, /** @type {string} */ mensagem) => { problemas.push({ codigo, caminho, mensagem, impede: 'rascunho' }); };
  const falta = (/** @type {string} */ codigo, /** @type {string} */ caminho, /** @type {string} */ mensagem) => { problemas.push({ codigo, caminho, mensagem, impede: 'publicacao' }); };
  const fim = () => ({ ok: !problemas.length, guardavel: !problemas.some((p) => p.impede === 'rascunho'), problemas });
  const so = (/** @type {any} */ o, /** @type {string[]} */ chaves, /** @type {string} */ caminho) => { if (!daTela) for (const k of Object.keys(o)) if (!chaves.includes(k)) barra('formato', caminho ? `${caminho}.${k}` : k, `"${k}" não faz parte de um painel`); };

  if (!ehObjeto(doc) || doc.tipo !== TIPO_PAINEL || doc.formato !== FORMATO_PAINEL) { barra('formato', '', 'não é um painel deste formato'); return fim(); }
  so(doc, [...Object.keys(painelVazio()), 'icone', 'categoria'], '');
  for (const k of ['icone', 'categoria']) if (doc[k] !== undefined && (typeof doc[k] !== 'string' || doc[k].length > lim.titulo)) barra('formato', k, `${k}: um texto de até ${lim.titulo} letras`);
  if (typeof doc.nome !== 'string') barra('formato', 'nome', 'o nome deve ser texto');
  else if (!doc.nome.trim()) falta('falta', 'nome', 'falta o nome');
  else if (doc.nome.length > lim.nome) barra('limite', 'nome', `o nome passa de ${lim.nome} letras`);
  if (doc.descricao && (typeof doc.descricao !== 'string' || doc.descricao.length > lim.texto)) barra('limite', 'descricao', `a descrição passa de ${lim.texto} letras`);
  if (doc.periodo !== null && doc.periodo !== undefined) {
    if (doc.periodo.campo !== undefined) barra('formato', 'periodo', 'o período do painel vale pela data de cada relatório');
    else if (ehObjeto(doc.periodo)) so(doc.periodo, ['tipo', 'dias', 'de', 'ate'], 'periodo');
    conferirLeitura({ periodo: doc.periodo }, {}, { barra, falta });
  }
  if (!Array.isArray(doc.partes) || doc.partes.length > lim.partes) { barra('formato', 'partes', `partes: uma lista de até ${lim.partes}`); return fim(); }
  if (!doc.partes.some((/** @type {any} */ p) => ['indicador', 'relatorio'].includes(p?.tipo))) falta('falta', 'partes', 'inclua um relatório ou um indicador');

  const ids = new Set();
  const vistas = new Set();
  doc.partes.forEach((/** @type {any} */ p, /** @type {number} */ i) => {
    const onde = `partes[${i}]`;
    if (!ehObjeto(p) || typeof p.id !== 'string' || !RE_ID.test(p.id)) { barra('formato', onde, 'a parte é { id, tipo, ... }'); return; }
    if (ids.has(p.id)) barra('repetido', onde, `parte repetida: ${p.id}`);
    ids.add(p.id);
    if (!Object.hasOwn(CHAVES, String(p.tipo))) { if (!daTela) barra('formato', `${onde}.tipo`, `tipo: ${Object.keys(CHAVES).join(', ')}`); return; }
    so(p, CHAVES[p.tipo], onde);
    const mostra = oQueMostra(p);
    if (mostra && vistas.has(mostra)) barra('repetido', onde, 'isto já está no painel');
    vistas.add(mostra);
    if (p.tipo === 'titulo') {
      if (typeof p.texto !== 'string' || p.texto.length > lim.titulo) barra('formato', `${onde}.texto`, `o título: um texto de até ${lim.titulo} letras`);
      else if (!p.texto.trim()) falta('falta', `${onde}.texto`, 'escreva o título, ou tire essa parte');
    } else if (p.tipo === 'indicador') {
      if (typeof p.indicador !== 'string') barra('formato', `${onde}.indicador`, 'o indicador é um código');
      else if (paraTodos && p.indicador.startsWith(INDICADOR_SO_DELA)) falta('so_da_pessoa', onde, 'há um indicador de um relatório que só você abre: publique o relatório antes, ou tire do painel');
      else if (existe && !doMapa(existe.indicadores, p.indicador)) falta('indicador_desconhecido', onde, 'um dos indicadores saiu de uso, ou você não pode ver: tire do painel');
    } else {
      const [deTodos, meu] = [p.relatorio !== undefined, p.salvo !== undefined];
      if (deTodos === meu || !RE_ID.test(String(p.relatorio ?? p.salvo))) barra('formato', onde, 'diga um só: relatorio ou salvo');
      if (!MOSTRAS.includes(p.mostra)) barra('formato', `${onde}.mostra`, `mostra: ${MOSTRAS.join(' ou ')}`);
      if (!LARGURAS.includes(p.largura)) barra('formato', `${onde}.largura`, `largura: ${LARGURAS.join(' ou ')}`);
      if (meu && paraTodos) falta('so_da_pessoa', onde, 'há um relatório que só você abre: publique ele antes, ou tire do painel');
      else if (deTodos && existe?.relatorios && !doMapa(existe.relatorios, p.relatorio)) falta('relatorio_desconhecido', onde, 'um dos relatórios saiu de uso, ou não chega a esta fazenda: tire do painel');
    }
  });
  return fim();
};
