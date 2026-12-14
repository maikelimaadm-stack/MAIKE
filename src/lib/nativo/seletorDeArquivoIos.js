/**
 * D-PROD-567: o filtro `accept` do `<input type="file">`. No iPhone/iPad ele vira tipos de arquivo do sistema, e
 * extensões sem tipo conhecido (.geojson, às vezes .kml/.kmz) ficam cinza no seletor, sem dar para escolher. Lá o
 * seletor vai sem filtro e a tela confere a extensão depois; no site e no Android o filtro segue igual.
 */
import { ehIos } from "./escolhaNativaIos";

/**
 * @param {string} accept
 * @returns {string | undefined}
 */
export function filtroDoSeletorDeArquivo(accept) {
  return ehIos() ? undefined : accept;
}
