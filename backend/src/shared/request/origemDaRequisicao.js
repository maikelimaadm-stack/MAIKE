/**
 * D-PROD-703 — de onde veio a ação: a tela do app, o MAK IA, uma automação, a administração do produto ou o próprio
 * sistema.
 *
 * Só o servidor marca. A origem NUNCA é lida da requisição (corpo, consulta, cabeçalho): a chamada interna do assistente
 * roda dentro de `comOrigem`, que vale só para a cadeia assíncrona dela. Quem está fora não tem como se passar por outra
 * origem: o que chega pela rede é sempre `app`.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

export const ORIGENS = Object.freeze({
  APP: 'app',
  IA: 'ia',
  /** D-PROD-756: pelo MAK IA, numa conversa do WhatsApp. */
  WHATSAPP: 'whatsapp',
  AUTOMACAO: 'automacao',
  ADMINISTRACAO: 'administracao',
  SISTEMA: 'sistema',
});

/** @type {AsyncLocalStorage<string>} */
const cadeia = new AsyncLocalStorage();

/**
 * Roda `fn` com as requisições internas dela marcadas com esta origem.
 * O `await` fica aqui dentro de propósito: a requisição interna (`inject`) só dispara quando alguém a espera, e esperada
 * do lado de fora ela sairia sem a marca.
 * @template T
 * @param {string} origem uma das `ORIGENS`
 * @param {() => PromiseLike<T>} fn
 * @returns {Promise<T>}
 */
export const comOrigem = (origem, fn) => cadeia.run(origem, async () => await fn());

/** A origem da requisição que está começando: a da cadeia interna ou, vinda da rede, o app. */
export const origemDaRequisicao = () => cadeia.getStore() ?? ORIGENS.APP;
