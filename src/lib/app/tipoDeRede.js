/**
 * D-PROD-812 — em que internet o aparelho está. Quem diz é o navegador: o Android diz; o iPhone e quase todo computador, não.
 * @returns {'wifi'|'movel'|'desconhecida'}
 */
export const tipoDeRede = () => {
  const tipo = typeof navigator === 'undefined' ? undefined : /** @type {any} */ (navigator).connection?.type;
  return tipo === 'wifi' || tipo === 'ethernet' ? 'wifi' : tipo === 'cellular' || tipo === 'wimax' ? 'movel' : 'desconhecida';
};
