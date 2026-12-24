/**
 * MAK IA — como a IA escreve um relatório ou uma automação (D-PROD-780 e D-PROD-832): o que se acerta sem adivinhar. O
 * que não se acerta fica como veio, e volta para ela com o motivo (`oQueCadaUmaLeva.js`).
 */
import { ehObjeto, novoIdDe, semAcento } from '../../../../../compartilhado/makStudio/index.js';
import { metaEscrita } from '../../../../../compartilhado/plataforma/relatorios/index.js';
import { acertarCondicao, numerosComoTexto, peloMapa } from './escritaDoStudio.js';
import { numeroDito } from './valorDito.js';

/** A caixa que cada alteração leva; a IA às vezes escreve o conteúdo solto ao lado do `op`. @param {any} a @param {Readonly<Record<string, string>>} caixas @param {readonly string[]} fora */
const naCaixa = (a, caixas, fora = []) => {
  const caixa = Object.hasOwn(caixas, String(a.op)) ? caixas[a.op] : null;
  if (!caixa || a[caixa] !== undefined) return a;
  const dentro = Object.entries(a).filter(([k]) => k !== 'op' && !fora.includes(k));
  return dentro.length ? { op: a.op, ...Object.fromEntries(Object.entries(a).filter(([k]) => fora.includes(k))), [caixa]: Object.fromEntries(dentro) } : a;
};
const comNome = (/** @type {any} */ a) => (a.op === 'definir_nome' ? { op: 'definir_dados', dados: { nome: a.nome } } : a);
const emLista = (/** @type {any} */ v) => (v === undefined || v === null || Array.isArray(v) ? v : [v]);

// ─── o filtro, igual nos dois ────────────────────────────────────────────────

/** A condição pode vir solta (com `operador`, porque `op` já é o da alteração) ou como lista, que é "todas". @param {any} a */
const comCondicao = (a) => {
  if (a.op !== 'definir_condicao') return a;
  const { op, condicao, campo, operador, valor, e, ou, ...resto } = a;
  const solta = condicao !== undefined ? condicao : e !== undefined ? { e } : ou !== undefined ? { ou } : campo !== undefined && operador !== undefined ? { campo, operador, ...(valor === undefined ? {} : { valor }) } : undefined;
  // Escrita de um jeito que não se entende: fica como veio, e quem confere as chaves devolve.
  if (solta === undefined) return a;
  return { op, condicao: acertarCondicao(Array.isArray(solta) && !solta.length ? null : solta), ...resto, ...(condicao === undefined ? {} : Object.fromEntries(Object.entries({ campo, operador, valor, e, ou }).filter(([, v]) => v !== undefined))) };
};
const PERIODO = Object.freeze({ mes_passado: 'mes_anterior', este_mes: 'mes_atual', mes: 'mes_atual', ano_passado: 'ano_anterior', este_ano: 'ano_atual', ano: 'ano_atual' });
/** "mês passado" e "últimos 7 dias", como se fala. @param {any} p */
export const comoPeriodo = (p) => {
  const o = typeof p === 'string' ? { tipo: p } : p;
  if (!ehObjeto(o) || typeof o.tipo !== 'string') return o;
  const tipo = semAcento(o.tipo).replace(/\s+/g, '_');
  const dias = /^(ultimos|proximos)_(\d{1,4})_dias$/.exec(tipo);
  return dias ? { ...o, tipo: `${dias[1]}_dias`, dias: Number(dias[2]) } : { ...o, tipo: peloMapa(PERIODO, tipo) };
};
const acertarPeriodo = (/** @type {any} */ a) => (a.periodo === undefined ? a : { ...a, periodo: comoPeriodo(a.periodo) });

// ─── o relatório ─────────────────────────────────────────────────────────────

