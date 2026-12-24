/**
 * O número de um relatório que vira indicador (D-PROD-840). Não há conta nova: é o total de uma coluna, com o filtro, o
 * recorte e o período do próprio relatório. Chave opcional do documento:
 *
 *   indicador?: { coluna, meta?: { valor: '5000', quando: 'ate' | 'a_partir' } }
 *
 * `ate`: bom é não passar da meta (gasto); `a_partir`: bom é chegar nela (venda). Publicado, vale para quem pode abrir o
 * relatório; guardado só para a pessoa, só para ela.
 */
import { ehNumerico, validarFormula } from '../index.js';
import { grandezaDoCampo } from '../campos.js';
import { camposDoMotor, doMapa } from '../leitura.js';
import { agrupado, colunasDoRelatorio, contaDasLinhas, especieDa, formulaDaColuna } from './colunas.js';

export const METAS = Object.freeze(['ate', 'a_partir']);
/** A meta escrita num documento ou num resultado. No servidor, `.meta` direto só se lê no erro do banco (D-PROD-253). @param {any} x @returns {{ valor: string, quando: 'ate'|'a_partir' }|null} */
export const metaEscrita = (x) => x?.meta ?? null;
const NUMERO = /^-?\d{1,12}(\.\d{1,6})?$/;
const ehObjeto = (/** @type {any} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Troca cada coluna citada pela conta dela. Dentro de "se", uma coluna não pode virar conta: `null`. @param {any} no @param {Map<string, any>} contas @returns {any} */
const comAsContas = (no, contas) => {
  if (Array.isArray(no)) { const partes = no.map((x) => comAsContas(x, contas)); return partes.includes(null) ? null : partes; }
  if (!ehObjeto(no)) return no;
  if (no.condicao !== undefined) return null;
  if (typeof no.campo === 'string') return contas.get(no.campo) ?? null;
  const partes = Object.entries(no).map(([k, v]) => [k, comAsContas(v, contas)]);
  return partes.some(([, v]) => v === null) ? null : Object.fromEntries(partes);
};

/** A conta do total de cada coluna, sobre a lista `linhas`. Quem não tem total próprio (parte do total, acumulado, variação) fica de fora. @param {any} doc @returns {Map<string, any>} */
const contasDoTotal = (doc) => {
  const contas = new Map();
  for (const c of doc.colunas) {
    const especie = ehObjeto(c) ? especieDa(c) : null;
    if (!especie) continue;
    if (especie === 'conta') contas.set(c.id, formulaDaColuna(c));
    else if (especie === 'formula' && agrupado(doc)) { const f = comAsContas(c.formula, contas); if (f) contas.set(c.id, f); }
    else if (c.total === 'contagem' && especie === 'campo') contas.set(c.id, { agregar: 'contagem', tabela: 'linhas', onde: { campo: c.campo, op: 'nao_vazio' } });
    else if (c.total && c.total !== 'contagem') contas.set(c.id, contaDasLinhas(c.total, c.formula ?? { campo: c.campo }));
  }
  return contas;
};

/**
 * Os campos somados que têm a unidade noutra coluna (quilo, litro), para mostrar o número com ela. Contagem não tem
 * unidade, e a do dinheiro é a moeda, que vem do motor. @param {any} no @param {readonly any[]} campos @returns {Array<{ campo: string, unidade_de: string }>}
 */
const comUnidade = (no, campos) => {
  if (!no || typeof no !== 'object') return [];
  if (String(no.agregar ?? '').startsWith('contagem')) return [];
  if (typeof no.campo === 'string') { const c = campos.find((x) => x.id === no.campo); return c?.unidade_de && !grandezaDoCampo(c).dinheiro ? [{ campo: c.id, unidade_de: c.unidade_de }] : []; }
  return Object.entries(no).flatMap(([k, v]) => (k === 'onde' || k === 'condicao' ? [] : comUnidade(v, campos)));
};

/**
 * As colunas cujo total é um número só, com a conta de cada uma.
 * @param {any} doc com a forma certa @param {import('../automacoes/definicao.js').OQueExiste} existe
 * @returns {Array<{ id: string, nome: string, formula: any, tipo: string, casas: number, grandeza: any, unidade: string|null, unidade_de: string|null, somados: Array<{ campo: string, unidade_de: string }> }>}
 */
export const colunasDoIndicador = (doc, existe) => {
  const fonte = doMapa(existe.fontes, doc?.fonte);
  if (!fonte) return [];
  const campos = { linhas: { tipo: 'tabela', campos: camposDoMotor(fonte.campos) } };
  const contas = contasDoTotal(doc);
  return colunasDoRelatorio(doc, existe).flatMap((c) => {
    const formula = c.grupo ? null : contas.get(c.id);
    const r = formula ? validarFormula(formula, /** @type {any} */ ({ campos })) : null;
    if (!r?.ok || !ehNumerico(/** @type {string} */ (r.tipo))) return [];
    return [{ id: c.id, nome: c.nome, formula, tipo: /** @type {string} */ (r.tipo), casas: r.tipo === 'inteiro' ? 0 : c.casas ?? 2, grandeza: r.grandeza ?? {}, unidade: c.unidade ?? null, unidade_de: c.unidade_de ?? null, somados: comUnidade(formula, fonte.campos) }];
  });
};

/** @param {any} meta @param {string} caminho @param {(codigo: string, caminho: string, mensagem: string) => void} barra @param {boolean} daTela */
const conferirMeta = (meta, caminho, barra, daTela) => {
  if (!ehObjeto(meta) || !METAS.includes(meta.quando) || typeof meta.valor !== 'string' || !NUMERO.test(meta.valor) || (!daTela && Object.keys(meta).length !== 2)) barra('formato', caminho, `a meta é { valor, quando: ${METAS.join(' ou ')} }, com o valor em texto`);
};
/**
 * As metas dos indicadores do alto (D-PROD-854): `metas?: { [indicador]: { valor, quando } }`, só de quem está em `indicadores`.
 * Valem no período e no recorte do relatório; quem os troca ao ver fica sem a meta, que era de outra conta.
 * @param {any} doc @param {{ barra: (codigo: string, caminho: string, mensagem: string) => void, daTela?: boolean }} anotar
 */
export const conferirMetas = (doc, { barra, daTela = false }) => {
  if (!ehObjeto(doc.metas)) { barra('formato', 'metas', 'as metas são { indicador: { valor, quando } }'); return; }
  for (const [id, meta] of Object.entries(doc.metas)) {
    if (doc.indicadores.includes(id)) conferirMeta(meta, `metas.${id}`, barra, daTela);
    else barra('formato', `metas.${id}`, `a meta é de um indicador que não está no alto: ${id}`);
  }
};
/** Só as metas de quem ficou no alto; sem nenhuma, a chave sai. @param {any} metas @param {readonly any[]} ids @returns {{ metas?: any }} */
export const metasDe = (metas, ids) => {
  const ficam = Object.entries(ehObjeto(metas) ? metas : {}).filter(([id]) => ids.includes(id));
  return ficam.length ? { metas: Object.fromEntries(ficam) } : {};
};

/** @param {any} doc @param {any} existe @param {{ barra: (codigo: string, caminho: string, mensagem: string) => void, falta: (codigo: string, caminho: string, mensagem: string) => void, daTela?: boolean }} anotar */
export const conferirIndicador = (doc, existe, { barra, falta, daTela = false }) => {
  const { indicador } = doc;
  if (!ehObjeto(indicador) || typeof indicador.coluna !== 'string' || (!daTela && Object.keys(indicador).some((k) => !['coluna', 'meta'].includes(k)))) { barra('formato', 'indicador', 'o indicador é { coluna, meta? }'); return; }
  const { meta } = indicador;
  if (meta !== undefined) conferirMeta(meta, 'indicador.meta', barra, daTela);
  if (doMapa(existe.fontes, doc.fonte) && !colunasDoIndicador(doc, existe).some((c) => c.id === indicador.coluna)) {
    falta('indicador', 'indicador.coluna', doc.colunas.some((/** @type {any} */ c) => c?.id === indicador.coluna) ? 'esta coluna não tem um total que sirva de indicador: escolha outra, ou ponha um total nela' : 'escolha a coluna que vira indicador');
  }
};
