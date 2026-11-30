/**
 * Respostas guardadas para usar sem internet (D-PROD-294).
 *
 * Toda leitura autenticada (`GET`) que o servidor respondeu fica guardada no
 * aparelho, por tenant e por caminho. Sem internet, a mesma leitura devolve a
 * última resposta guardada em vez de falhar. É o que faz áreas, cadastros e
 * demais telas abrirem sem sinal depois de baixadas ou vistas com internet.
 *
 * Só leitura: nada de gravação passa por aqui. Separado por tenant (o mesmo
 * dono do armazenamento offline) e apagado no logout.
 *
 * IndexedDB pode faltar (teste em Node, navegador restrito): tudo vira no-op.
 *
 * SQLite no app (etapa 1): no app com os plugins novos, as mesmas respostas
 * ficam no SQLite (banco `maike_respostas_offline`, loja `respostas`, mesmas
 * chaves). O site, os testes e o APK antigo continuam no IndexedDB.
 */
import { usaSQLite } from '@/lib/armazenamento/plataforma';
import { armazenamentoPronto } from '@/lib/armazenamento/armazenamentoPronto';
import * as lojaSQLite from '@/lib/armazenamento/lojaGenerica';

const BANCO = 'maike_respostas_offline';
const LOJA = 'respostas';
const VERSAO = 1;
/** Teto de entradas por aparelho: as mais antigas saem primeiro. */
const LIMITE = 3000;

/** @type {Promise<IDBDatabase|null>|null} */
let abrindo = null;

const abrir = () => {
  if (abrindo) return abrindo;
  abrindo = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        resolve(null);
        return;
      }
      const pedido = indexedDB.open(BANCO, VERSAO);
      pedido.onupgradeneeded = () => {
        const db = pedido.result;
        if (!db.objectStoreNames.contains(LOJA)) {
          const loja = db.createObjectStore(LOJA, { keyPath: 'chave' });
          loja.createIndex('tenant', 'tenant', { unique: false });
          loja.createIndex('em', 'em', { unique: false });
        }
      };
      pedido.onsuccess = () => resolve(pedido.result);
      pedido.onerror = () => resolve(null);
      pedido.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return abrindo;
};

const chaveDe = (tenant, caminho) => `${tenant}|${caminho}`;

/** Esta abertura do app guarda no SQLite? (No site e no teste responde sem esperar.) */
const noSQLite = async () => usaSQLite() && (await armazenamentoPronto()) === 'sqlite';

/**
 * Operação no SQLite que nunca lança (como o lado do IndexedDB).
 * @template T @param {() => Promise<T>} fn @param {T} reserva @returns {Promise<T>}
 */
const semLancar = async (fn, reserva) => {
  try {
    return await fn();
  } catch (erro) {
    console.warn('[respostasOffline] SQLite falhou:', erro);
    return reserva;
  }
};

/**
 * SQLite no app — memória das cópias (TESTE 42: o mapa abria devagar e "piscava").
 *
 * Toda leitura do servidor lê a cópia antes de ir à rede, e a cópia de uma lista grande (pastos com o desenho) tem
 * vários MB. Com o SQLite fazendo uma operação de cada vez, a leitura esperava a gravação da cópia anterior. Agora:
 *  - a última cópia de cada caminho fica na MEMÓRIA (as mais usadas, até `NA_MEMORIA`): a tela lê dali, na hora;
 *  - gravar a cópia atualiza a memória na hora e grava no SQLite POR TRÁS, na vez baixa do banco, depois das
 *    leituras e da fila de envio; várias gravações do mesmo caminho antes da vez dela viram UMA (a mais nova);
 *  - a regra da D-PROD-343 (fica a do pedido mais recente) vale na memória e de novo no SQLite.
 * Se o app fechar antes de gravar por trás, perde-se só a cópia mais nova de uma leitura (o SQLite continua com a
 * anterior, inteira, com a marca dela): na próxima vez ela é baixada de novo. Nada que o usuário gravou passa aqui.
 */
const NA_MEMORIA = 150;
/** @type {Map<string, any>} chave → registro (a ordem do Map é a do uso: o primeiro é o mais antigo) */
const memoria = new Map();
/** @type {Map<string, any>} chave → registro esperando gravar por trás */
const paraGravar = new Map();
let gravandoPorTras = false;

const lembrar = (/** @type {string} */ chave, /** @type {any} */ registro) => {
  memoria.delete(chave);
  memoria.set(chave, registro);
  while (memoria.size > NA_MEMORIA) memoria.delete(/** @type {string} */ (memoria.keys().next().value));
};
const esquecerDaMemoria = (/** @type {string} */ chave) => {
  memoria.delete(chave);
  paraGravar.delete(chave);
};

