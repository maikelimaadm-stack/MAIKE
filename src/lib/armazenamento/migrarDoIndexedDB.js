/**
 * SQLite no app — copia as FILAS do IndexedDB do celular para o SQLite, na primeira abertura do APK novo. NADA pode se
 * perder.
 *
 * - Abre cada banco SEM CRIAR (banco que não existe continua não existindo).
 * - Copia o que só existe no aparelho — a fila do motor, a fila antiga de cadastros, as pendências e as fotos — e as
 *   lojas antigas do banco principal, com as mesmas chaves (fotos e áudios viram arquivos). A loja do SQLite fica igual
 *   à do IndexedDB: rodar de novo não duplica nada, e uma cópia interrompida (app fechado, erro numa loja) é refeita
 *   inteira na próxima tentativa.
 * - NÃO copia as cópias do servidor (respostas guardadas e cópias das listas do mapa): desde a etapa 1c elas ficam no
 *   IndexedDB também no app (ver `eLojaDeCopia`).
 * - A sequência do autoincremento fica no maior id copiado.
 * - Só no FIM grava a marca `migracao_indexeddb` = {feita_em, contagens}. Sem a marca, o app segue no IndexedDB e tenta
 *   de novo na próxima abertura.
 * - Ordem de importância: primeiro a fila do motor, depois as pendências, a fila antiga e as fotos, e por último as
 *   lojas antigas. Cada loja é lida do IndexedDB em páginas e gravada no SQLite em fatias limitadas por bytes (uma
 *   transação por fatia).
 *
 * Contra pacote anterior ao SQLite (instalado por cima depois da cópia), etapa 1c:
 * - a fila do motor tem banco próprio no IndexedDB (`maike_fila_envio`, só fila): ele ganha a CERCA — passa para uma
 *   versão bem acima da que qualquer pacote anterior pede, e o pacote antigo recebe erro ao abri-lo em vez de reenviar o
 *   que já subiu pelo SQLite ou de gravar onde o app novo não lê;
 * - o banco principal (`pesagens_offline_db`) mistura filas e cópias do servidor, e as cópias continuam sendo usadas:
 *   ele NÃO ganha cerca. Em vez disso, depois da cópia, as lojas de FILA dele são esvaziadas (uma vez por aparelho): o
 *   pacote antigo vê as filas vazias e não reenvia nada; as cópias continuam funcionando. Na etapa 1b a cerca subia os
 *   três bancos — os celulares do TESTE 43 já estão com eles na versão 1000, e o código novo abre na versão que estiver.
 */
import {
  BANCOS_COM_FILAS,
  BANCO_FILA,
  BANCO_PRINCIPAL,
  LOJAS_SO_NO_APARELHO,
  eLojaDeCopia,
} from './definicoesDasLojas.js';
import { gravarMarca, lerMarca } from './bancoSQLite.js';
import { acrescentarNaLoja, comecarCopiaDaLoja } from './lojaGenerica.js';
import { acrescentarNaFila, comecarCopiaDaFila } from './filaNoSQLite.js';
import { eBinario } from '../arquivos/conteudoBinario.js';

export const MARCA_DA_MIGRACAO = 'migracao_indexeddb';

/** Versão da cerca: bem acima de qualquer versão que o app já pediu (o maior hoje é 6). */
export const VERSAO_DA_CERCA = 1000;

/** Registros lidos do IndexedDB de cada vez. */
const POR_PAGINA = 25;
/** Uma fatia gravada no SQLite (uma transação) vai até este tamanho aproximado… */
const BYTES_POR_FATIA = 2 * 1024 * 1024;
/** …ou até este número de registros. */
const REGISTROS_POR_FATIA = 100;

/** Ordem da cópia: menor primeiro. @param {string} banco @param {string} loja */
const ordemDaLoja = (banco, loja) => {
  if (banco === BANCO_FILA) return 0;
  if (banco === BANCO_PRINCIPAL && LOJAS_SO_NO_APARELHO.has(loja)) return 1;
  return 2;
};

