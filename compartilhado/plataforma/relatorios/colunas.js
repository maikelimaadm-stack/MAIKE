/**
 * Relatório — o que é uma coluna, e as colunas prontas para calcular e mostrar. Sem conferência: é a parte de baixo, que a
 * definição, o gráfico, o indicador e a conta usam sem se importarem em roda.
 */
import { ehNumerico, validarFormula } from '../index.js';
import { camposDoMotor, doMapa } from '../leitura.js';
import { grandezaDoCampo } from '../campos.js';

/** O relatório cruzado: quantos números por coluna, e quantas colunas ao todo (três anos de meses). */
export const LIMITES_DO_CRUZAMENTO = Object.freeze({ medidas: 3, colunas: 60 });
/** Totais que uma coluna da lista aceita. */
export const TOTAIS_DA_LISTA = Object.freeze(['soma', 'media', 'minimo', 'maximo', 'contagem']);
/** Colunas que nascem de outra coluna. */
export const DERIVADAS = Object.freeze(['percentual', 'acumulado', 'anterior', 'variacao']);
/** Casas da média de um campo que não tem casas (cabeças, dias). */
export const CASAS_DA_MEDIA = 2;
const ESPECIES = Object.freeze(['campo', 'conta', 'formula', ...DERIVADAS]);
const MOEDA = '__moeda';

const ID = /^[a-z][a-z0-9_]{0,39}$/;

/**
 * @typedef {import('../automacoes/definicao.js').OQueExiste} OQueExiste @typedef {import('../automacoes/definicao.js').CampoVisto} CampoVisto @typedef {import('../automacoes/definicao.js').Problema} Problema
 * @typedef {{ id: string, nome: string, tipo: string, casas?: number, grandeza?: any, unidade?: string, unidade_de?: string, por?: string, grupo?: boolean, campo?: string, total?: string, composta?: boolean, porcento?: 'parte'|'variacao', cruza?: { coluna: string, de: any, valor?: any, total?: boolean, so: boolean } }} ColunaPronta  `cruza`: a coluna de um relatório cruzado, com a medida e o valor do grupo que a fez; `porcento`: o número é uma porcentagem, e de quê
 */
const ehObjeto = (/** @type {any} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const lista = (/** @type {any} */ v) => (Array.isArray(v) ? v : []);

/** O que uma coluna é: `campo`, `conta`, `formula`, `percentual`… @param {any} c */
export const especieDa = (c) => {
  const achadas = ESPECIES.filter((k) => c?.[k] !== undefined && !(k === 'campo' && c.conta !== undefined));
  return achadas.length === 1 ? achadas[0] : null;
};
const TEXTOS = Object.freeze(['nome', 'campo', 'peso', 'conta', 'total', ...DERIVADAS]);
/** Tem a forma de uma coluna: id e uma coisa só, com texto onde é texto. O id não pode ser nome que o JavaScript já usa. @param {any} c */
export const bemFormada = (c) => ehObjeto(c) && especieDa(c) !== null && typeof c.id === 'string' && ID.test(c.id) && !(c.id in Object.prototype) && !c.id.endsWith(MOEDA)
  && TEXTOS.every((k) => c[k] === undefined || typeof c[k] === 'string') && (c.formula === undefined || ehObjeto(c.formula));
/** Os campos que uma fórmula ou condição cita. @param {any} no @param {Set<string>} [achados] @returns {Set<string>} */
export const citados = (no, achados = new Set()) => {
  if (no && typeof no === 'object') { if (typeof no.campo === 'string') achados.add(no.campo); Object.values(no).forEach((x) => citados(x, achados)); }
  return achados;
};
/** As colunas que só se conhecem depois da ordem das linhas: o acumulado e o que sai dele. @param {any[]} colunas @returns {Set<string>} */
export const depoisDaOrdem = (colunas) => {
  /** @type {Set<string>} */
  const r = new Set();
  for (const c of colunas) if (c?.acumulado !== undefined || DERIVADAS.some((k) => r.has(c?.[k])) || (c?.formula !== undefined && [...citados(c.formula)].some((x) => r.has(x)))) r.add(c.id);
  return r;
};
/** Só o que se soma tem parte do total e acumulado: média de médias não é nada. @param {any[]} colunas @param {string} id @returns {boolean} */
export const seSoma = (colunas, id) => {
  const c = colunas.find((x) => x?.id === id);
  if (c?.conta !== undefined) return c.conta === 'soma' || c.conta === 'contagem';
  const de = c?.percentual ?? c?.acumulado ?? c?.anterior;
  return de !== undefined ? seSoma(colunas.slice(0, colunas.indexOf(c)), de) : c?.formula !== undefined;
};
/** Uma conta sobre a lista `linhas`. @param {string} conta @param {any} valor  fórmula da linha @param {any} [peso] */
export const contaDasLinhas = (conta, valor, peso) => (conta === 'contagem' ? { agregar: 'contagem', tabela: 'linhas' } : { agregar: conta, tabela: 'linhas', valor, ...(conta === 'media_ponderada' ? { peso } : {}) });
/** A conta de uma coluna de grupo. @param {any} c */
export const formulaDaColuna = (c) => contaDasLinhas(c.conta, { campo: c.campo }, { campo: c.peso });
/** O campo da linha que leva o grupo: a data por mês é outro valor que a data. @param {{ campo: string, por?: string }} g */
export const idDoGrupo = (g) => (g.por && g.por !== 'dia' ? `${g.campo}_${g.por}` : g.campo);

