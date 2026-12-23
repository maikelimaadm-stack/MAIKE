/**
 * Relatórios (D-PROD-738) — uma linha por relatório: os que ela guardou, os publicados e, para quem monta, os rascunhos.
 *
 * `chave` diz de onde ele vem: `g:<id>` guardado só por ela, `d:<id>` definição de todos.
 * @typedef {import('./palavras.js').SituacaoDoRelatorio} SituacaoDoRelatorio
 * @typedef {{ id: string, nome: string, descricao: string, fonte: string|null, periodo: any, comparar: string|null, situacao: SituacaoDoRelatorio, motivo: string|null }} LinhaDoRelatorio
 */
/** @param {any} d um montado @returns {SituacaoDoRelatorio} */
export const situacaoDo = (d) => {
  if (d.situacao === 'desativado') return 'fora';
  if (d.situacao !== 'publicado') return 'rascunho';
  return d.versao_real !== null ? 'todos' : 'teste';
};
/** @param {string} id @param {any} c o que o servidor diz dele @param {SituacaoDoRelatorio} situacao @returns {LinhaDoRelatorio} */
const linha = (id, c, situacao) => ({ id, nome: c.nome, descricao: c.descricao ?? '', fonte: c.fonte ?? null, periodo: c.periodo ?? null, comparar: c.comparar ?? null, situacao, motivo: c.abre ? null : c.motivo ?? null });

/** @param {{ publicados: any[], meus: any[], montados?: any[] }} r @returns {LinhaDoRelatorio[]} */
export const linhasDosRelatorios = ({ publicados, meus, montados = [] }) => {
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
