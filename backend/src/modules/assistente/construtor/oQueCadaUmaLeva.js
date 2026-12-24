/**
 * MAK IA — o que cada alteração leva, e a recusa do que ela não leva (D-PROD-832).
 *
 * A regra é uma: nada do que a IA mandou some calado. Um filtro escrito fora do lugar dava um relatório sem filtro, com um
 * cartão que parecia certo; um "obrigatório" ao lado do campo dava um campo que não era. Agora ou entra, ou o pedido volta
 * com o que aquela alteração leva.
 */
import { ehObjeto } from '../../../../../compartilhado/makStudio/index.js';

/** Operação → o que não pode faltar e o que pode vir. @typedef {Readonly<Record<string, readonly [readonly string[], readonly string[]]>>} Leva */

/** @type {Leva} */
export const LEVA_NO_RELATORIO = Object.freeze({
  definir_dados: [['dados'], []], escolher_dados: [['fonte'], []], definir_periodo: [['periodo'], ['comparar']], recortar: [['recorte'], []], definir_condicao: [['condicao'], []],
  agrupar: [['grupos'], []], cruzar: [['grupo'], []], definir_colunas: [['colunas'], []], coluna: [['coluna'], ['antes_de']], remover_coluna: [['id'], []], ordenar: [['por'], []],
  mostrar: [[], ['totais', 'subtotais', 'limite', 'painel']], definir_grafico: [['grafico'], []], escolher_indicadores: [['ids'], ['metas']], definir_indicador: [['indicador'], []], destacar: [['destaques'], []],
});
/** @type {Leva} */
export const LEVA_NA_AUTOMACAO = Object.freeze({
  definir_dados: [['dados'], []], quando_acontecer: [['fatos'], []], no_horario: [['hora'], ['mais_horas', 'dias', 'dias_do_mes']], olhar_dados: [['fonte'], ['periodo', 'recorte', 'so_do_fato']],
  olhar_indicador: [['indicador'], ['periodo', 'recorte']], olhar_so_o_fato: [[], []], agrupar: [['campos'], ['contas']], definir_condicao: [['condicao'], []],
  avisar: [['aviso'], []], propor: [['proposta'], []], remover_acao: [['id'], []], repetir: [['como'], []],
});
/** @type {Leva} */
export const LEVA_NO_PAINEL = Object.freeze({
  definir_dados: [['dados'], []], definir_periodo: [['periodo'], []], incluir_parte: [['parte'], []], mudar_parte: [['id', 'parte'], []], mover_parte: [['id', 'para'], []], tirar_parte: [['id'], []],
});
/** @type {Leva} */
const NOS_CAMPOS = Object.freeze({
  adicionar_campo: [['campo'], ['antes_de', 'secao']], alterar_campo: [['campo', 'dados'], []], mover_campo: [['campo'], ['antes_de', 'secao']], remover_campo: [['campo'], []], reativar_campo: [['campo'], []],
  adicionar_opcao: [['campo', 'opcao'], []], alterar_opcao: [['campo', 'opcao', 'dados'], []], ordenar_opcoes: [['campo', 'ordem'], []],
});
/** Módulo, aplicativo e campos novos de um cadastro. @type {Leva} */
export const LEVA_NO_STUDIO = Object.freeze({
  ...NOS_CAMPOS, ...Object.fromEntries(Object.entries(NOS_CAMPOS).map(([op, [precisa, pode]]) => [`${op}_do_item`, /** @type {const} */ ([['lista', ...precisa], pode])])),
  substituir_campo: [['campo', 'por'], []], definir_cadastro: [['cadastro'], []], definir_dados: [['dados'], []], definir_offline: [['offline'], []],
  definir_titulo: [['campos'], []], definir_telas: [['telas'], []], definir_fluxo: [['fluxo'], []], definir_etapas: [['etapas'], []],
  definir_regra: [['item'], []], remover_regra: [['id'], []], definir_integracao: [['item'], []], remover_integracao: [['id'], []], definir_grupo: [['item'], []], remover_grupo: [['id'], []],
  definir_item: [['item'], []], remover_item: [['id'], []], ordenar_itens: [['ordem'], []], definir_acao_rapida: [['item'], []], remover_acao_rapida: [['id'], []],
});

const entreAspas = (/** @type {readonly string[]} */ l) => l.map((k) => `"${k}"`).join(', ');
/** @param {any} a @param {Leva} leva @returns {string|null} */
const oQueNaoServe = (a, leva) => {
  const op = ehObjeto(a) && Object.hasOwn(leva, String(a.op)) ? String(a.op) : null;
  // Operação que não existe já é dita por quem aplica.
  if (!op) return null;
  const [precisa, pode] = leva[op];
  const sobra = Object.keys(a).filter((k) => k !== 'op' && ![...precisa, ...pode].includes(k));
  const falta = precisa.filter((k) => a[k] === undefined);
  return sobra.length || falta.length ? `${op}: ${[sobra.length ? `não leva ${entreAspas(sobra)}` : '', falta.length ? `falta ${entreAspas(falta)}` : ''].filter(Boolean).join('; ')}. Escreva como no exemplo dela em alteracoes` : null;
};
/** A peça que recusa a alteração com algo que ela não leva. @template {{ aplicar: (d: any, alteracoes: any[], o?: any) => any }} P @param {P} peca @param {Leva} leva @returns {P} */
export const semSumirNada = (peca, leva) => Object.freeze({
  ...peca,
  aplicar: (/** @type {any} */ d, /** @type {any[]} */ alteracoes, /** @type {any} */ o) => {
    const problemas = alteracoes.flatMap((a, indice) => { const mensagem = oQueNaoServe(a, leva); return mensagem ? [{ indice, codigo: 'alteracao_invalida', caminho: `alteracoes[${indice}]`, mensagem }] : []; });
    return problemas.length ? { ok: /** @type {const} */ (false), problemas } : peca.aplicar(d, alteracoes, o);
  },
});
