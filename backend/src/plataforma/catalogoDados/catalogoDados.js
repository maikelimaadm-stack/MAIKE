/**
 * Catálogo de dados — junta as fontes, confere todas na subida e mostra a cada pessoa só o que ela pode ver.
 *
 * Quem pode o quê vem de fora (`permite`): aqui não há regra de permissão própria. Basta UMA das alternativas de `exige`;
 * campo com `exige` próprio some para quem não tem (e uma conta que o usa some junto).
 */
import { agregacoesDoTipo, lerGrandeza, operadoresDoTipo, unidadeCanonica } from '../../../../compartilhado/plataforma/index.js';
import { problemasDaFonte } from './contratoFonte.js';

/** @typedef {import('./contratoFonte.js').Fonte} Fonte @typedef {import('./contratoFonte.js').CampoDaFonte} CampoDaFonte @typedef {import('./contratoFonte.js').Exigencia} Exigencia */
/** @typedef {(exigencia: Exigencia) => boolean} Permite */

/**
 * @param {ReadonlyArray<any>} fontes @param {import('./contratoFonte.js').Referencias} referencias
 * @returns {ReadonlyMap<string, Fonte>}
 */
export const montarCatalogoDeDados = (fontes, referencias) => {
  const problemas = fontes.flatMap((f) => problemasDaFonte(f, referencias));
  const mapa = new Map();
  for (const f of fontes) {
    if (mapa.has(f?.id)) problemas.push(`fonte repetida: ${f.id}`);
    mapa.set(f?.id, f);
  }
  if (problemas.length) throw new Error(`Catálogo de dados inválido:\n - ${problemas.join('\n - ')}`);
  return mapa;
};

/** @param {Exigencia[]|undefined} exige @param {Permite} permite */
const alguma = (exige, permite) => !exige || exige.some(permite);

/** As datas por onde se escolhe o período: qualquer coluna de data, ou só a da fonte quando ela mesma monta as linhas. @param {Fonte} f @returns {string[]} */
export const datasDaFonte = (f) => f.campos.filter((c) => c.tipo === 'data' && !c.ler && !c.liga && (c.caminho || c.id === f.data || f.periodo_livre)).map((c) => c.id);

/** Ids citados por uma conta. @param {any} no @returns {string[]} */
export const citadosPor = (no) => {
  if (!no || typeof no !== 'object') return [];
  return [...(typeof no.campo === 'string' ? [no.campo] : []), ...Object.values(no).flatMap((x) => citadosPor(x))];
};

/** Os campos de uma fonte que a pessoa pode ver; `null` se nem a fonte ela vê. @param {Fonte} fonte @param {Permite} permite @returns {CampoDaFonte[]|null} */
export const camposPermitidos = (fonte, permite) => {
  if (!alguma(fonte.exige, permite)) return null;
  const daOutra = new Map();
  const veNaOutra = (/** @type {CampoDaFonte} */ { liga }) => {
    if (!liga) return true;
    if (!daOutra.has(liga.fonte)) daOutra.set(liga.fonte, new Set((camposPermitidos(liga.fonte, permite) ?? []).map((c) => c.id)));
    return daOutra.get(liga.fonte).has(liga.campo);
  };
  const vistos = new Set(fonte.campos.filter((c) => !c.conta && alguma(c.exige, permite) && veNaOutra(c)).map((c) => c.id));
  return fonte.campos.filter((c) => vistos.has(c.id) || (c.conta && alguma(c.exige, permite) && citadosPor(c.conta).every((x) => vistos.has(x))));
};

/**
 * Tirar do sistema pede mais que ver: a ação "exportar" na mesma tela de onde o dado vem (a da fonte e a de cada campo).
 * @param {Fonte} fonte @param {Iterable<string>} campos @param {Permite} permite
 */
export const podeExportar = (fonte, campos, permite) => {
  const dessas = (/** @type {Exigencia[]|undefined} */ exige) => alguma(exige, ([tela, acao]) => permite([tela, acao]) && permite([tela, 'exportar']));
  const campo = (/** @type {string} */ id) => fonte.campos.find((c) => c.id === id);
  // Campo calculado leva junto a exigência do que ele usa.
  const sai = (/** @type {string} */ id) => {
    const { exige, conta, liga } = campo(id) ?? {};
    return dessas(exige) && citadosPor(conta).every(sai) && (!liga || podeExportar(liga.fonte, [liga.campo], permite));
  };
  return fonte.exportavel !== false && dessas(fonte.exige) && [...campos].every(sai);
};

/** O campo como o motor o conhece. @param {CampoDaFonte} c */
export const campoDoMotor = (c) => ({
  tipo: c.tipo, ...(c.casas === undefined ? {} : { casas: c.casas }), ...(c.grandeza === undefined ? {} : { grandeza: c.grandeza }), ...(c.unidade ? { unidade: c.unidade } : {}),
  ...(c.opcoes ? { opcoes: c.opcoes } : {}), ...(c.unidade_de ? { unidade_de: c.unidade_de } : {}),
});
/** @param {ReadonlyArray<CampoDaFonte>} campos @returns {import('../../../../compartilhado/plataforma/campos.js').Campos} */
export const camposDoMotor = (campos) => Object.fromEntries(campos.map((c) => [c.id, campoDoMotor(c)]));

/** O catálogo visto por uma pessoa, pronto para uma tela ou para a IA (sem caminho do banco). @param {ReadonlyMap<string, Fonte>} catalogo @param {Permite} permite */
export const catalogoVisivel = (catalogo, permite) => [...catalogo.values()].flatMap((f) => {
  const campos = camposPermitidos(f, permite);
  if (!campos?.length) return [];
  return [{
    id: f.id, modulo: f.modulo, nome: f.nome, descricao: f.descricao, versao: f.versao, natureza: f.natureza, campo_do_periodo: f.data ?? null,
    campos: campos.map((c) => ({
      id: c.id, nome: c.nome, tipo: c.tipo, casas: c.casas ?? null, unidade: unidadeCanonica(lerGrandeza(c.grandeza, c.unidade)) || null,
      unidade_de: c.unidade_de ?? null, opcoes: c.opcoes ?? null, cadastro: c.cadastro ?? null, calculado: Boolean(c.conta),
      operadores: operadoresDoTipo(c.tipo), agregacoes: agregacoesDoTipo(c.tipo),
    })),
  }];
});
