/**
 * D-PROD-654 — as faixas de tela do sistema, num lugar só (Sistema, etapa 7).
 *
 * A casca (cabeçalho, menu lateral, barra de baixo) já decide em 768 px (`md`). Daqui em diante, toda regra NOVA de
 * "é celular / é tablet / é computador" usa estas faixas, e não uma largura escrita à mão:
 *
 *   celular     até 767 px
 *   tablet      768 a 1023 px
 *   computador  1024 px ou mais
 *
 * As peças do Base1 (linhas, folhas e cartões do celular, `useCelular`) decidem no mesmo corte da casca desde a
 * D-PROD-727, e o CSS delas também: entre 640 e 767 px não há mais casca de celular com peça de computador.
 *
 * D-PROD-693: nenhum outro arquivo de `src` escreve largura de tela à mão numa consulta (`larguraUnicaD693.test.js`).
 * O toque é outra pergunta (`pointer: coarse`): um tablet pode ter mouse e um computador pode ter tela de toque.
 */

export const LARGURA_MAXIMA_DO_CELULAR = 767;
/** Até onde as peças do Base1 usam o desenho de celular (`src/lib/base1/modeloMobile.js`). */
export const LARGURA_MAXIMA_DAS_PECAS_DE_CELULAR = LARGURA_MAXIMA_DO_CELULAR;
export const LARGURA_MAXIMA_DO_TABLET = 1023;

export const CONSULTAS_DE_TELA = Object.freeze({
  pecasDeCelular: `(max-width: ${LARGURA_MAXIMA_DAS_PECAS_DE_CELULAR}px)`,
  celular: `(max-width: ${LARGURA_MAXIMA_DO_CELULAR}px)`,
  tablet: `(min-width: ${LARGURA_MAXIMA_DO_CELULAR + 1}px) and (max-width: ${LARGURA_MAXIMA_DO_TABLET}px)`,
  ateOTablet: `(max-width: ${LARGURA_MAXIMA_DO_TABLET}px)`,
  computador: `(min-width: ${LARGURA_MAXIMA_DO_TABLET + 1}px)`,
  daCascaDeComputador: `(min-width: ${LARGURA_MAXIMA_DO_CELULAR + 1}px)`,
  toque: "(pointer: coarse)",
});

/**
 * @param {number} largura
 * @returns {"celular"|"tablet"|"computador"}
 */
export function faixaDaLargura(largura) {
  if (!Number.isFinite(largura) || largura <= LARGURA_MAXIMA_DO_CELULAR) return "celular";
  if (largura <= LARGURA_MAXIMA_DO_TABLET) return "tablet";
  return "computador";
}
