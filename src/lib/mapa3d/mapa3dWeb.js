/**
 * D-PROD-584 — o modo 3D do Mapa Geral no site: a cena (cenaDo3D.js) desenhada no mapa 3D da Maps JavaScript API
 * (biblioteca `maps3d`), carregado pelo mesmo carregador e a mesma chave do mapa de hoje.
 *
 * Pastos presos ao relevo, com o preenchimento e o contorno da cena; linhas na cor delas; o nome de cada pasto num
 * marcador que some quando encosta em outro (o mais importante fica). O toque no mapa devolve o lugar tocado; quem
 * chamou acha o pasto e abre o detalhe dele, igual ao toque no mapa de cima.
 */

/**
 * "#rrggbb" + opacidade → "rgba(r, g, b, a)".
 * @param {string} hex @param {number} opacidade
 */
export function rgbaDaCor(hex, opacidade) {
  const n = Number.parseInt(String(hex).slice(1), 16);
  const a = Math.max(0, Math.min(1, Number(opacidade) || 0));
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/**
 * O caminho do polígono/linha: o nome atual da propriedade é `path`; versões antigas da biblioteca usavam
 * `outerCoordinates` (polígono) e `coordinates` (linha).
 * @param {any} el @param {Array<{ lat: number, lng: number }>} pontos @param {string} nomeAntigo
 */
function definirCaminho(el, pontos, nomeAntigo) {
  const caminho = pontos.map((p) => ({ lat: p.lat, lng: p.lng }));
  if ("path" in el) el.path = caminho;
  else el[nomeAntigo] = caminho;
}

/**
 * Cria o elemento do mapa 3D com a cena. Quem chama põe o elemento na página e o tira ao fechar.
 * @param {any} biblioteca o retorno de `google.maps.importLibrary("maps3d")`
 * @param {import("./cenaDo3D.js").CenaDo3D} cena
 * @param {(toque: { lat: number, lng: number }) => void} aoTocar
 * @returns {HTMLElement}
 */
export function criarMapa3DWeb(biblioteca, cena, aoTocar) {
  const { Map3DElement, Polygon3DElement, Polyline3DElement, Marker3DElement } = biblioteca;
  const c = cena.camera;
  const mapa = new Map3DElement({
    center: { lat: c.lat, lng: c.lng, altitude: c.altitude },
    range: c.distancia,
    tilt: c.inclinacao,
    heading: c.rumo,
    mode: "SATELLITE",
  });
  mapa.style.display = "block";
  mapa.style.width = "100%";
  mapa.style.height = "100%";
  for (const pasto of cena.pastos) {
    const el = new Polygon3DElement({
      altitudeMode: "CLAMP_TO_GROUND",
      fillColor: rgbaDaCor(pasto.cor, pasto.opacidade),
      strokeColor: pasto.corDoContorno,
      strokeWidth: 2,
      drawsOccludedSegments: true,
    });
    definirCaminho(el, pasto.pontos, "outerCoordinates");
    mapa.append(el);
  }
  for (const linha of cena.linhas) {
    const el = new Polyline3DElement({
      altitudeMode: "CLAMP_TO_GROUND",
      strokeColor: linha.cor,
      strokeWidth: 4,
      drawsOccludedSegments: true,
    });
    definirCaminho(el, linha.pontos, "coordinates");
    mapa.append(el);
  }
  for (const nome of cena.nomes) {
    mapa.append(
      new Marker3DElement({
        position: { lat: nome.lat, lng: nome.lng },
        label: nome.texto,
        altitudeMode: "CLAMP_TO_GROUND",
        collisionBehavior: "OPTIONAL_AND_HIDES_LOWER_PRIORITY",
      }),
    );
  }
  mapa.addEventListener("gmp-click", (/** @type {any} */ evento) => {
    const pos = evento?.position;
    const lat = Number(pos?.lat), lng = Number(pos?.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) aoTocar({ lat, lng });
  });
  return mapa;
}
