/**
 * D-PROD-874 — a lista de planejamentos em páginas: o filtro, a busca, a ordem, os totais e as opções dos filtros valem
 * para o conjunto inteiro, e só a página sai completa.
 *
 * O mesmo arquivo está no servidor (`backend/src/modules/processosArea/`) e no app (`src/domain/atividades/`), que faz a
 * mesma conta com a cópia do aparelho quando não há internet; um smoke confere que os dois são iguais.
 */

export const SITUACAO_TODAS = "TODAS";
export const FILTRO_TODOS = "TODOS";
export const FILTRO_SO_ATRASADOS = "ATRASADOS";
/** Pela área, como a grade abre; ou como a lista inteira sempre veio (início mais novo primeiro). */
export const ORDEM_DA_GRADE = "area";
export const ORDEM_DA_LISTA = "lista";

/**
 * O que a conta precisa de cada planejamento (o resto da linha não importa aqui).
 * @typedef {{ id: string, area_id?: string|null, area_nome?: string|null, setor_id?: string|null, setor_nome?: string|null,
 *   modelo_processo_id?: string|null, modelo_processo_nome?: string|null, observacao?: string|null, situacao?: string|null,
 *   data_inicio?: string|null, atraso_dias?: number|null }} LinhaDeProcesso
 * @typedef {{ situacao?: string, modelo?: string, setor?: string, atraso?: string, q?: string }} FiltrosDeProcesso
 * @typedef {{ i: string, a: string, d: string }} CursorDeProcesso
 */

// A mesma régua da grade do app (`compararTextoBase1`): "PASTO 2" antes de "PASTO 10".
const compararNomes = new Intl.Collator("pt-BR", { numeric: true }).compare;
const texto = (/** @type {unknown} */ v) => (v === null || v === undefined ? "" : String(v));
const cru = (/** @type {string} */ a, /** @type {string} */ b) => (a < b ? -1 : a > b ? 1 : 0);

/** O texto em que a busca procura. @param {LinhaDeProcesso} p */
export const textoDeBuscaDoProcesso = (p) => [p.area_nome, p.setor_nome, p.modelo_processo_nome, p.observacao].filter(Boolean).join(" ").toLowerCase();

/** Situação, modelo e setor (o atraso e a busca à parte). @param {LinhaDeProcesso} p @param {FiltrosDeProcesso} f */
export const casaNosFiltros = (p, { situacao = SITUACAO_TODAS, modelo = FILTRO_TODOS, setor = FILTRO_TODOS }) =>
  (situacao === SITUACAO_TODAS || p.situacao === situacao) &&
  (modelo === FILTRO_TODOS || texto(p.modelo_processo_id) === modelo) &&
  (setor === FILTRO_TODOS || texto(p.setor_id) === setor);

/** @param {LinhaDeProcesso} p @param {string|undefined} atraso */
export const casaNoAtraso = (p, atraso) => atraso !== FILTRO_SO_ATRASADOS || Number(p.atraso_dias ?? 0) > 0;

/** @param {LinhaDeProcesso} p @param {string|undefined} q */
export const casaNaBusca = (p, q) => {
  const termo = texto(q).trim().toLowerCase();
  return !termo || textoDeBuscaDoProcesso(p).includes(termo);
};

/** Início mais novo primeiro, depois a área e o id. @param {CursorDeProcesso} a @param {CursorDeProcesso} b */
const lugarNaLista = (a, b) => cru(b.d, a.d) || cru(a.a, b.a) || cru(a.i, b.i);
/** @param {CursorDeProcesso} a @param {CursorDeProcesso} b */
const lugarNaGrade = (a, b) => compararNomes(a.a.toLowerCase(), b.a.toLowerCase()) || lugarNaLista(a, b);

/** O lugar da linha na ordem: é o que o cursor da próxima página guarda. @param {LinhaDeProcesso} p @returns {CursorDeProcesso} */
export const lugarDoProcesso = (p) => ({ i: String(p.id), a: texto(p.area_nome), d: texto(p.data_inicio) });

/** Dois planejamentos na ordem da lista inteira. @param {LinhaDeProcesso} a @param {LinhaDeProcesso} b */
export const compararNaLista = (a, b) => lugarNaLista(lugarDoProcesso(a), lugarDoProcesso(b));

/**
 * As linhas na ordem pedida. A ordem "lista" é a que já veio do banco.
 * @template {LinhaDeProcesso} T @param {T[]} linhas @param {string} [ordem] @returns {T[]}
 */
export const naOrdemPedida = (linhas, ordem = ORDEM_DA_GRADE) =>
  ordem === ORDEM_DA_LISTA
    ? linhas
    : linhas
        .map((p) => ({ p, lugar: lugarDoProcesso(p) }))
        .sort((x, y) => lugarNaGrade(x.lugar, y.lugar))
        .map(({ p }) => p);

/**
 * De onde a próxima página começa. A linha do cursor pode ter saído (excluída, ou não passa mais no filtro): vale o lugar dela.
 * @param {LinhaDeProcesso[]} linhas na ordem @param {CursorDeProcesso|null|undefined} cursor @param {string} [ordem]
 */
export const comecoDaPagina = (linhas, cursor, ordem = ORDEM_DA_GRADE) => {
  if (!cursor) return 0;
  const dela = linhas.findIndex((p) => String(p.id) === cursor.i);
  if (dela >= 0) return dela + 1;
  const comparar = ordem === ORDEM_DA_LISTA ? lugarNaLista : lugarNaGrade;
  const depois = linhas.findIndex((p) => comparar(lugarDoProcesso(p), cursor) > 0);
  return depois < 0 ? linhas.length : depois;
};

/** @param {LinhaDeProcesso[]} linhas @param {"modelo_processo"|"setor"} campo */
const opcoes = (linhas, campo) => {
  /** @type {Map<string, string>} */
  const vistos = new Map();
  for (const p of linhas) {
    const id = texto(p[/** @type {"setor_id"} */ (`${campo}_id`)]);
    if (id && !vistos.has(id)) vistos.set(id, texto(p[/** @type {"setor_nome"} */ (`${campo}_nome`)]) || id);
  }
  return [...vistos.entries()].map(([id, nome]) => ({ id, nome }));
};

/**
 * O que a tela precisa saber da fazenda inteira, sem receber todos os planejamentos: as opções dos filtros de Modelo e
 * Setor (o nome do planejamento mais novo, como a lista inteira dava) e as áreas que já têm um planejamento aberto.
 * @param {LinhaDeProcesso[]} linhas todos os da fazenda, na ordem da lista
 */
export const resumoDosProcessos = (linhas) => ({
  modelos: opcoes(linhas, "modelo_processo"),
  setores: opcoes(linhas, "setor"),
  areas_com_aberto: [...new Set(linhas.filter((p) => p.situacao === "ABERTO").map((p) => texto(p.area_id)))],
});

/** @param {LinhaDeProcesso[]} linhas quantos dias de início diferentes há nelas: a tela só oferece a pílula "Início" com poucos */
export const diasDeInicio = (linhas) => new Set(linhas.map((p) => texto(p.data_inicio))).size;
