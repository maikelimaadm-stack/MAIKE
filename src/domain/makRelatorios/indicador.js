/** Um indicador na tela (D-PROD-738 e 807): o valor de cada coluna, em texto. */
import { nomeDaArea, periodoNaTela } from '@/domain/makRelatorios/palavras';
import { indicadorNaTela, porcento } from '@/domain/makRelatorios/valores';
import { t } from '@/lib/i18n';

export const variacaoDe = (/** @type {any} */ i) => i.comparacao?.variacao_percentual ?? null;

/** De quando ele é: o que não acumula é de agora; sem período escolhido, vale o dele. @param {any} i */
export const periodoDoIndicador = (i) => (!i.periodo ? t('reports.situacaoDeAgora', 'Situação de agora') : periodoNaTela(i.escolhido ?? i.periodo_padrao));
/** @param {any} i @param {string} coluna */
export function valorDoIndicador(i, coluna) {
  switch (coluna) {
    case 'nome': return i.nome;
    case 'area': return nomeDaArea(i.modulo);
    case 'valor': return indicadorNaTela(i);
    case 'periodo': return periodoDoIndicador(i);
    case 'antes': return i.comparacao ? indicadorNaTela(i, i.comparacao.valor) : '';
    case 'meta': return [metaNaTela(i), parteDaMeta(i)].filter(Boolean).join(' · ');
    case 'variacao': return variacaoDe(i) === null ? '' : porcento(String(variacaoDe(i)), true);
    default: return '';
  }
}

// ── O que a pessoa cria, a partir de um relatório (D-PROD-840) ──
/** A meta em palavras: "até R$ 5.000,00". @param {any} i @returns {string} */
export const metaNaTela = (i) => {
  if (!i.meta) return '';
  const valor = indicadorNaTela(i, i.meta.valor) || i.meta.valor;
  return i.meta.quando === 'ate' ? t('reports.metaAte', 'Até {{valor}}', { valor }) : t('reports.metaAPartir', 'A partir de {{valor}}', { valor });
};
/** Quanto da meta já foi: "82%". @param {any} i */
export const parteDaMeta = (i) => ((i.meta?.percentual ?? null) === null ? '' : porcento(String(i.meta.percentual), false));
/** Passou do limite é ruim; chegou lá é bom. Ainda não chegar não é ruim: o período pode estar correndo. @param {any} i @returns {'bom'|'ruim'|null} */
export const sentidoDaMeta = (i) => ((i.meta?.bateu ?? null) === null ? null : i.meta.bateu ? 'bom' : i.meta.quando === 'ate' ? 'ruim' : null);
/** Onde ele abre. @param {any} i @returns {string|null} */
export const relatorioDoIndicador = (i) => (i.relatorio ? `${i.relatorio.de === 'salvo' ? 'g' : 'd'}:${i.relatorio.id}` : null);
