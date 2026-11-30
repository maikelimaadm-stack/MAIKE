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
    await semLancar(async () => {
      const pedidoNovo = Number(extra?.pedido_em);
      if (!Number.isFinite(pedidoNovo)) {
        await lojaSQLite.gravar(BANCO, LOJA, novo);
        return;
      }
      await lojaSQLite.lerEGravar(BANCO, LOJA, novo.chave, (atual) => {
        const pedidoAtual = Number(atual?.pedido_em);
        return Number.isFinite(pedidoAtual) && pedidoAtual > pedidoNovo ? undefined : novo;
      });
    }, undefined);
    await podarSePreciso();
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
  const registro = /** @type {any} */ (
    (await noSQLite())
      ? await semLancar(() => lojaSQLite.ler(BANCO, LOJA, chaveDe(tenant, caminho)), undefined)
      : await comLoja('readonly', (loja) => loja.get(chaveDe(tenant, caminho)))
  );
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
    return registros.map((r) => r.caminho);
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
    await semLancar(() => lojaSQLite.apagar(BANCO, LOJA, chaveDe(tenant, caminho)), undefined);
    return;
  }
  await comLoja('readwrite', (loja) => loja.delete(chaveDe(tenant, caminho)));
};

/** Apaga as respostas do tenant (logout). Nunca lança. */
export const esquecerRespostasDoTenant = async (tenant) => {
  if (!tenant) return;
  if (await noSQLite()) {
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
      if (maisAntigas) await lojaSQLite.apagarVarios(BANCO, LOJA, maisAntigas);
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
