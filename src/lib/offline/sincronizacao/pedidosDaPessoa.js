/**
 * D-PROD-812 — o que espera a pessoa mandar (módulo do MAK Studio que sincroniza só com "Enviar agora") ou o Wi-Fi (as fotos
 * dele), e ela já mandou. Vale até o aplicativo fechar: o que não subiu até lá volta a esperar por ela. Sem dependências.
 */
const mandou = new Set();
const mandouFotos = new Set();

/** @param {Iterable<string>} ids códigos na fila @param {{ fotos?: boolean }} [o] `fotos`: também as que esperam o Wi-Fi */
export const pedirEnvio = (ids, { fotos = false } = {}) => { for (const id of ids) { mandou.add(id); if (fotos) mandouFotos.add(id); } };
/** @param {string} id @returns {{ manual: boolean, fotos: boolean }} */
export const pedidoDaPessoa = (id) => ({ manual: mandou.has(id), fotos: mandouFotos.has(id) });