/** Fica a do pedido mais recente (D-PROD-343): `true` = o novo substitui o atual. */
const novoVence = (/** @type {any} */ atual, /** @type {any} */ novo) => {
  const pedidoNovo = Number(novo?.pedido_em);
  if (!Number.isFinite(pedidoNovo)) return true;
  const pedidoAtual = Number(atual?.pedido_em);
  return !(Number.isFinite(pedidoAtual) && pedidoAtual > pedidoNovo);
};

const gravarPorTras = async () => {
  if (gravandoPorTras) return;
  gravandoPorTras = true;
  try {
    while (paraGravar.size) {
      const [chave, registro] = /** @type {[string, any]} */ (paraGravar.entries().next().value);
      paraGravar.delete(chave);
      await semLancar(
        () =>
          lojaSQLite.lerEGravar(BANCO, LOJA, chave, (atual) => (novoVence(atual, registro) ? registro : undefined), {
            prioridade: 'baixa',
          }),
        undefined
      );
      await podarSePreciso();
    }
  } finally {
    gravandoPorTras = false;
  }
};

/** Só para teste: espera as gravações por trás terminarem. */
export const esperarGravacoesPorTras = async () => {
  while (gravandoPorTras || paraGravar.size) {
    if (!gravandoPorTras) void gravarPorTras();
    await new Promise((r) => setTimeout(r, 0));
  }
};

/**
 * @template T
 * @param {'readonly'|'readwrite'} modo
 * @param {(loja: IDBObjectStore) => IDBRequest|void} operar
 * @returns {Promise<T|undefined>}
 */
const comLoja = async (modo, operar) => {
  const db = await abrir();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LOJA, modo);
      const pedido = operar(tx.objectStore(LOJA));
      tx.oncomplete = () => resolve(pedido ? pedido.result : undefined);
      tx.onerror = () => resolve(undefined);
      tx.onabort = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
};

/**
 * Guarda a resposta de uma leitura. Nunca lança.
 *
 * @param {string|null} tenant
 * @param {string} caminho
 * @param {unknown} corpo
 * @param {{marca?: string, formato?: number, pedido_em?: number}} [extra] `pedido_em` (D-PROD-318): quando o pedido saiu
 */
export const guardarResposta = async (tenant, caminho, corpo, extra = undefined) => {
  if (!tenant || !caminho) return;
  // D-PROD-309: `extra.marca` (instante do servidor da última sincronização incremental) e
  // `extra.formato` vão junto; uma leitura comum (sem `extra`) apaga a marca — a próxima
  // sincronização incremental começa do zero, nunca de uma marca que não bate com o corpo.
  const novo = { chave: chaveDe(tenant, caminho), tenant, caminho, corpo, em: Date.now(), ...(extra ?? {}) };
  // D-PROD-343: a resposta que chega por último nem sempre é a mais nova. A leitura lenta da sincronização, que saiu
  // ANTES de a tela reler depois de salvar, chegava depois e apagava o registro novo da cópia. Com as duas horas de
  // pedido, fica a do pedido mais recente (na mesma transação: ninguém grava no meio).
  if (await noSQLite()) {
    const naMemoria = memoria.get(novo.chave) ?? paraGravar.get(novo.chave);
    if (naMemoria && !novoVence(naMemoria, novo)) return;
    lembrar(novo.chave, novo);
    paraGravar.delete(novo.chave);
    paraGravar.set(novo.chave, novo);
    void gravarPorTras();
    return;
  }
  await comLoja('readwrite', (loja) => {
    const pedidoNovo = Number(extra?.pedido_em);
    if (!Number.isFinite(pedidoNovo)) return loja.put(novo);
    const atual = loja.get(novo.chave);
    atual.onsuccess = () => {
      const pedidoAtual = Number(atual.result?.pedido_em);
      if (!(Number.isFinite(pedidoAtual) && pedidoAtual > pedidoNovo)) loja.put(novo);
    };
    return undefined;
  });
  await podarSePreciso();
};

/**
 * Última resposta guardada, ou `undefined`.
 *
 * @param {string|null} tenant
 * @param {string} caminho
 * @returns {Promise<{corpo: unknown, em: number, marca: string|null, formato: number|null, pedido_em: number|null}|undefined>}
 */
