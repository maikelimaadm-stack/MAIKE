/**
 * Abre um banco do IndexedDB na versão em que ele ESTIVER (nunca abaixo de uma mínima), com as lojas que o app usa.
 *
 * Por quê (etapa 1c do SQLite): no TESTE 43 a cerca contra pacote antigo subiu os bancos do IndexedDB para a versão
 * 1000. As cópias do servidor voltaram para o IndexedDB, e o código que pedia a versão fixa (6, 1) receberia erro de
 * versão nesses celulares. Aqui:
 *  1. abre sem pedir versão (fica a que estiver; banco que não existia nasce na 1, já com as lojas);
 *  2. se a versão estiver abaixo da mínima, ou faltar alguma loja (a cerca criava banco vazio na 1000), abre de novo
 *     numa versão acima, e `criarLojas` cria só o que falta (nunca apaga nada);
 *  3. outra aba ou a própria cerca mudou a versão no meio: tenta de novo (poucas vezes).
 * A conexão fecha sozinha quando outra pede troca de versão (ninguém fica preso esperando).
 */

/**
 * @param {IDBFactory} fabrica @param {string} nome @param {number} [versao] sem versão: a que estiver
 * @param {(db: IDBDatabase) => void} [criarLojas] roda só quando a versão sobe (ou o banco nasce)
 * @returns {Promise<IDBDatabase>}
 */
const abrirUmaVez = (fabrica, nome, versao, criarLojas) =>
  new Promise((resolve, reject) => {
    const pedido = versao === undefined ? fabrica.open(nome) : fabrica.open(nome, versao);
    pedido.onupgradeneeded = () => {
      if (criarLojas) criarLojas(pedido.result);
    };
    pedido.onsuccess = () => {
      const db = pedido.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    pedido.onerror = (evento) => {
      evento?.preventDefault?.();
      reject(pedido.error ?? new Error(`não abriu o banco ${nome}`));
    };
    pedido.onblocked = () => reject(new Error(`banco ${nome} bloqueado por outra conexão`));
  });

/**
 * @param {{
 *   fabrica: IDBFactory,
 *   nome: string,
 *   versaoMinima: number,
 *   lojas: string[],
 *   criarLojas: (db: IDBDatabase) => void,
 * }} opcoes `lojas`: as que precisam existir; `criarLojas`: cria as que faltam (idempotente)
 * @returns {Promise<IDBDatabase>}
 */
export const abrirNaVersaoQueEstiver = async ({ fabrica, nome, versaoMinima, lojas, criarLojas }) => {
  let ultimoErro;
  for (let tentativa = 0; tentativa < 3; tentativa += 1) {
    try {
      const db = await abrirUmaVez(fabrica, nome, undefined, criarLojas);
      const faltaLoja = lojas.some((l) => !db.objectStoreNames.contains(l));
      if (db.version >= versaoMinima && !faltaLoja) return db;
      const alvo = db.version < versaoMinima ? versaoMinima : db.version + 1;
      db.close();
      return await abrirUmaVez(fabrica, nome, alvo, criarLojas);
    } catch (erro) {
      ultimoErro = erro;
      // Erro de versão: alguém subiu a versão entre as duas aberturas. Tenta de novo com a que estiver agora.
      if (/** @type {any} */ (erro)?.name !== 'VersionError') throw erro;
    }
  }
  throw ultimoErro;
};
