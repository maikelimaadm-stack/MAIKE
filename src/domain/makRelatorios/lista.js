/**
 * Relatórios (D-PROD-738) — uma linha por relatório: os que ela guardou, os publicados e, para quem monta, os rascunhos.
 *
 * `chave` diz de onde ele vem: `g:<id>` guardado só por ela, `d:<id>` definição de todos.
 * @typedef {import('./palavras.js').SituacaoDoRelatorio} SituacaoDoRelatorio
 * @typedef {{ id: string, nome: string, descricao: string, fonte: string|null, periodo: any, comparar: string|null, situacao: SituacaoDoRelatorio, motivo: string|null, painel: { grupo: string|null, por_tempo: boolean }|null, por_tempo: boolean, grafico: boolean, so_de: { recorte: Record<string, string>, aceita: string[] } }} LinhaDoRelatorio `por_tempo`: a linha do tempo tem o período dela; `so_de`: o que ele já separa e por que cadastros ainda dá para separar
 */
/** @param {any} d um montado @returns {SituacaoDoRelatorio} */
export const situacaoDo = (d) => {
  if (d.situacao === 'desativado') return 'fora';
  if (d.situacao !== 'publicado') return 'rascunho';
  return d.versao_real !== null ? 'todos' : 'teste';
};
/** @param {string} id @param {any} c o que o servidor diz dele @param {SituacaoDoRelatorio} situacao @returns {LinhaDoRelatorio} */
const linha = (id, c, situacao) => ({ id, nome: c.nome, descricao: c.descricao ?? '', fonte: c.fonte ?? null, periodo: c.periodo ?? null, comparar: c.comparar ?? null, situacao, motivo: c.abre ? null : c.motivo ?? null, painel: c.painel ?? null, por_tempo: c.por_tempo === true, grafico: c.grafico === true, so_de: c.so_de ?? { recorte: {}, aceita: [] } });
/** O que aparece no painel desta lista de dados: o que ela guardou e o que vale para todos. @param {readonly LinhaDoRelatorio[]} linhas @param {string} fonte */
export const doPainel = (linhas, fonte) => {
  const daqui = linhas.filter((l) => l.painel && l.fonte === fonte && !l.motivo && ['so_eu', 'todos'].includes(l.situacao));
  // Publicado, o que ela guardou continua com ela: no painel aparece um só, o dela.
  const dela = new Set(daqui.filter((l) => l.situacao === 'so_eu').map((l) => nomeIgual(l.nome)));
  return daqui.filter((l) => l.situacao === 'so_eu' || !dela.has(nomeIgual(l.nome)));
};
const nomeIgual = (/** @type {unknown} */ n) => String(n ?? '').trim().toLocaleLowerCase('pt-BR');
/** O de todos com o mesmo nome e os mesmos dados. @param {readonly LinhaDoRelatorio[]} linhas @param {any} doc @returns {LinhaDoRelatorio|null} */
export const oDeTodosIgual = (linhas, doc) => linhas.find((l) => l.situacao === 'todos' && l.fonte === (doc?.fonte ?? null) && nomeIgual(l.nome) === nomeIgual(doc?.nome)) ?? null;

/** @param {{ publicados: any[], meus: any[], montados?: any[] }} r @returns {LinhaDoRelatorio[]} */
export const linhasDosRelatorios = (r) => comLinha(r, linha);
/** Também serve aos painéis. @template {{ nome: string }} L @param {{ publicados: any[], meus: any[], montados?: any[] }} r @param {(id: string, c: any, situacao: SituacaoDoRelatorio) => L} linha @returns {L[]} */
export const comLinha = ({ publicados, meus, montados = [] }, linha) => {
  // O que vale para todos mostra a versão publicada; o rascunho de quem monta fica para quando abre.
  const reais = new Map(publicados.filter((r) => r.ambiente === 'real').map((r) => [r.id, r]));
  const vistos = new Set(montados.map((d) => d.id));
  return [
    ...meus.map((r) => linha(`g:${r.id}`, r, 'so_eu')),
    ...montados.map((d) => linha(`d:${d.id}`, reais.get(d.id) ?? d, situacaoDo(d))),
    ...publicados.filter((r) => !vistos.has(r.id) && (r.ambiente === 'real' || !reais.has(r.id))).map((r) => linha(`d:${r.id}`, r, r.ambiente === 'real' ? 'todos' : 'teste')),
  ].sort((a, b) => a.nome.localeCompare(b.nome));
};
/** @param {string} chave */
export const lerChave = (chave) => ({ guardado: chave.startsWith('g:'), id: chave.slice(2) });