export const lerResposta = async (tenant, caminho) => {
  if (!tenant || !caminho) return undefined;
  const chave = chaveDe(tenant, caminho);
  let registro;
  if (await noSQLite()) {
    registro = paraGravar.get(chave) ?? memoria.get(chave);
    if (registro) lembrar(chave, registro);
    else {
      registro = await semLancar(() => lojaSQLite.ler(BANCO, LOJA, chave), undefined);
      // Uma gravação pode ter chegado enquanto a leitura esperava: a da memória é a mais nova.
      const chegouAgora = paraGravar.get(chave) ?? memoria.get(chave);
      if (chegouAgora) registro = chegouAgora;
      else if (registro) lembrar(chave, registro);
    }
  } else {
    registro = /** @type {any} */ (await comLoja('readonly', (loja) => loja.get(chave)));
  }
  return registro
    ? { corpo: registro.corpo, em: registro.em, marca: registro.marca ?? null, formato: registro.formato ?? null, pedido_em: Number.isFinite(registro.pedido_em) ? registro.pedido_em : null }
    : undefined;
};

/**
 * Caminhos guardados do tenant (para atualizar tudo de uma vez).
 *
 * @param {string|null} tenant
 * @returns {Promise<string[]>}
 */
export const listarCaminhosGuardados = async (tenant) => {
  if (!tenant) return [];
  if (await noSQLite()) {
    const registros = await semLancar(() => lojaSQLite.lerPorIndice(BANCO, LOJA, 'tenant', tenant), []);
    const caminhos = new Set(registros.map((r) => r.caminho));
    for (const r of paraGravar.values()) if (r.tenant === tenant) caminhos.add(r.caminho);
    return [...caminhos];
  }
  const registros = /** @type {any[]|undefined} */ (
    await comLoja('readonly', (loja) => loja.index('tenant').getAll(IDBKeyRange.only(tenant)))
  );
  return Array.isArray(registros) ? registros.map((r) => r.caminho) : [];
};

/**
 * D-PROD-343: apaga a resposta guardada de um caminho (o servidor diz que aquilo não existe mais). Nunca lança.
 * @param {string|null} tenant @param {string} caminho
 */
export const esquecerResposta = async (tenant, caminho) => {
  if (!tenant || !caminho) return;
  if (await noSQLite()) {
    esquecerDaMemoria(chaveDe(tenant, caminho));
    await semLancar(() => lojaSQLite.apagar(BANCO, LOJA, chaveDe(tenant, caminho)), undefined);
    return;
  }
  await comLoja('readwrite', (loja) => loja.delete(chaveDe(tenant, caminho)));
};

/** Apaga as respostas do tenant (logout). Nunca lança. */
export const esquecerRespostasDoTenant = async (tenant) => {
  if (!tenant) return;
  if (await noSQLite()) {
    for (const [chave, r] of [...memoria, ...paraGravar]) if (r?.tenant === tenant) esquecerDaMemoria(chave);
    await semLancar(async () => {
      const chaves = await lojaSQLite.chavesPorIndice(BANCO, LOJA, 'tenant', tenant);
      await lojaSQLite.apagarVarios(BANCO, LOJA, chaves);
    }, undefined);
    return;
  }
  const caminhos = await listarCaminhosGuardados(tenant);
  if (!caminhos.length) return;
  await comLoja('readwrite', (loja) => {
    caminhos.forEach((c) => loja.delete(chaveDe(tenant, c)));
  });
};

let gravacoesDesdeAPoda = 0;

const podarSePreciso = async () => {
  gravacoesDesdeAPoda += 1;
  if (gravacoesDesdeAPoda < 50) return;
  gravacoesDesdeAPoda = 0;
  if (await noSQLite()) {
    await semLancar(async () => {
      const total = await lojaSQLite.contar(BANCO, LOJA);
      if (total <= LIMITE) return;
      // Sem as funções JSON do SQLite não dá para achar as mais antigas: não poda (só ocupa espaço).
      const maisAntigas = await lojaSQLite.chavesOrdenadasPorCampo(BANCO, LOJA, 'em', total - LIMITE);
      if (maisAntigas) {
        maisAntigas.forEach((c) => memoria.delete(String(c)));
        await lojaSQLite.apagarVarios(BANCO, LOJA, maisAntigas);
      }
    }, undefined);
    return;
  }
  const total = /** @type {number|undefined} */ (await comLoja('readonly', (loja) => loja.count()));
  if (!total || total <= LIMITE) return;
  const excesso = total - LIMITE;
  await comLoja('readwrite', (loja) => {
    let removidos = 0;
    const cursor = loja.index('em').openCursor();
    cursor.onsuccess = () => {
      const atual = cursor.result;
      if (!atual || removidos >= excesso) return;
      atual.delete();
      removidos += 1;
      atual.continue();
    };
  });
};