const SENTIDO = Object.freeze({ asc: 'cresce', crescente: 'cresce', desc: 'decresce', decrescente: 'decresce' });
const DESENHO = Object.freeze({ coluna: 'colunas', barra: 'barras', linhas: 'linha', pizzas: 'pizza' });
/** Coluna escrita só com o campo, ou sem id. @param {any} c @param {string[]} usados */
const acertarColuna = (c, usados) => {
  const o = typeof c === 'string' ? { campo: c } : c;
  if (!ehObjeto(o)) return o;
  const id = o.id ?? novoIdDe(String(o.nome ?? o.campo ?? o.conta ?? 'coluna'), usados, 'c');
  usados.push(id);
  return { ...o, id, ...(o.formula === undefined ? {} : { formula: numerosComoTexto(o.formula) }) };
};
const META = Object.freeze({
  'no maximo': 'ate', maximo: 'ate', maxima: 'ate', limite: 'ate', teto: 'ate', menor: 'ate', menor_igual: 'ate', '<=': 'ate', '<': 'ate', 'nao passar': 'ate', 'nao passar de': 'ate',
  'a partir': 'a_partir', 'a partir de': 'a_partir', 'no minimo': 'a_partir', minimo: 'a_partir', minima: 'a_partir', 'pelo menos': 'a_partir', maior: 'a_partir', maior_igual: 'a_partir', '>=': 'a_partir', '>': 'a_partir', chegar: 'a_partir', 'chegar em': 'a_partir',
});
/** O indicador dito só pela coluna, e a meta como se fala: "R$ 5.000,00", "no máximo". Sem dizer se é teto ou alvo, volta. @param {any} v */
const acertarIndicador = (v) => {
  const o = typeof v === 'string' ? { coluna: v } : v;
  if (!ehObjeto(o)) return o;
  const dita = /** @type {any} */ (metaEscrita(o));
  const resto = Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'meta'));
  if (dita === null) return resto;
  const m = ehObjeto(dita) ? dita : { valor: dita };
  return { ...resto, meta: { ...m, ...(m.valor === undefined ? {} : { valor: numeroDito(m.valor) }), ...(typeof m.quando === 'string' ? { quando: peloMapa(META, semAcento(m.quando)) } : {}) } };
};
/** @param {any[]} alteracoes */
export const normalizarRelatorio = (alteracoes) => {
  /** @type {any[]} */ const colunas = [];
  /** A coluna dita pelo campo ou pelo nome dela, quando só uma serve. @param {any} v */
  const daColuna = (v) => {
    if (typeof v !== 'string' || colunas.some((c) => c?.id === v)) return v;
    const servem = colunas.filter((c) => c?.campo === v || (typeof c?.nome === 'string' && semAcento(c.nome) === semAcento(v)));
    return servem.length === 1 ? servem[0].id : v;
  };
  return alteracoes.map((bruta) => {
    if (!ehObjeto(bruta)) return bruta;
    let a = comCondicao(naCaixa(comNome({ ...bruta }), { definir_dados: 'dados', coluna: 'coluna', definir_periodo: 'periodo', definir_grafico: 'grafico', definir_indicador: 'indicador' }, ['antes_de', 'comparar']));
    if (a.op === 'definir_periodo') a = acertarPeriodo(a);
    if (a.op === 'agrupar' && a.grupos !== undefined) a.grupos = emLista(a.grupos)?.map((/** @type {any} */ g) => (typeof g === 'string' ? { campo: g } : ehObjeto(g) && typeof g.por === 'string' ? { ...g, por: semAcento(g.por) } : g));
    if (a.op === 'definir_colunas' && Array.isArray(a.colunas)) {
      const usados = a.colunas.map((/** @type {any} */ c) => c?.id).filter(Boolean);
      a.colunas = a.colunas.map((/** @type {any} */ c) => acertarColuna(c, usados));
      colunas.splice(0, colunas.length, ...a.colunas);
    }
    if (a.op === 'coluna') { a.coluna = acertarColuna(a.coluna, []); colunas.push(a.coluna); }
    if (a.op === 'ordenar') {
      const { por, coluna, sentido, ...resto } = a;
      a = { ...resto, por: emLista(por === undefined && coluna !== undefined ? { coluna, sentido } : por)?.map((/** @type {any} */ x) => { const o = typeof x === 'string' ? { coluna: x } : x; return ehObjeto(o) ? { ...o, coluna: daColuna(o.coluna), sentido: peloMapa(SENTIDO, o.sentido) ?? 'cresce' } : o; }) };
      if (a.por === undefined) delete a.por;
    }
    if (a.op === 'definir_indicador' && a.indicador !== undefined) a.indicador = acertarIndicador(a.indicador);
    if (a.op === 'definir_grafico' && ehObjeto(a.grafico)) a.grafico = { ...a.grafico, tipo: peloMapa(DESENHO, a.grafico.tipo), ...(a.grafico.colunas === undefined ? {} : { colunas: emLista(a.grafico.colunas)?.map(daColuna) }) };
    return a;
  });
};

// ─── a automação ─────────────────────────────────────────────────────────────

const DIAS = Object.freeze({ segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6, domingo: 7 });
/** "07:00", "7h" e "7" são 7; hora quebrada fica como veio, e volta com o motivo. @param {any} v */
const horaCheia = (v) => { const m = typeof v === 'string' ? /^\s*(\d{1,2})\s*(?:h(?:oras?)?|:00|h00)?\s*$/i.exec(v) : null; return m ? Number(m[1]) : v; };
const diaDaSemana = (/** @type {any} */ v) => (typeof v === 'string' ? peloMapa(DIAS, v.replace(/-feira$/i, '')) : v);
/** @param {any[]} alteracoes */
export const normalizarAutomacao = (alteracoes) => alteracoes.map((bruta) => {
  if (!ehObjeto(bruta)) return bruta;
  let a = acertarPeriodo(comCondicao(naCaixa(comNome({ ...bruta }), { definir_dados: 'dados', avisar: 'aviso', propor: 'proposta' })));
  if (a.op === 'quando_acontecer') { const { fato, ...resto } = a; a = { ...resto, ...((a.fatos ?? fato) === undefined ? {} : { fatos: emLista(a.fatos ?? fato) }) }; }
  // A conta do grupo sem id: ele nasce do nome, ou do que ela soma.
  if (a.op === 'agrupar') {
    if (a.campos !== undefined) a.campos = emLista(a.campos);
    if (a.contas !== undefined) { const usados = [a.contas].flat().map((/** @type {any} */ c) => c?.id).filter(Boolean); a.contas = emLista(a.contas)?.map((/** @type {any} */ c) => (ehObjeto(c) ? { nome: String(c.nome ?? c.campo ?? 'Quantos'), ...acertarColuna(c, usados) } : c)); }
  }
  if (a.op === 'no_horario') {
    a.hora = horaCheia(a.hora);
    if (a.mais_horas !== undefined) a.mais_horas = emLista(a.mais_horas)?.map(horaCheia);
    if (a.dias !== undefined) a.dias = emLista(a.dias)?.map(diaDaSemana);
    if (a.dias_do_mes !== undefined) a.dias_do_mes = emLista(a.dias_do_mes);
  }
  if (a.op === 'avisar' && typeof a.aviso?.para === 'string') a.aviso = { ...a.aviso, para: { quem: a.aviso.para } };
  // Título que cita um campo é de um registro só: um aviso para cada, a não ser que a IA diga o contrário.
  if (a.op === 'avisar' && ehObjeto(a.aviso) && a.aviso.juntar === undefined && /\{[^{}]+\}/.test(String(a.aviso.titulo ?? ''))) a.aviso = { ...a.aviso, juntar: false };
  return a;
});
