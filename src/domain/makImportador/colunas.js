/**
 * Qual coluna é qual campo (D-PROD-739): o rascunho da tela, a partir do que o servidor sugere, e o que ainda falta. Nada daqui
 * grava; quem confirma é o servidor, em `conferirPlanilha`.
 *
 * @typedef {{ campo: string, formato: string|null }} Ligada
 * @typedef {{ aba: number, cabecalho: number, colunas: Record<number, Ligada>, padroes: Record<string, string>, parecidas: boolean }} Rascunho
 *   `colunas`: pela posição na planilha, só as que entram; `padroes`: o valor igual para todas as linhas, por campo (vazio enquanto a pessoa não escolhe)
 */
import { acharModelo } from '../../../compartilhado/plataforma/importador/reconhecer.js';

const DE_NUMERO = Object.freeze(['inteiro', 'decimal', 'dinheiro']);
/** @param {any[]} lista @returns {Record<number, Ligada>} */
const ligadas = (lista) => Object.fromEntries(lista.map((c) => [c.coluna, { campo: c.campo, formato: c.formato ?? null }]));

/** Obrigatório sem coluna já aparece com o lugar do valor igual para todas. @param {Rascunho} r @param {any} destino @returns {Rascunho} */
const comOsObrigatorios = (r, destino) => {
  const usados = new Set(Object.values(r.colunas).map((c) => c.campo));
  const faltam = destino.campos.filter((/** @type {any} */ c) => c.obrigatorio && !usados.has(c.id) && !(c.id in r.padroes));
  return faltam.length ? { ...r, padroes: { ...r.padroes, ...Object.fromEntries(faltam.map((/** @type {any} */ c) => [c.id, ''])) } } : r;
};

/** De onde a pessoa começa: o que ela já confirmou, o modelo que serve nesta planilha ou a sugestão. @param {any} sugestao @param {any} importacao @returns {Rascunho} */
export const rascunhoDa = (sugestao, importacao) => {
  const { aba, cabecalho, colunas, modelo, destino } = sugestao;
  const confirmada = importacao.aba === aba && importacao.cabecalho === cabecalho ? importacao.correspondencia : null;
  const de = confirmada ?? modelo ?? { colunas: colunas.filter((/** @type {any} */ c) => c.sugestao.campo).map((/** @type {any} */ c) => ({ coluna: c.coluna, campo: c.sugestao.campo })) };
  return comOsObrigatorios({ aba, cabecalho, colunas: ligadas(de.colunas), padroes: { ...(de.padroes ?? {}) }, parecidas: confirmada?.gravar_parecidas === true }, destino);
};

/** Liga a coluna ao campo, ou deixa de trazer. O campo sai de onde estava: cada um vem de um lugar só. @param {Rascunho} r @param {number} coluna @param {string} campo vazio = não trazer @returns {Rascunho} */
export const ligar = (r, coluna, campo) => {
  const colunas = Object.fromEntries(Object.entries(r.colunas).filter(([n, c]) => Number(n) !== coluna && c.campo !== campo));
  if (!campo) return { ...r, colunas };
  const { [campo]: _sai, ...padroes } = r.padroes;
  return { ...r, colunas: { ...colunas, [coluna]: { campo, formato: null } }, padroes };
};
/** @param {Rascunho} r @param {number} coluna @param {string} formato @returns {Rascunho} */
export const lerComo = (r, coluna, formato) => ({ ...r, colunas: { ...r.colunas, [coluna]: { ...r.colunas[coluna], formato } } });
/** @param {Rascunho} r @param {string} campo @param {string|null} valor nulo tira @returns {Rascunho} */
export const igualParaTodas = (r, campo, valor) => {
  const { [campo]: _sai, ...padroes } = r.padroes;
  return { ...r, padroes: valor === null ? padroes : { ...r.padroes, [campo]: valor } };
};

/** A escolha de como ler que a coluna pede: `null` se o conteúdo já prova. @param {any} coluna a do servidor @param {any} campo @returns {'data'|'numero'|null} */
export const duvidaDaColuna = (coluna, campo) => {
  const tipo = campo?.tipo === 'data' ? 'data' : DE_NUMERO.includes(campo?.tipo) ? 'numero' : null;
  return tipo && ['ambiguo', 'misturado'].includes(coluna[tipo]?.situacao) ? tipo : null;
};

/** Os modelos que servem nesta planilha, com as colunas já achadas. @param {any[]} modelos @param {any} sugestao @returns {any[]} */
export const modelosQueServem = (modelos, sugestao) => modelos.map((m) => acharModelo([m], sugestao.colunas, sugestao.destino)).filter(Boolean);
/** @param {Rascunho} r @param {any} modelo @param {any} destino @returns {Rascunho} */
export const comModelo = (r, modelo, destino) => comOsObrigatorios({ ...r, colunas: ligadas(modelo.colunas), padroes: { ...modelo.padroes } }, destino);

/** O que ainda falta para conferir, antes de perguntar ao servidor. @param {Rascunho} r @param {any} sugestao @returns {{ semColuna: string[], comoLer: string[] }} os nomes dos campos e os títulos das colunas */
export const oQueFalta = (r, sugestao) => {
  const { campos } = sugestao.destino;
  const usados = new Set(Object.values(r.colunas).map((c) => c.campo));
  return {
    semColuna: campos.filter((/** @type {any} */ c) => c.obrigatorio && !usados.has(c.id) && !r.padroes[c.id]?.trim()).map((/** @type {any} */ c) => c.nome),
    comoLer: sugestao.colunas.filter((/** @type {any} */ c) => { const l = r.colunas[c.coluna]; return l && !l.formato && duvidaDaColuna(c, campos.find((/** @type {any} */ x) => x.id === l.campo)); }).map((/** @type {any} */ c) => c.titulo || `${c.coluna + 1}`),
  };
};

/** @param {Rascunho} r o que vai para o servidor */
export const paraConferir = (r) => ({
  aba: r.aba, cabecalho: r.cabecalho, gravar_parecidas: r.parecidas,
  colunas: Object.entries(r.colunas).map(([coluna, c]) => ({ coluna: Number(coluna), campo: c.campo, ...(c.formato ? { formato: c.formato } : {}) })),
  padroes: Object.fromEntries(Object.entries(r.padroes).filter(([, v]) => v.trim())),
});

/** Os campos que entram, na ordem do cadastro, com a coluna de cada um. @param {Rascunho} r @param {any} destino @returns {Array<{ campo: any, coluna: number|null, igual: string }>} */
export const oQueEntra = (r, destino) => {
  const onde = new Map(Object.entries(r.colunas).map(([n, c]) => [c.campo, Number(n)]));
  return destino.campos.filter((/** @type {any} */ c) => onde.has(c.id) || r.padroes[c.id]?.trim()).map((/** @type {any} */ campo) => ({ campo, coluna: onde.get(campo.id) ?? null, igual: r.padroes[campo.id] ?? '' }));
};
/** O campo que dá nome à linha: o primeiro texto obrigatório. @param {ReturnType<typeof oQueEntra>} entra */
export const campoDoNome = (entra) => entra.find((e) => e.campo.obrigatorio && e.campo.tipo === 'texto' && e.coluna !== null) ?? entra.find((e) => e.coluna !== null) ?? null;
/** @param {{ coluna: number|null, igual: string }|null} e @param {string[]} celulas */
export const valorDaCelula = (e, celulas) => (e ? (e.coluna !== null && celulas[e.coluna]) || e.igual : '');
