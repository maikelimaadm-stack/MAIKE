/**
 * MOLDURA DOS PONTOS — círculo branco com contorno cinza e ponteira alongada.
 * Mantém o enquadramento anterior; a ponteira cresce dentro do mesmo viewBox.
 * Troque a constante abaixo para substituir a moldura. Se a geometria mudar,
 * confira também ENCAIXE_FIGURA: o retângulo do cocho/depósito dentro do círculo.
 * Os desenhos do cocho e do depósito continuam em seus próprios arquivos.
 */
// Preserva o viewBox e o encaixe existentes: apenas a moldura foi redesenhada.
export const COR_BORDA_REDONDO = "#94a3b8";
export const REDONDO_ORIGINAL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="145.57914202365706 -108.00162320146532 116.5598968897234 124.12796131751702" width="116.5598968897234" height="124.12796131751702"><path data-ponteira-ponto="" d="M181.859075 -18L203.859075 12L225.859075 -18Z" fill="${COR_BORDA_REDONDO}"/><circle data-contorno-ponto="" cx="203.859075" cy="-49.630875" r="43.5" fill="#ffffff" stroke="${COR_BORDA_REDONDO}" stroke-width="6"/></svg>`;

// Retângulo interno na coordenada do SVG original (não são pixels do mapa).
// x/y = canto superior esquerdo; width/height = tamanho máximo do desenho.
export const ENCAIXE_FIGURA = {
  x: 171.859075,
  y: -73.130875,
  width: 64,
  height: 47,
};

/** Monta a moldura e uma figura independente, sem mudar suas proporções.
 * @param {string} desenho @param {string} viewBox
 * @param {{ x: number, y: number, width: number, height: number }} [encaixe]
 * @param {{ corBorda?: string, espessuraBorda?: number }} [aparencia]
 */
export function montarPontoRedondo(desenho, viewBox, encaixe = ENCAIXE_FIGURA, aparencia = {}) {
  const figura = `<svg data-figura-ponto="" x="${encaixe.x}" y="${encaixe.y}" width="${encaixe.width}" height="${encaixe.height}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet">${desenho}</svg>`;
  const moldura = REDONDO_ORIGINAL_SVG
    .replaceAll(COR_BORDA_REDONDO, aparencia.corBorda || COR_BORDA_REDONDO)
    .replace('stroke-width="6"', `stroke-width="${aparencia.espessuraBorda ?? 6}"`);
  return moldura.replace(/(<svg[^>]*>)([\s\S]*)(<\/svg>)/, (_, inicio, fundo, fim) => `${inicio}<g data-fundo-ponto="">${fundo}</g>${figura}${fim}`);
}
