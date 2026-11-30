/**
 * SQLite no app — etapa 1: copia o que está no IndexedDB do celular para o SQLite, na primeira
 * abertura do APK novo. NADA pode se perder.
 *
 * - Abre cada um dos três bancos SEM CRIAR (banco que não existe continua não existindo).
 * - Copia TODAS as lojas, com as mesmas chaves (fotos e áudios viram arquivos). A loja do SQLite fica igual à do
 *   IndexedDB: rodar de novo não duplica nada, e uma cópia interrompida (app fechado, erro numa loja) é refeita
 *   inteira na próxima tentativa.
 * - A sequência do autoincremento fica no maior id copiado.
 * - Só no FIM grava a marca `migracao_indexeddb` = {feita_em, contagens}. Sem a marca, o app segue
 *   no IndexedDB e tenta de novo na próxima abertura.
 * - NÃO apaga o IndexedDB: fica como cópia de segurança (apagar é outra etapa).
 *
 * Etapa 1b:
 * - Ordem de importância: primeiro o que SÓ existe no aparelho (a fila do motor, a fila antiga, as pendências e as
 *   fotos), depois as cópias do servidor (listas do mapa, cadastros guardados) e, por último, as respostas guardadas.
 *   Decisão: as respostas (re-baixáveis) SÃO copiadas — o celular pode abrir o APK novo no pasto, sem internet, e sem
 *   elas as telas ficariam vazias —, mas por último; se a cópia delas falhar, a migração inteira fica para a próxima
 *   abertura (esta segue no IndexedDB, nada se perde). A fila nunca fica para trás.
 * - Cada loja é lida do IndexedDB em páginas e gravada no SQLite em fatias limitadas por bytes (uma transação por
 *   fatia): nem a memória nem uma ida ao banco carregam a loja inteira.
 * - Cerca contra pacote antigo (`levantarCercaNoIndexedDB`): depois da cópia, os três bancos do IndexedDB passam para
 *   uma versão bem acima da que qualquer pacote anterior pede. Se o pacote do app voltar para uma versão de antes do
 *   SQLite, a abertura do IndexedDB falha nele (erro de versão) em vez de ele usar a cópia velha — que reenviaria em
 *   dobro o que já subiu pelo SQLite ou perderia o que fosse gravado lá.
 */
import { BANCOS_DO_INDEXEDDB, BANCO_FILA, BANCO_PRINCIPAL, BANCO_RESPOSTAS } from './definicoesDasLojas.js';
import { gravarMarca, lerMarca } from './bancoSQLite.js';
import { acrescentarNaLoja, comecarCopiaDaLoja } from './lojaGenerica.js';
import { acrescentarNaFila, comecarCopiaDaFila } from './filaNoSQLite.js';
import { acrescentarRespostas, comecarCopiaDasRespostas } from './respostasNoSQLite.js';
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

/** Lojas que só existem no aparelho (pendências, filas, fotos): vêm logo depois da fila do motor. */
const SO_NO_APARELHO = new Set([
  'pending_pesagens',
  'pending_apartacoes',
  'pending_lotes',
  'pending_sanidade',
  'pending_updates',
  'sync_queue',
  'entity_queue',
  'pending_tarefas',
  'pending_tarefa_images',
]);

/** Ordem da cópia: menor primeiro. @param {string} banco @param {string} loja */
const ordemDaLoja = (banco, loja) => {
  if (banco === BANCO_FILA) return 0;
  if (banco === BANCO_PRINCIPAL && SO_NO_APARELHO.has(loja)) return 1;
  if (banco === BANCO_RESPOSTAS) return 3;
  return 2;
};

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
 * Para onde vai cada loja: a fila do motor e as respostas para as tabelas próprias; o resto para `registros`.
 * @param {string} banco @param {string} loja
 * @returns {{comecar: () => Promise<unknown>, acrescentar: (pares: {chave: any, valor: any}[]) => Promise<unknown>}}
 */
const destinoDa = (banco, loja) => {
  if (banco === BANCO_FILA && loja === 'itens') {
    return { comecar: comecarCopiaDaFila, acrescentar: (pares) => acrescentarNaFila(pares.map((p) => ({ ...p.valor, id: p.valor?.id ?? p.chave }))) };
  }
  if (banco === BANCO_RESPOSTAS && loja === 'respostas') {
    return { comecar: comecarCopiaDasRespostas, acrescentar: (pares) => acrescentarRespostas(pares.map((p) => ({ ...p.valor, chave: p.chave }))) };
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

/** @param {{indexedDB?: IDBFactory|null}} opcoes */
const fabricaDe = (opcoes) => (opcoes.indexedDB !== undefined ? opcoes.indexedDB : typeof indexedDB !== 'undefined' ? indexedDB : null);

/**
 * Copia os três bancos, na ordem de importância. Lança se algo falhar (e aí NÃO marca como feita).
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
      for (const banco of BANCOS_DO_INDEXEDDB) {
        const db = await abrirSemCriar(fabrica, banco);
        if (!db) continue;
        abertos.push(db);
        for (const loja of Array.from(db.objectStoreNames)) lojas.push({ db, banco, loja });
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
 * Cerca contra pacote antigo: passa os três bancos do IndexedDB para `VERSAO_DA_CERCA` (sem mexer nas lojas; banco que
 * não existia nasce vazio nessa versão). Um pacote anterior pede uma versão menor e recebe erro ao abrir. Nunca lança:
 * devolve se a cerca ficou de pé nos três.
 * @param {{indexedDB?: IDBFactory|null}} [opcoes] `indexedDB` só para teste
 */
export const levantarCercaNoIndexedDB = async (opcoes = {}) => {
  const fabrica = fabricaDe(opcoes);
  if (!fabrica) return false;
  let todos = true;
  for (const banco of BANCOS_DO_INDEXEDDB) {
    const ok = await new Promise((resolve) => {
      try {
        const pedido = fabrica.open(banco, VERSAO_DA_CERCA);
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
    todos = todos && ok;
  }
  return todos;
};
