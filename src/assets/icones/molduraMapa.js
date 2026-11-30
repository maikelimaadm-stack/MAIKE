/** Aparência única das molduras do mapa: fundo branco, cinza claro e ponteira de 90 graus. */
export const COR_MOLDURA_MAPA = '#94a3b8';
export const FRAC_BORDA_MAPA = 0.05;
export const FRAC_PONTEIRA_MAPA = 0.106799813084;

/** Mesma geometria em SVG e na imagem de reserva, sem arredondar as coordenadas do mapa.
 * @param {number} x @param {number} yBase @param {number} altura
 */
export function geometriaPonteira(x, yBase, altura) {
  const s = altura / 106;
  return {
    esquerda: x - 130 * s, direita: x + 130 * s, topo: yBase - 24 * s,
    pontaEsquerda: x - 4 * s, pontaDireita: x + 4 * s,
    pontaY: yBase + 102 * s, controleX: x, controleY: yBase + 110 * s,
  };
}

/** Ponteira curta preenchida, com o mesmo ângulo e suavização mínima nos três grupos.
 * @param {number} x @param {number} yBase @param {number} altura
 * @param {'ponto' | 'lote'} tipo
 */
export function svgPonteiraMapa(x, yBase, altura, tipo) {
  const p = geometriaPonteira(x, yBase, altura);
  return `<path data-ponteira-${tipo}="" d="M${p.esquerda} ${p.topo}L${p.pontaEsquerda} ${p.pontaY}Q${p.controleX} ${p.controleY} ${p.pontaDireita} ${p.pontaY}L${p.direita} ${p.topo}Z" fill="${COR_MOLDURA_MAPA}"/>`;
}