/**
 * Abre o banco do IndexedDB só se ele já existir, na versão que estiver. Banco novo (versão 0) tem a criação desfeita
 * na hora, e o resultado é `null`.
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
 * Uma página da loja (chaves e registros, na mesma ordem), depois da chave `depoisDe`, numa transação de leitura.
 * @param {IDBDatabase} db @param {string} loja @param {IDBValidKey|undefined} depoisDe
 * @returns {Promise<{chave: IDBValidKey, valor: unknown}[]>}
 */
const lerPagina = (db, loja, depoisDe) =>
  new Promise((resolve, reject) => {
    const tx = db.transaction(loja, 'readonly');
    const store = tx.objectStore(loja);
    const faixa = depoisDe === undefined ? null : IDBKeyRange.lowerBound(depoisDe, true);
    const chaves = store.getAllKeys(faixa, POR_PAGINA);
    const valores = store.getAll(faixa, POR_PAGINA);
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

/** Tamanho aproximado de um registro (textos e bytes), sem montar JSON. @param {unknown} valor */
const tamanhoAproximado = (valor) => {
  let total = 0;
  const vistos = new Set();
  const pilha = [valor];
  while (pilha.length) {
    const v = pilha.pop();
    if (typeof v === 'string') total += v.length;
    else if (v === null || typeof v !== 'object') total += 8;
    else if (vistos.has(v)) continue;
    else if (eBinario(v)) total += Number(/** @type {any} */ (v).size ?? /** @type {any} */ (v).byteLength) || 0;
    else {
      vistos.add(v);
      for (const x of Array.isArray(v) ? v : Object.values(v)) pilha.push(x);
    }
  }
  return total;
};

/**
 * Para onde vai cada loja: a fila do motor para a tabela própria; o resto para `registros`.
 * @param {string} banco @param {string} loja
 * @returns {{comecar: () => Promise<unknown>, acrescentar: (pares: {chave: any, valor: any}[]) => Promise<unknown>}}
 */
const destinoDa = (banco, loja) => {
  if (banco === BANCO_FILA && loja === 'itens') {
    return { comecar: comecarCopiaDaFila, acrescentar: (pares) => acrescentarNaFila(pares.map((p) => ({ ...p.valor, id: p.valor?.id ?? p.chave }))) };
  }
  return { comecar: () => comecarCopiaDaLoja(banco, loja), acrescentar: (pares) => acrescentarNaLoja(banco, loja, pares) };
};

/**
 * Copia uma loja: limpa o destino e grava em fatias. Devolve quantos registros copiou.
 * @param {IDBDatabase} db @param {string} banco @param {string} loja
 */
const copiarLoja = async (db, banco, loja) => {
  const destino = destinoDa(banco, loja);
  await destino.comecar();
  let copiados = 0;
  /** @type {{chave: any, valor: any}[]} */
  let fatia = [];
  let bytes = 0;
  const gravarFatia = async () => {
    if (!fatia.length) return;
    await destino.acrescentar(fatia);
    copiados += fatia.length;
    fatia = [];
    bytes = 0;
  };
  /** @type {IDBValidKey|undefined} */
  let depoisDe;
  for (;;) {
    const pagina = await lerPagina(db, loja, depoisDe);
    if (!pagina.length) break;
    for (const par of pagina) {
      fatia.push(par);
      bytes += tamanhoAproximado(par.valor);
      if (bytes >= BYTES_POR_FATIA || fatia.length >= REGISTROS_POR_FATIA) await gravarFatia();
    }
    depoisDe = pagina[pagina.length - 1].chave;
  }
  await gravarFatia();
  return copiados;
};

/** A migração já terminou neste aparelho? */
export const migracaoFeita = async () => Boolean(await lerMarca(MARCA_DA_MIGRACAO));

/**
 * O banco do aparelho foi recriado depois da migração (o app já tinha passado para o SQLite): grava a marca sem copiar
 * nada do IndexedDB (as filas de lá já subiram), para a migração não rodar de novo.
 */
export const marcarBancoRecriado = () =>
  gravarMarca(MARCA_DA_MIGRACAO, JSON.stringify({ banco_recriado_em: new Date().toISOString(), contagens: {} }));

/** @param {{indexedDB?: IDBFactory|null}} opcoes */
const fabricaDe = (opcoes) => (opcoes.indexedDB !== undefined ? opcoes.indexedDB : typeof indexedDB !== 'undefined' ? indexedDB : null);

/**
 * Copia as filas e as lojas antigas, na ordem de importância. Lança se algo falhar (e aí NÃO marca como feita).
 *
 * @param {{indexedDB?: IDBFactory|null}} [opcoes] `indexedDB` só para teste
 * @returns {Promise<Record<string, number>>} quantos registros por "banco/loja"
 */
export const migrarDoIndexedDB = async (opcoes = {}) => {
  const fabrica = fabricaDe(opcoes);
  /** @type {Record<string, number>} */
  const contagens = {};
  if (fabrica) {
    /** @type {IDBDatabase[]} */
    const abertos = [];
    try {
      /** @type {{db: IDBDatabase, banco: string, loja: string}[]} */
      const lojas = [];
      for (const banco of BANCOS_COM_FILAS) {
        const db = await abrirSemCriar(fabrica, banco);
        if (!db) continue;
        abertos.push(db);
        for (const loja of Array.from(db.objectStoreNames)) if (!eLojaDeCopia(banco, loja)) lojas.push({ db, banco, loja });
      }
      lojas.sort((a, b) => ordemDaLoja(a.banco, a.loja) - ordemDaLoja(b.banco, b.loja));
      for (const { db, banco, loja } of lojas) contagens[`${banco}/${loja}`] = await copiarLoja(db, banco, loja);
    } finally {
      abertos.forEach((db) => db.close());
    }
  }
  await gravarMarca(MARCA_DA_MIGRACAO, JSON.stringify({ feita_em: new Date().toISOString(), contagens }));
  return contagens;
};

/**
 * Cerca contra pacote antigo, só na fila do motor (`maike_fila_envio`, banco que é só fila): passa para
 * `VERSAO_DA_CERCA` sem mexer na loja (banco que não existia nasce vazio nessa versão). Um pacote anterior pede uma
 * versão menor e recebe erro ao abrir. Nunca lança: devolve se a cerca ficou de pé.
 * @param {{indexedDB?: IDBFactory|null}} [opcoes] `indexedDB` só para teste
 */
export const levantarCercaNoIndexedDB = async (opcoes = {}) => {
  const fabrica = fabricaDe(opcoes);
  if (!fabrica) return false;
  return new Promise((resolve) => {
    try {
      const pedido = fabrica.open(BANCO_FILA, VERSAO_DA_CERCA);
      pedido.onsuccess = () => {
        pedido.result.close();
        resolve(true);
      };
      pedido.onerror = (evento) => {
        evento?.preventDefault?.();
        // Já acima da cerca (não deveria acontecer): também impede o pacote antigo.
        resolve(pedido.error?.name === 'VersionError');
      };
      pedido.onblocked = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
};

/**
 * Esvazia as lojas de FILA do banco principal do IndexedDB (pendências, fila antiga, fotos), que já estão no SQLite.
 * As cópias do servidor, no mesmo banco, ficam. Banco que não existe continua não existindo. Nunca lança: devolve se
 * terminou (`false`: tenta de novo na próxima abertura).
 * @param {{indexedDB?: IDBFactory|null}} [opcoes] `indexedDB` só para teste
 */
export const esvaziarFilasDoIndexedDB = async (opcoes = {}) => {
  const fabrica = fabricaDe(opcoes);
  if (!fabrica) return true;
  /** @type {IDBDatabase|null} */
  let db = null;
  try {
    db = await abrirSemCriar(fabrica, BANCO_PRINCIPAL);
    if (!db) return true;
    const filas = Array.from(db.objectStoreNames).filter((loja) => LOJAS_SO_NO_APARELHO.has(loja));
    if (!filas.length) return true;
    const aberto = db;
    return await new Promise((resolve) => {
      const tx = aberto.transaction(filas, 'readwrite');
      for (const loja of filas) tx.objectStore(loja).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch {
    return false;
  } finally {
    db?.close();
  }
};
