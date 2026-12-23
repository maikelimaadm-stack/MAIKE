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
    case 'variacao': return variacaoDe(i) === null ? '' : porcento(String(variacaoDe(i)), true);
    default: return '';
  }
}
