/**
 * MAK Studio — modelos prontos: definições que já vêm escritas, para a pessoa usar como estão ou mudar.
 *
 * Um modelo é só dado: uma ou mais PEÇAS (módulos e o aplicativo que os junta). Usar um modelo cria os rascunhos pelo mesmo
 * serviço de sempre, sem publicar nada: dali em diante são definições da pessoa, sem ligação com o modelo, e uma mudança no
 * modelo não alcança quem já o usou. O aplicativo cita o módulo do mesmo modelo por `modelo:<chave>`, trocado pelo id de
 * verdade na hora de criar. Quem hospeda entrega a lista; duplicar o que a pessoa já tem usa o mesmo caminho.
 */

import { CATALOGO_VAZIO, doCatalogo } from './catalogo.js';
import { ehObjeto } from './constantes.js';
import { camposVivos } from './definicao.js';
import { CICLO_DO_STUDIO } from './definicoes.js';

/**
 * @typedef {{ chave: string, documento: Record<string, any>, id?: string, versao?: number, alteracoes?: any[], passos?: any[] }} Peca
 *   sem `id`: nasce; com `id` e `versao`: já existe, e só as `alteracoes` são gravadas
 * @typedef {{ id: string, nome: string, descricao: string, categoria: string, palavras: readonly string[], pecas: readonly Peca[] }} Modelo
 */

export const REFERENCIA = 'modelo:';
const copia = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v));
/**
 * O vínculo de um módulo com ele mesmo só tem destino depois de ele nascer. @param {any} documento @param {string} chave a da peça @param {string} id @returns {any[]} as alterações
 */
const apontarParaSi = (documento, chave, id) => {
  const muda = (/** @type {any} */ c, /** @type {any} */ alteracao) => (c.alvo === `modulo:${REFERENCIA}${chave}` ? [{ ...alteracao, campo: c.id, dados: { alvo: `modulo:${id}` } }] : []);
  return (documento.campos ?? []).flatMap((/** @type {any} */ c) => [...muda(c, { op: 'alterar_campo' }), ...(c.campos ?? []).flatMap((/** @type {any} */ f) => muda(f, { op: 'alterar_campo_do_item', lista: c.id }))]);
};

/** Os módulos do conjunto, como a conferência do aplicativo os espera. @param {readonly Peca[]} pecas @param {boolean} [publicado] */
export const modulosDasPecas = (pecas, publicado = false) => new Map(pecas.filter((p) => p.documento.tipo === 'modulo').map((p) => [p.id ?? `${REFERENCIA}${p.chave}`, { nome: String(p.documento.nome ?? ''), publicado }]));

/**
 * O que impede usar um modelo neste sistema (o catálogo pode não ter um cadastro ou uma tela que ele cita).
 * @param {Pick<Modelo, 'pecas'>} modelo @param {{ catalogo?: import('./catalogo.js').CatalogoDoHospedeiro, ciclo?: typeof CICLO_DO_STUDIO }} [o]
 */
export const problemasDoModelo = (modelo, { catalogo = CATALOGO_VAZIO, ciclo = CICLO_DO_STUDIO } = {}) => {
  const modulos = modulosDasPecas(modelo.pecas, true);
  return modelo.pecas.flatMap((p) => ciclo.conferir(copia(p.documento), { catalogo, modulos }).problemas.map((x) => ({ ...x, chave: p.chave })));
};

/** Os que funcionam inteiros aqui, prontos para mostrar. @param {readonly Modelo[]} modelos @param {{ catalogo?: import('./catalogo.js').CatalogoDoHospedeiro }} [o] */
export const modelosQueServem = (modelos, o = {}) => modelos.filter((m) => !problemasDoModelo(m, o).length)
  .map(({ id, nome, descricao, categoria, pecas }) => ({ id, nome, descricao, categoria, tem: pecas.map((p) => ({ tipo: String(p.documento.tipo), nome: String(p.documento.nome) })) }));

