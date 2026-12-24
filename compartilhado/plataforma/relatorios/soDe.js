/** Por que cadastros dá para ver só um, contando os indicadores do alto, e o que ele já separa: o painel soma um ao outro. @param {any} doc @param {any} existe */
export const soDeUm = (doc, existe) => {
  const recorte = doc.recorte && typeof doc.recorte === 'object' ? doc.recorte : {};
  const aceita = (existe.fontes[doc.fonte]?.campos ?? []).filter((/** @type {any} */ c) => c.cadastro && !Object.hasOwn(recorte, c.id)).map((/** @type {any} */ c) => c.id);
  return { recorte, aceita: aceita.filter((/** @type {string} */ c) => (Array.isArray(doc.indicadores) ? doc.indicadores : []).every((/** @type {string} */ i) => existe.indicadores[i]?.recortes.includes(c) ?? true)) };
};
