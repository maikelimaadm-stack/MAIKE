/** MAK Studio (D-PROD-812) — o ponto marcado no mapa: a coordenada digitada e o endereço dela no aplicativo de mapas do aparelho. */

/** "-15.601, -56.097" ou "-15,601; -56,097". O que ainda não é uma coordenada inteira devolve nulo. @param {string} texto @returns {{ lat: number, lng: number }|null} */
export const lerCoordenada = (texto) => {
  const limpo = texto.trim().replace(/[−–]/g, '-');
  const m = /^(-?\d{1,3}(?:[.,]\d+)?)(\s*;\s*|,?\s+|,)(-?\d{1,3}(?:[.,]\d+)?)$/.exec(limpo);
  // "15,60" é uma medida ainda pela metade, e não 15 e 60.
  if (!m || (m[2] === ',' && !limpo.includes('.'))) return null;
  const [lat, lng] = [m[1], m[3]].map((x) => Number(x.replace(',', '.')));
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
};
/** @param {{ lat: number, lng: number }} v */
export const coordenadaEscrita = ({ lat, lng }) => `${lat}, ${lng}`;
/** Abre o aplicativo de mapas do aparelho; no site, a página de mapas. Nada disso é cobrado. @param {{ lat: number, lng: number }} v @param {string} onde */
export const enderecoNoMapa = ({ lat, lng }, onde) => (onde === 'ios' ? `maps://?q=${lat},${lng}` : onde === 'android' ? `geo:${lat},${lng}?q=${lat},${lng}` : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`);
