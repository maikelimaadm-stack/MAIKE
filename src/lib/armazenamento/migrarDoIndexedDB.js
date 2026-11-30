/**
 * SQLite no app — etapa 1: copia o que está no IndexedDB do celular para o SQLite, na primeira
 * abertura do APK novo. NADA pode se perder.
 *
 * - Abre cada um dos três bancos SEM CRIAR (banco que não existe continua não existindo).
 * - Copia TODAS as lojas, com as mesmas chaves (fotos e áudios viram arquivos), uma transação por
 *   loja. A loja do SQLite fica igual à do IndexedDB: rodar de novo não duplica nada, e uma cópia
 *   interrompida (app fechado, erro numa loja) é refeita inteira na próxima tentativa.
 * - A sequência do autoincremento fica no maior id copiado.
 * - Só no FIM grava a marca `migracao_indexeddb` = {feita_em, contagens}. Sem a marca, o app segue
 *   no IndexedDB e tenta de novo na próxima abertura.
 * - NÃO apaga o IndexedDB: fica como cópia de segurança (apagar é outra etapa).
 */
import { BANCOS_DO_INDEXEDDB } from './definicoesDasLojas.js';
import { gravarMarca, lerMarca } from './bancoSQLite.js';
import { espelharLoja } from './lojaGenerica.js';

export const MARCA_DA_MIGRACAO = 'migracao_indexeddb';

/**
 * Abre o banco do IndexedDB só se ele já existir. Banco novo (versão 0) tem a criação desfeita na
 * hora, e o resultado é `null`.
 *
 * @param {IDBFactory} fabrica @param {string} nome @returns {Promise<IDBDatabase|null>}
 */
export const abrirSemCriar = (fabrica, nome) =>
  new Promise((resolve, reject) => {
    let novo = false;
    let decidido = false;
    /** @param {() => void} fn */
    const decidir = (fn) => {
      if (decidido) return;
      decidido = true;
      fn();
    };
    /** @type {IDBOpenDBRequest} */
    let pedido;
    try {
      pedido = fabrica.open(nome);
    } catch (erro) {
      reject(erro);
      return;
    }
    pedido.onupgradeneeded = (evento) => {
      if (evento.oldVersion !== 0) return;
      // Banco que não existia: desfaz a criação e fecha a conexão (senão a próxima abertura trava).
      novo = true;
      try {
        pedido.transaction?.abort();
      } catch {
        // já abortada
      }
      try {
        pedido.result.close();
      } catch {
        // já fechada
      }
    };
    pedido.onsuccess = () => {
      const db = pedido.result;
      if (novo || decidido) {
        // criação desfeita (ou já desistimos): não usa a conexão
        db.close();
        decidir(() => resolve(null));
        return;
      }
      db.onversionchange = () => db.close();
      decidir(() => resolve(db));
    };
    pedido.onerror = (evento) => {
      evento?.preventDefault?.();
      if (novo) decidir(() => resolve(null));
      else decidir(() => reject(pedido.error ?? new Error(`não abriu o banco ${nome}`)));
    };
    pedido.onblocked = () => {
      // Outra conexão segura o banco: não espera para sempre (a migração falha e tenta de novo
      // na próxima abertura; esta segue no IndexedDB).
      decidir(() => reject(new Error(`banco ${nome} bloqueado por outra conexão`)));
    };
  });

/**
 * Lê a loja inteira (chaves e registros, na mesma ordem) numa transação de leitura.
 * @param {IDBDatabase} db @param {string} loja @returns {Promise<{chave: unknown, valor: unknown}[]>}
 */
const lerLojaInteira = (db, loja) =>
  new Promise((resolve, reject) => {
    const tx = db.transaction(loja, 'readonly');
    const store = tx.objectStore(loja);
    const chaves = store.getAllKeys();
    const valores = store.getAll();
    tx.oncomplete = () => {
      const ks = chaves.result ?? [];
      const vs = valores.result ?? [];
      if (ks.length !== vs.length) {
        reject(new Error(`leitura inconsistente da loja ${loja}`));
        return;
      }
      resolve(ks.map((chave, i) => ({ chave, valor: vs[i] })));
    };
    tx.onerror = () => reject(tx.error ?? new Error(`falha ao ler a loja ${loja}`));
    tx.onabort = () => reject(tx.error ?? new Error(`leitura da loja ${loja} abortada`));
  });

/** A migração já terminou neste aparelho? */
export const migracaoFeita = async () => Boolean(await lerMarca(MARCA_DA_MIGRACAO));

/**
 * Copia os três bancos. Lança se algo falhar (e aí NÃO marca como feita).
 *
 * @param {{indexedDB?: IDBFactory|null}} [opcoes] `indexedDB` só para teste
 * @returns {Promise<Record<string, number>>} quantos registros por "banco/loja"
 */
export const migrarDoIndexedDB = async (opcoes = {}) => {
  const fabrica = opcoes.indexedDB !== undefined ? opcoes.indexedDB : typeof indexedDB !== 'undefined' ? indexedDB : null;
  /** @type {Record<string, number>} */
  const contagens = {};
  if (fabrica) {
    for (const banco of BANCOS_DO_INDEXEDDB) {
      const db = await abrirSemCriar(fabrica, banco);
      if (!db) continue;
      try {
        for (const loja of Array.from(db.objectStoreNames)) {
          const pares = await lerLojaInteira(db, loja);
          contagens[`${banco}/${loja}`] = await espelharLoja(banco, loja, pares);
        }
      } finally {
        db.close();
      }
    }
  }
  await gravarMarca(MARCA_DA_MIGRACAO, JSON.stringify({ feita_em: new Date().toISOString(), contagens }));
  return contagens;
};
