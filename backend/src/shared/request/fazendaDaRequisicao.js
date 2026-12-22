/**
 * D-PROD-703 — a fazenda em que a requisição está trabalhando, para a trilha de auditoria.
 *
 * Não é lida da requisição: quem anota são as conferências no banco (`exigirEmpresaDoTenant`, `hojeDaEmpresa` e
 * `exigirEmpresaNoLedger`), depois de achar a fazenda DENTRO do cliente da sessão. Vale só na cadeia daquela requisição.
 * Se ela conferir mais de uma fazenda, não dá para saber qual é a do evento, e fica nula.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/** @type {AsyncLocalStorage<{ fazendas: Set<string> }>} */
const requisicao = new AsyncLocalStorage();

/** Abre a anotação de uma requisição e segue. @param {() => void} seguir */
export const comFazendaDaRequisicao = (seguir) => requisicao.run({ fazendas: new Set() }, seguir);

/** @param {string} empresaId fazenda já conferida no cliente da sessão */
export const anotarFazendaConferida = (empresaId) => {
  requisicao.getStore()?.fazendas.add(empresaId);
};

/** @returns {string|null} */
export const fazendaDaRequisicao = () => {
  const fazendas = requisicao.getStore()?.fazendas;
  return fazendas?.size === 1 ? [...fazendas][0] : null;
};
