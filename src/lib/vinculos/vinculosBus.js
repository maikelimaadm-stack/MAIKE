/**
 * D-PROD-771 — a ação Vínculos, de qualquer tela.
 *
 * `abrirVinculos` pede a janela, que mora uma vez só no aplicativo (`JanelaVinculosHost`). `pedirRegistro` guarda o
 * registro que a pessoa tocou na janela até a tela dele abrir: a tela Base1 daquele tipo o pega e o abre
 * (`useRegistroPedido`). O pedido vale pouco tempo: se a tela não abrir, ele não aparece depois, fora de hora.
 */

/** @typedef {{ entidade: string, id: string, nome?: string|null }} AlvoDosVinculos */
/** @typedef {{ tipo: string, id: string, busca?: string|null, numero?: string|null, em: number }} RegistroPedido */

const VALIDADE_MS = 20_000;

/** @type {Set<(alvo: AlvoDosVinculos) => void>} */
const janelas = new Set();
/** @type {Set<() => void>} */
const telas = new Set();
/** @type {RegistroPedido | null} */
let pedido = null;

/** @param {(alvo: AlvoDosVinculos) => void} fn @returns {() => void} */
export const ouvirVinculos = (fn) => {
  janelas.add(fn);
  return () => void janelas.delete(fn);
};

/** Abre a janela Vínculos do registro. @param {AlvoDosVinculos} alvo */
export const abrirVinculos = (alvo) => {
  if (!alvo?.entidade || !alvo?.id) return;
  for (const fn of janelas) fn({ entidade: alvo.entidade, id: String(alvo.id), nome: alvo.nome ?? null });
};

/** @param {() => void} fn @returns {() => void} */
export const ouvirRegistroPedido = (fn) => {
  telas.add(fn);
  return () => void telas.delete(fn);
};

/** @param {Omit<RegistroPedido, 'em'>} novo */
export const pedirRegistro = (novo) => {
  pedido = { ...novo, em: Date.now() };
  for (const fn of telas) fn();
};

/** O pedido desta tela, se ainda vale. @param {readonly string[]} tipos @returns {RegistroPedido | null} */
export const registroPedido = (tipos) => (pedido && tipos.includes(pedido.tipo) && Date.now() - pedido.em < VALIDADE_MS ? pedido : null);

/** @param {RegistroPedido} atendido */
export const registroAtendido = (atendido) => {
  if (pedido === atendido) pedido = null;
  for (const fn of telas) fn();
};