/** As peças de um modelo, soltas dele, com o nome que a pessoa escolheu. @param {Pick<Modelo, 'pecas'>} modelo @param {{ nome?: string }} [o] @returns {Peca[]} */
export const pecasDoModelo = (modelo, { nome } = {}) => copia(modelo.pecas).map((/** @type {Peca} */ p) => {
  if (nome) { p.documento.nome = nome; delete p.documento.nome_plural; }
  return p;
});

/**
 * Guarda as peças como rascunho: primeiro os módulos, depois quem os cita. Não publica. O código da operação vale para o
 * conjunto: se a internet cair no meio, repetir com o mesmo código continua de onde parou, sem criar duas vezes.
 * @param {{ criar: (p: any) => Promise<{ definicao: any, problemas: any[] }>, alterar: (p: any) => Promise<{ definicao: any, problemas: any[] }> }} onde o serviço (ou a porta HTTP dele), já com a pessoa
 * @param {{ operation_id: string, empresa_id?: string, pecas: readonly Peca[] }} p
 * @returns {Promise<Array<{ chave: string, definicao: any, problemas: any[] }>>}
 */
export const guardarPecas = async (onde, { operation_id, empresa_id, pecas }) => {
  /** @type {Map<string, string>} */ const ids = new Map();
  /** @type {Array<{ chave: string, definicao: any, problemas: any[] }>} */ const feitas = [];
  const daEmpresa = empresa_id === undefined ? {} : { empresa_id };
  /** Troca `modelo:<chave>` pelo id criado, nos itens do aplicativo e nos vínculos entre módulos. @param {any} v @returns {any} */
  const comIds = (v) => {
    if (Array.isArray(v)) return v.map(comIds);
    if (ehObjeto(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, comIds(x)]));
    if (typeof v !== 'string') return v;
    const m = /^(modulo:)?modelo:([a-z0-9_]+)$/.exec(v);
    return m && ids.has(m[2]) ? `${m[1] ?? ''}${ids.get(m[2])}` : v;
  };
  const ordem = [...pecas].sort((a, b) => Number(a.documento.tipo === 'aplicativo') - Number(b.documento.tipo === 'aplicativo'));
  for (const p of ordem) {
    const base = { operation_id: `${operation_id}.${p.chave}`, ...daEmpresa };
    if (p.id !== undefined && !p.alteracoes?.length) { ids.set(p.chave, p.id); continue; }
    let r = p.id === undefined ? await onde.criar({ ...base, documento: comIds(copia(p.documento)) }) : await onde.alterar({ ...base, id: p.id, versao: p.versao, alteracoes: comIds(copia(p.alteracoes)) });
    // Repetido depois de uma queda, o que já foi apontado não volta a ser.
    const paraSi = p.id === undefined ? apontarParaSi(r.definicao.rascunho, p.chave, r.definicao.id) : [];
    if (paraSi.length) r = await onde.alterar({ ...base, operation_id: `${base.operation_id}.si`, id: r.definicao.id, versao: r.definicao.versao, alteracoes: paraSi });
    ids.set(p.chave, r.definicao.id);
    feitas.push({ chave: p.chave, definicao: r.definicao, problemas: r.problemas });
  }
  return feitas;
};

/**
 * O que a definição pede de quem vai usar: as telas do sistema de onde vêm os cadastros. Sem elas a lista vem vazia.
 * @param {Record<string, any>} def @param {import('./catalogo.js').CatalogoDoHospedeiro} [catalogo] @returns {Array<{ tela: string|null, nome: string }>}
 */
export const permissoesQuePede = (def, catalogo = CATALOGO_VAZIO) => {
  const alvos = camposVivos(def).flatMap((c) => [c, ...(c.campos ?? [])]).filter((c) => c.tipo === 'vinculo' && c.so_nome !== true && c.aposentado !== true).map((c) => doCatalogo(catalogo.alvos, c.alvo));
  const telas = (def.itens ?? []).map((/** @type {any} */ i) => doCatalogo(catalogo.telas, i.tela));
  const todas = /** @type {Array<{ tela: string|null, nome: string }>} */ ([...alvos, ...telas].filter(Boolean).map((x) => ({ tela: x.tela, nome: x.nome })));
  return [...new Map(todas.map((x) => [x.nome, x])).values()];
};