/** Para uma conta entre colunas: a moeda de cada coluna de dinheiro vai em `<coluna>__moeda`, para real nunca se juntar com dólar. */
export const comMoeda = (/** @type {string} */ id) => `${id}${MOEDA}`;
/** @param {ColunaPronta[]} colunas */
export const camposDasColunas = (colunas) => camposDoMotor(colunas.filter((c) => !c.grupo).map((c) => (grandezaDoCampo(/** @type {any} */ (c)).dinheiro ? { ...c, unidade_de: comMoeda(c.id) } : c)));

const DA_CONTA = Object.freeze(/** @type {Record<string, string>} */ ({ soma: 'soma', media: 'média', media_ponderada: 'média ponderada', minimo: 'menor', maximo: 'maior', contagem_distinta: 'quantos diferentes' }));
/** O título de quem não escreveu um. @param {any} c @param {string|null} especie @param {string|undefined} de  o nome do campo ou da coluna de origem */
const tituloPadrao = (c, especie, de) => {
  if (especie === 'conta') return c.conta === 'contagem' ? 'Quantos' : `${de ?? c.campo} (${DA_CONTA[c.conta] ?? c.conta})`;
  if (especie === 'percentual') return `${de} (% do total)`;
  if (especie === 'variacao') return `${de} (variação %)`;
  return especie === 'acumulado' ? `${de} (acumulado)` : especie === 'anterior' ? `${de} (antes)` : de ?? c.id;
};

const doCampo = (/** @type {CampoVisto} */ c) => Object.fromEntries(['tipo', 'casas', 'grandeza', 'unidade', 'unidade_de', 'opcoes_da_pessoa'].flatMap((k) => (/** @type {any} */ (c)[k] === undefined || /** @type {any} */ (c)[k] === null ? [] : [[k, /** @type {any} */ (c)[k]]])));

/**
 * As colunas prontas para calcular e mostrar, na ordem da tela: primeiro os grupos, depois as colunas. O que não se
 * entende fica de fora (a conferência diz por quê).
 * @param {any} doc @param {OQueExiste} existe @returns {ColunaPronta[]}
 */
export const colunasDoRelatorio = (doc, existe) => {
  const fonte = doMapa(existe.fontes, doc?.fonte);
  if (!fonte) return [];
  const daFonte = camposDoMotor(fonte.campos);
  const achar = (/** @type {any} */ id) => fonte.campos.find((c) => c.id === id);
  /** @type {ColunaPronta[]} */
  const prontas = lista(doc.grupos).flatMap((g) => {
    const c = achar(g?.campo);
    return c ? [{ id: idDoGrupo(g), nome: c.nome, grupo: true, campo: c.id, .../** @type {any} */ (doCampo(c)), ...(g.por ? { por: g.por } : {}) }] : [];
  });
  const emGrupo = lista(doc.grupos).length > 0 || lista(doc.colunas).some((c) => c?.conta !== undefined);
  for (const c of lista(doc.colunas)) {
    if (!bemFormada(c)) continue;
    const especie = /** @type {string} */ (especieDa(c));
    const base = { id: c.id, nome: c.nome || tituloPadrao(c, especie, achar(c.campo)?.nome ?? prontas.find((x) => x.id === c[especie])?.nome) };
    if (especie === 'campo') { const de = achar(c.campo); if (de) prontas.push({ ...base, campo: de.id, .../** @type {any} */ (doCampo(de)), ...(c.total ? { total: c.total } : {}) }); continue; }
    if (especie === 'conta') {
      const de = achar(c.campo);
      const r = validarFormula(formulaDaColuna(c), { campos: { linhas: { tipo: 'tabela', campos: daFonte } } });
      if (!r.ok) continue;
      prontas.push({ ...base, tipo: /** @type {string} */ (r.tipo), grandeza: r.grandeza, ...(r.tipo === 'decimal' ? { casas: de?.casas ?? CASAS_DA_MEDIA } : {}), ...(de?.unidade_de && !c.conta.startsWith('contagem') ? { unidade_de: de.unidade_de } : {}) });
      continue;
    }
    if (especie === 'formula') {
      const r = validarFormula(c.formula, { campos: emGrupo ? camposDasColunas(prontas) : daFonte });
      if (!r.ok) continue;
      // O dobro de um saldo continua em quilo ou litro, o da linha. Litro por hora misturado não tem nome: não se acumula.
      const marcas = Object.entries(r.marcas);
      const daLinha = marcas.length === 1 && marcas[0][1] === 1 && !Object.keys(r.grandeza ?? {}).length ? marcas[0][0] : null;
      const casas = c.casas ?? (r.grandeza?.dinheiro ? 4 : 2);
      prontas.push({ ...base, tipo: /** @type {string} */ (r.tipo), grandeza: r.grandeza, ...(r.tipo === 'decimal' ? { casas } : {}), ...(daLinha ? { unidade_de: daLinha } : {}), ...(marcas.length && !daLinha ? { composta: true } : {}), ...(c.total ? { total: c.total } : {}) });
      continue;
    }
    const de = prontas.find((x) => x.id === c[especie] && !x.grupo);
    if (!de) continue;
    if (especie === 'percentual' || especie === 'variacao') prontas.push({ ...base, tipo: 'decimal', casas: c.casas ?? 1, porcento: especie === 'variacao' ? 'variacao' : 'parte' });
    else prontas.push({ ...de, ...base });
  }
  return prontas;
};

/** Uma linha por grupo (ou uma só, com o total de tudo)? @param {any} doc */
export const agrupado = (doc) => lista(doc?.grupos).length > 0 || lista(doc?.colunas).some((c) => c?.conta !== undefined);
