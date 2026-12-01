/**
 * MOLDURA DOS PONTOS — arquivo REDONDO ORIGINAL.svg enviado pelo proprietário.
 * O SVG abaixo é guardado como veio, incluindo a ponteira e a sombra.
 * Troque só esta constante para substituir a moldura. Se a geometria mudar,
 * confira também ENCAIXE_FIGURA: o retângulo do cocho/depósito dentro do círculo.
 * Os desenhos do cocho e do depósito continuam em seus próprios arquivos.
 */
export const REDONDO_ORIGINAL_SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"145.57914202365706 -108.00162320146532 116.5598968897234 124.12796131751702\" width=\"116.5598968897234\" height=\"124.12796131751702\"><defs><filter id=\"editor-shadow-1w6pxkj1h\" filterUnits=\"userSpaceOnUse\" x=\"-50\" y=\"-42\" width=\"1100\" height=\"1067.4220581054688\" color-interpolation-filters=\"sRGB\"><feDropShadow dx=\"3\" dy=\"4\" stdDeviation=\"25\" flood-color=\"#263442\" flood-opacity=\"0.25\"/></filter><filter id=\"editor-shadow-ptzhwlufs\" filterUnits=\"userSpaceOnUse\" x=\"-1.2211761474609375\" y=\"-42\" width=\"1002.4424438476562\" height=\"1067.4220581054688\" color-interpolation-filters=\"sRGB\"><feDropShadow dx=\"3\" dy=\"4\" stdDeviation=\"25\" flood-color=\"#263442\" flood-opacity=\"0.25\"/></filter></defs><g><defs/><g fill=\"none\">\n  \n</g></g><g><defs/><g fill=\"none\">\n  \n</g></g><g><defs/><g fill=\"none\">\n  \n<path transform=\"matrix(0.11646828800439835 0 0 0.11646828800439835 145.62493133544922 -103.2063856124878)\" fill=\"#ffffff\" stroke=\"#ffffff\" stroke-width=\"52\" stroke-linecap=\"round\" stroke-linejoin=\"round\" opacity=\"1\" width=\"1000\" height=\"1000\" d=\"M500 80 A365 365 0 1 1 499.9 80 Z\" style=\"fill: rgb(255, 255, 255); stroke: rgb(255, 255, 255); stroke-width: 52; filter: url(&quot;#editor-shadow-ptzhwlufs&quot;);\" filter=\"url(#editor-shadow-ptzhwlufs)\"/><path transform=\"matrix(0.11646828800439835 0 0 0.11646828800439835 145.62493133544922 -103.2063856124878)\" fill=\"#d8dee6\" stroke=\"none\" d=\"M360 782 Q500 825 640 782 L500 960 Z\" filter=\"url(#editor-shadow-ptzhwlufs)\"/></g></g></svg>";

// Personalização da borda: cinza claro com ponteira sólida mais larga.
export const COR_BORDA_REDONDO = "#d8dee6";

// Retângulo interno na coordenada do SVG original (não são pixels do mapa).
// x/y = canto superior esquerdo; width/height = tamanho máximo do desenho.
export const ENCAIXE_FIGURA = {
  x: 171.859075,
  y: -73.130875,
  width: 64,
  height: 47,
};

/** Monta a moldura original e uma figura independente, sem mudar suas proporções. */
export function montarPontoRedondo(desenho, viewBox, encaixe = ENCAIXE_FIGURA, corBorda = COR_BORDA_REDONDO) {
  const figura = `<svg data-figura-ponto="" x="${encaixe.x}" y="${encaixe.y}" width="${encaixe.width}" height="${encaixe.height}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet">${desenho}</svg>`;
  const moldura = REDONDO_ORIGINAL_SVG
    .replace(/stroke="#ffffff"/g, `stroke="${corBorda}"`)
    .replace(/stroke:\s*rgb\(255,\s*255,\s*255\)/g, `stroke: ${corBorda}`)
    .replace(/fill="#d8dee6"/g, `fill="${corBorda}"`);
  return moldura.replace(/(<svg[^>]*>)([\s\S]*)(<\/svg>)/, (_, inicio, fundo, fim) => `${inicio}<g data-fundo-ponto="">${fundo}</g>${figura}${fim}`);
}

/**
 * PONTA DA PONTEIRA (D-PROD-402). O ícone com esta moldura é preso ao mapa pela PONTA, não pelo centro: no zoom o
 * ícone tem tamanho fixo na tela, e só a ponta presa ao lugar fica parada sobre o mapa.
 *
 * As contas saem do próprio SVG acima (nada de número solto): o caminho da ponteira termina em `L500 960`, no espaço
 * do caminho; a matriz dele leva esse ponto para o viewBox. Trocou a moldura, a conta acompanha.
 * A sombra não entra: ela fica dentro do viewBox (é o viewBox que dá o tamanho da imagem) e não muda a ponta.
 */
function geometriaDaPonteira(svg) {
  const vb = /viewBox="([^"]+)"/.exec(svg)?.[1].trim().split(/\s+/).map(Number);
  // o caminho da ponteira é o único que termina num "L x y Z"
  const ponteira = /<path transform="matrix\(([^)]+)\)"[^>]*\sd="[^"]*L\s*([-\d.]+)\s+([-\d.]+)\s*Z"/.exec(svg);
  if (!vb || vb.length !== 4 || !ponteira) throw new Error("moldura redonda sem viewBox ou sem ponteira");
  const [, , , d, , f] = ponteira[1].trim().split(/\s+/).map(Number);
  const [, vbY, vbW, vbH] = vb;
  const yPonta = d * Number(ponteira[3]) + f;
  return { largura: vbW, altura: vbH, fracaoAbaixoDoCentro: (yPonta - (vbY + vbH / 2)) / vbH };
}

/**
 * Tamanho da moldura (largura/altura do viewBox, que é o tamanho natural da imagem) e a ponta: quanto, em fração da
 * altura do desenho, ela fica ABAIXO do centro da imagem (≈ 0,44).
 */
export const PONTEIRA_REDONDO = Object.freeze(geometriaDaPonteira(REDONDO_ORIGINAL_SVG));

/**
 * A URL é um ícone montado com esta moldura (cocho, depósito, tarefa do sistema)? Só as figuras do sistema (data URL
 * do SVG montado aqui) têm a marca `data-fundo-ponto`; figura enviada pela empresa não tem como ser conferida e fica
 * presa pelo centro, como sempre.
 * @param {string | null | undefined} url
 */
export function temPonteira(url) {
  const u = String(url || "");
  return u.startsWith("data:image/svg+xml") && u.includes("data-fundo-ponto");
}
