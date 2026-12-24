/**
 * MAK IA — o que se paga não se soma com o que se recebe, nem o que entra com o que sai (D-PROD-837).
 *
 * A tela já separa os lados sozinha (D-PROD-846). Na conversa, a soma que junta os dois volta à IA com o que fazer, antes de
 * virar cartão ou resposta: o número sairia certo na conta e errado no sentido. Quem cita o campo no filtro já escolheu.
 */

import { ehObjeto } from '../../../../../compartilhado/makStudio/index.js';

/** As listas com linhas de sinais contrários: o campo que diz qual é, e o que a soma juntaria. Os mesmos da tela (`O_QUE_SEPARA`). */
export const LADOS = Object.freeze(/** @type {Record<string, { campo: string, junta: string }>} */ ({
  'financeiro.titulos': { campo: 'direcao', junta: 'o que se paga com o que se recebe' },
  'financeiro.baixas': { campo: 'direcao', junta: 'o que se paga com o que se recebe' },
  'financeiro.itens': { campo: 'direcao', junta: 'o que se compra com o que se vende' },
  'financeiro.por_natureza': { campo: 'direcao', junta: 'o que se paga com o que se recebe' },
  'estoque.movimentos': { campo: 'tipo', junta: 'o que entra com o que sai' },
  'rebanho.movimentos': { campo: 'tipo', junta: 'o que entra com o que sai' },
  'rebanho.acontecimentos': { campo: 'tipo', junta: 'nascimento, morte e os outros acontecimentos' },
}));

/** O rascunho pode vir torto: a conferência diz o resto. @param {any} v @returns {any[]} */
const emLista = (v) => (Array.isArray(v) ? v : []);
/** @param {any} no @param {string} campo @returns {boolean} */
const cita = (no, campo) => (Array.isArray(no) ? no.some((x) => cita(x, campo)) : ehObjeto(no) && (no.campo === campo || Object.values(no).some((x) => cita(x, campo))));

/** O que corrigir para a soma não juntar os dois lados; nulo quando ela não junta. @param {any} d @param {any} existe @returns {{ caminho: string, mensagem: string }|null} */
export const somaDosDoisLados = (d, existe) => {
  const fonte = String(d?.fonte ?? d?.olhar?.fonte);
  const lado = Object.hasOwn(LADOS, fonte) ? LADOS[fonte] : null;
  if (!lado || !existe.fontes?.[fonte]?.campos.some((/** @type {any} */ c) => c.id === lado.campo)) return null;
  const { campo, junta } = lado;
  const umLado = `escolha um lado com definir_condicao, pelo campo ${campo}`;

  if (d.olhar) {
    const [campos, contas] = [emLista(d.olhar.agrupar?.campos), emLista(d.olhar.agrupar?.contas)];
    if (campos.includes(campo) || !contas.some((/** @type {any} */ c) => c?.conta === 'soma')) return null;
    return { caminho: 'olhar.agrupar', mensagem: `a soma juntaria ${junta}: ponha ${campo} também em campos de agrupar e, para olhar um lado só, compare ${campo} na condição` };
  }
  const [grupos, colunas] = [emLista(d.grupos), emLista(d.colunas)];
  const agrupado = grupos.length > 0 || colunas.some((/** @type {any} */ c) => c?.conta);
  const somam = colunas.filter((/** @type {any} */ c) => typeof c?.campo === 'string' && (agrupado ? c.conta : d.totais !== false && c.total) === 'soma');
  if (!somam.length || cita(d.se, campo)) return null;
  if (!agrupado) return { caminho: 'colunas', mensagem: `o total no fim juntaria ${junta}: ${umLado}, ou tire o total da coluna` };
  if (d.indicador) return { caminho: 'indicador', mensagem: `o indicador é um número só, e juntaria ${junta}: ${umLado}` };
  const noGrupo = grupos.findIndex((/** @type {any} */ g) => g?.campo === campo);
  if (noGrupo < 0) return { caminho: 'grupos', mensagem: `a soma juntaria ${junta}: ${umLado}, ou agrupe também por ${campo} e mande mostrar com totais: false` };
  if (d.totais !== false) return { caminho: 'totais', mensagem: `o total no fim juntaria ${junta}: mande mostrar com totais: false` };
  return d.subtotais && noGrupo > 0 ? { caminho: 'subtotais', mensagem: `o subtotal juntaria ${junta}: agrupe primeiro por ${campo}, ou mande mostrar com subtotais: false` } : null;
};
