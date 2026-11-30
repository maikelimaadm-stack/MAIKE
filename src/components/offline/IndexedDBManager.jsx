// IndexedDB Manager para persistência offline
//
// SQLite no app (etapa 1): no app com os plugins novos, as funções genéricas abaixo guardam no SQLite
// (mesmas lojas, mesmas chaves, mesmo resultado). No site, nos testes e no APK antigo continuam no
// IndexedDB, sem mudança. Ver `src/lib/armazenamento/`.
//
// Etapa 1b (TESTE 42):
// - As cópias das listas do mapa (`entity_cache`) ficam na MEMÓRIA depois de lidas ou gravadas, e a gravação no SQLite
//   vai por trás, na vez baixa (várias da mesma lista viram uma). Quem atualiza a lista não espera o banco. Nada que o
//   usuário gravou passa por aqui (só cópia do servidor).
// - Fotos de tarefa guardadas: leitura "sem arquivos" (tipo e tamanho, sem os bytes) para contar e listar; os bytes
//   só para mostrar ou enviar. Regravar a foto (tentativas, erro, endereço enviado) não reescreve o arquivo.
import { usaSQLite } from '@/lib/armazenamento/plataforma';
import { armazenamentoPronto } from '@/lib/armazenamento/armazenamentoPronto';
import * as lojaSQLite from '@/lib/armazenamento/lojaGenerica';
import { criarMemoriaComGravacaoPorTras } from '@/lib/armazenamento/memoriaComGravacaoPorTras';

const DB_NAME = 'pesagens_offline_db';
const DB_VERSION = 6;

const STORES = {
  PESAGENS: 'pesagens_individuais',
  APARTACOES: 'apartacoes',
  LOTES: 'lotes_apartacao',
  EMBARQUES: 'embarques',
  DOCUMENTOS_EMBARQUE: 'documentos_embarque',
  PENDING_PESAGENS: 'pending_pesagens',
  PENDING_APARTACOES: 'pending_apartacoes',
  PENDING_LOTES: 'pending_lotes',
  PENDING_SANIDADE: 'pending_sanidade',
  PENDING_UPDATES: 'pending_updates',
  SYNC_QUEUE: 'sync_queue',
  ENTITY_CACHE: 'entity_cache',
  ENTITY_QUEUE: 'entity_queue',
  PENDING_TAREFAS: 'pending_tarefas',
  PENDING_TAREFA_IMAGES: 'pending_tarefa_images',
};

let db = null;

/** Esta abertura do app guarda no SQLite? (No site e no teste responde sem esperar.) */
const noSQLite = async () => usaSQLite() && (await armazenamentoPronto()) === 'sqlite';

/** Quantas cópias de lista ficam na memória (o mapa usa umas 25 por fazenda). */
const COPIAS_NA_MEMORIA = 60;

/** SQLite: as cópias das listas (`entity_cache`) na memória, gravadas por trás. Ver `criarMemoriaComGravacaoPorTras`. */
const copiasNaMemoria = criarMemoriaComGravacaoPorTras({
  limite: COPIAS_NA_MEMORIA,
  nome: 'listas do mapa',
  gravar: (_chave, registro, aindaVale) =>
    lojaSQLite.gravar(DB_NAME, STORES.ENTITY_CACHE, registro, { prioridade: 'baixa', nome: 'cópia de lista por trás', aindaVale }),
});

/** Só para teste: espera as cópias das listas serem gravadas no SQLite. */
export const esperarCopiasGravadas = () => copiasNaMemoria.esperar();

const eCopia = (/** @type {string} */ storeName) => storeName === STORES.ENTITY_CACHE;

/** Gravação direta numa cópia (fora do caminho da memória): a memória daquela chave sai e a gravação por trás dela é cancelada. */
const esquecerCopiasDe = (/** @type {string} */ storeName, /** @type {any[]} */ itens) => {
  if (!eCopia(storeName)) return;
  for (const item of itens) if (item && typeof item === 'object') copiasNaMemoria.esquecer(String(item.cache_key));
};

/**
 * Lista de cópias lida do banco com as que ainda esperam gravar por trás (a mais nova vence).
 * @param {any[]} doBanco @param {(registro: any) => boolean} [filtro]
 */
const comAsCopiasPendentes = (doBanco, filtro = () => true) => {
  const pendentes = copiasNaMemoria.pendentes().filter(filtro);
  if (!pendentes.length) return doBanco;
  const porChave = new Map(doBanco.map((r) => [String(r?.cache_key), r]));
  for (const r of pendentes) porChave.set(String(r.cache_key), r);
  return [...porChave.values()].sort((a, b) => (String(a.cache_key) < String(b.cache_key) ? -1 : String(a.cache_key) > String(b.cache_key) ? 1 : 0));
};

export const initDB = () => {
  return new Promise((resolve, reject) => {
    if (db) {
      resolve(db);
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      console.error('Erro ao abrir IndexedDB:', request.error);
      reject(request.error);
    };

    request.onsuccess = () => {
      db = request.result;
      console.log('IndexedDB inicializado com sucesso');
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const database = event.target.result;

      // Store para pesagens sincronizadas
      if (!database.objectStoreNames.contains(STORES.PESAGENS)) {
        const pesagensStore = database.createObjectStore(STORES.PESAGENS, { keyPath: 'id' });
        pesagensStore.createIndex('empresa_id', 'empresa_id', { unique: false });
        pesagensStore.createIndex('data_pesagem', 'data_pesagem', { unique: false });
      }

      // Store para apartações sincronizadas
      if (!database.objectStoreNames.contains(STORES.APARTACOES)) {
        const apartacoesStore = database.createObjectStore(STORES.APARTACOES, { keyPath: 'id' });
        apartacoesStore.createIndex('empresa_id', 'empresa_id', { unique: false });
      }

      // Store para lotes sincronizados
      if (!database.objectStoreNames.contains(STORES.LOTES)) {
        const lotesStore = database.createObjectStore(STORES.LOTES, { keyPath: 'id' });
        lotesStore.createIndex('empresa_id', 'empresa_id', { unique: false });
        lotesStore.createIndex('apartacao_id', 'apartacao_id', { unique: false });
      }

      // Store para embarques sincronizados
      if (!database.objectStoreNames.contains(STORES.EMBARQUES)) {
        const embStore = database.createObjectStore(STORES.EMBARQUES, { keyPath: 'id' });
        embStore.createIndex('empresa_id', 'empresa_id', { unique: false });
      }

      // Store para documentos de embarque sincronizados
      if (!database.objectStoreNames.contains(STORES.DOCUMENTOS_EMBARQUE)) {
        const docStore = database.createObjectStore(STORES.DOCUMENTOS_EMBARQUE, { keyPath: 'id' });
        docStore.createIndex('empresa_id', 'empresa_id', { unique: false });
        docStore.createIndex('embarque_id', 'embarque_id', { unique: false });
      }

      // (Sem novas stores, usaremos flags _isOffline nas stores existentes para embarques/docs pendentes)

      // Store para pesagens pendentes (offline)
      if (!database.objectStoreNames.contains(STORES.PENDING_PESAGENS)) {
        const pendingPesagensStore = database.createObjectStore(STORES.PENDING_PESAGENS, { keyPath: '_offlineId', autoIncrement: true });
        pendingPesagensStore.createIndex('empresa_id', 'empresa_id', { unique: false });
        pendingPesagensStore.createIndex('data_pesagem', 'data_pesagem', { unique: false });
      }

      // Store para apartações pendentes (offline)
      if (!database.objectStoreNames.contains(STORES.PENDING_APARTACOES)) {
        const pendingApartacoesStore = database.createObjectStore(STORES.PENDING_APARTACOES, { keyPath: '_offlineId', autoIncrement: true });
        pendingApartacoesStore.createIndex('empresa_id', 'empresa_id', { unique: false });
        pendingApartacoesStore.createIndex('action', 'action', { unique: false });
      }

      // Store para lotes pendentes (offline)
      if (!database.objectStoreNames.contains(STORES.PENDING_LOTES)) {
        const pendingLotesStore = database.createObjectStore(STORES.PENDING_LOTES, { keyPath: '_offlineId', autoIncrement: true });
        pendingLotesStore.createIndex('empresa_id', 'empresa_id', { unique: false });
        pendingLotesStore.createIndex('action', 'action', { unique: false });
      }

      // Store para sanidade pendente (offline)
      if (!database.objectStoreNames.contains(STORES.PENDING_SANIDADE)) {
        const pendingSanidadeStore = database.createObjectStore(STORES.PENDING_SANIDADE, { keyPath: '_offlineId', autoIncrement: true });
        pendingSanidadeStore.createIndex('empresa_id', 'empresa_id', { unique: false });
        pendingSanidadeStore.createIndex('data_aplicacao', 'data_aplicacao', { unique: false });
      }

      // Store para atualizações pendentes (edição de registros)
      if (!database.objectStoreNames.contains(STORES.PENDING_UPDATES)) {
        const pendingUpdatesStore = database.createObjectStore(STORES.PENDING_UPDATES, { keyPath: '_offlineId', autoIncrement: true });
        pendingUpdatesStore.createIndex('entity', 'entity', { unique: false });
        pendingUpdatesStore.createIndex('entity_id', 'entity_id', { unique: false });
      }

      // Store para fila de sincronização geral
      if (!database.objectStoreNames.contains(STORES.SYNC_QUEUE)) {
        const syncStore = database.createObjectStore(STORES.SYNC_QUEUE, { keyPath: 'id', autoIncrement: true });
        syncStore.createIndex('type', 'type', { unique: false });
        syncStore.createIndex('timestamp', 'timestamp', { unique: false });
      }

      if (!database.objectStoreNames.contains(STORES.ENTITY_CACHE)) {
        const entityCacheStore = database.createObjectStore(STORES.ENTITY_CACHE, { keyPath: 'cache_key' });
        entityCacheStore.createIndex('entity_name', 'entity_name', { unique: false });
        entityCacheStore.createIndex('empresa_id', 'empresa_id', { unique: false });
      }

      if (!database.objectStoreNames.contains(STORES.ENTITY_QUEUE)) {
        const entityQueueStore = database.createObjectStore(STORES.ENTITY_QUEUE, { keyPath: 'id', autoIncrement: true });
        entityQueueStore.createIndex('entity_name', 'entity_name', { unique: false });
        entityQueueStore.createIndex('empresa_id', 'empresa_id', { unique: false });
        entityQueueStore.createIndex('operation', 'operation', { unique: false });
        entityQueueStore.createIndex('created_at', 'created_at', { unique: false });
      }

      // Store para tarefas pendentes (offline)
      if (!database.objectStoreNames.contains(STORES.PENDING_TAREFAS)) {
        const tarefasStore = database.createObjectStore(STORES.PENDING_TAREFAS, { keyPath: '_offlineId', autoIncrement: true });
        tarefasStore.createIndex('empresa_id', 'empresa_id', { unique: false });
        tarefasStore.createIndex('_action', '_action', { unique: false });
      }

      // Store para imagens de tarefas pendentes de upload (armazena Blob)
      if (!database.objectStoreNames.contains(STORES.PENDING_TAREFA_IMAGES)) {
        const imgStore = database.createObjectStore(STORES.PENDING_TAREFA_IMAGES, { keyPath: '_imgId', autoIncrement: true });
        imgStore.createIndex('tarefa_offline_id', 'tarefa_offline_id', { unique: false });
      }
    };
  });
};

// Funções genéricas CRUD
export const addItem = async (storeName, item) => {
  if (await noSQLite()) {
    esquecerCopiasDe(storeName, [item]);
    return lojaSQLite.adicionar(DB_NAME, storeName, item);
  }
  const database = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const request = store.add(item);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const putItem = async (storeName, item) => {
  if (await noSQLite()) {
    esquecerCopiasDe(storeName, [item]);
    return lojaSQLite.gravar(DB_NAME, storeName, item);
  }
  const database = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const request = store.put(item);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const getItem = async (storeName, key) => {
  if (await noSQLite()) {
    if (eCopia(storeName)) return lerCopia(String(key));
    return lojaSQLite.ler(DB_NAME, storeName, key);
  }
  const database = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly');
    const store = transaction.objectStore(storeName);
    const request = store.get(key);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const getAllItems = async (storeName) => {
  if (await noSQLite()) {
    const doBanco = await lojaSQLite.lerTodos(DB_NAME, storeName);
    return eCopia(storeName) ? comAsCopiasPendentes(doBanco) : doBanco;
  }
  const database = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly');
    const store = transaction.objectStore(storeName);
    const request = store.getAll();

    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
};

export const getItemsByIndex = async (storeName, indexName, value) => {
  if (await noSQLite()) {
    const doBanco = await lojaSQLite.lerPorIndice(DB_NAME, storeName, indexName, value);
    return eCopia(storeName) ? comAsCopiasPendentes(doBanco, (r) => r?.[indexName] === value) : doBanco;
  }
  const database = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly');
    const store = transaction.objectStore(storeName);
    const index = store.index(indexName);
    const request = index.getAll(value);

    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
};

export const deleteItem = async (storeName, key) => {
  if (await noSQLite()) {
    if (eCopia(storeName)) copiasNaMemoria.esquecer(String(key));
    await lojaSQLite.apagar(DB_NAME, storeName, key);
    return;
  }
  const database = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const request = store.delete(key);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
};

export const clearStore = async (storeName) => {
  if (await noSQLite()) {
    if (eCopia(storeName)) copiasNaMemoria.esquecerTudo();
    await lojaSQLite.limpar(DB_NAME, storeName);
    return;
  }
  const database = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const request = store.clear();

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
};

export const bulkPut = async (storeName, items) => {
  if (await noSQLite()) {
    esquecerCopiasDe(storeName, Array.isArray(items) ? items : []);
    return lojaSQLite.gravarVarios(DB_NAME, storeName, items);
  }
  const database = await initDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);

    let completed = 0;
    let errors = [];

    items.forEach(item => {
      const request = store.put(item);
      request.onsuccess = () => {
        completed++;
        if (completed === items.length) {
          resolve({ success: true, errors });
        }
      };
      request.onerror = () => {
        errors.push(request.error);
        completed++;
        if (completed === items.length) {
          resolve({ success: errors.length === 0, errors });
        }
      };
    });

    if (items.length === 0) resolve({ success: true, errors: [] });
  });
};

// Funções específicas para Pesagens
export const savePesagemOffline = async (pesagem) => {
  const item = {
    ...pesagem,
    _offlineTimestamp: new Date().toISOString(),
    _synced: false,
  };
  return addItem(STORES.PENDING_PESAGENS, item);
};

export const getPendingPesagens = async (empresaId) => {
  const all = await getAllItems(STORES.PENDING_PESAGENS);
  return all.filter(p => p.empresa_id === empresaId);
};

export const deletePendingPesagem = async (offlineId) => {
  return deleteItem(STORES.PENDING_PESAGENS, offlineId);
};

export const cachePesagens = async (pesagens) => {
  return bulkPut(STORES.PESAGENS, pesagens);
};

export const getCachedPesagens = async (empresaId) => {
  return getItemsByIndex(STORES.PESAGENS, 'empresa_id', empresaId);
};

// Funções específicas para Apartações
export const saveApartacaoOffline = async (action, data) => {
  const item = {
    action,
    data,
    _offlineTimestamp: new Date().toISOString(),
  };
  return addItem(STORES.PENDING_APARTACOES, item);
};

export const getPendingApartacoes = async () => {
  return getAllItems(STORES.PENDING_APARTACOES);
};

export const deletePendingApartacao = async (offlineId) => {
  return deleteItem(STORES.PENDING_APARTACOES, offlineId);
};

export const cacheApartacoes = async (apartacoes) => {
  return bulkPut(STORES.APARTACOES, apartacoes);
};

export const getCachedApartacoes = async (empresaId) => {
  return getItemsByIndex(STORES.APARTACOES, 'empresa_id', empresaId);
};

// Funções específicas para Lotes
export const saveLoteOffline = async (action, data) => {
  const item = {
    action,
    data,
    _offlineTimestamp: new Date().toISOString(),
  };
  return addItem(STORES.PENDING_LOTES, item);
};

export const getPendingLotes = async () => {
  return getAllItems(STORES.PENDING_LOTES);
};

export const deletePendingLote = async (offlineId) => {
  return deleteItem(STORES.PENDING_LOTES, offlineId);
};

export const cacheLotes = async (lotes) => {
  return bulkPut(STORES.LOTES, lotes);
};

export const getCachedLotes = async (empresaId) => {
  return getItemsByIndex(STORES.LOTES, 'empresa_id', empresaId);
};

// Funções para Sanidade offline
export const saveSanidadeOffline = async (sanidade) => {
  const item = {
    ...sanidade,
    _offlineTimestamp: new Date().toISOString(),
    _synced: false,
  };
  return addItem(STORES.PENDING_SANIDADE, item);
};

export const getPendingSanidade = async (empresaId) => {
  const all = await getAllItems(STORES.PENDING_SANIDADE);
  return all.filter(s => s.empresa_id === empresaId);
};

export const deletePendingSanidade = async (offlineId) => {
  return deleteItem(STORES.PENDING_SANIDADE, offlineId);
};

// Funções para Updates offline (edição de apartações/lotes)
export const saveUpdateOffline = async (entity, entityId, data) => {
  const item = {
    entity,
    entity_id: entityId,
    data,
    _offlineTimestamp: new Date().toISOString(),
  };
  return addItem(STORES.PENDING_UPDATES, item);
};

export const upsertPendingUpdate = async (entity, entityId, data) => {
  const pending = await getAllItems(STORES.PENDING_UPDATES);
  const existing = pending.find((item) => item.entity === entity && item.entity_id === entityId);

  if (existing) {
    return putItem(STORES.PENDING_UPDATES, {
      ...existing,
      data: { ...existing.data, ...data },
      _offlineTimestamp: new Date().toISOString(),
    });
  }

  return saveUpdateOffline(entity, entityId, data);
};

export const getPendingUpdates = async () => {
  return getAllItems(STORES.PENDING_UPDATES);
};

export const deletePendingUpdate = async (offlineId) => {
  return deleteItem(STORES.PENDING_UPDATES, offlineId);
};

/**
 * SQLite: a cópia da memória; sem ela, a do banco (que passa a ficar na memória). Uma gravação que chegou enquanto o
 * banco era lido vence (é a mais nova).
 * @param {string} cacheKey
 */
const lerCopia = async (cacheKey) => {
  const naMemoria = copiasNaMemoria.ler(cacheKey);
  if (naMemoria !== undefined) return naMemoria;
  const doBanco = await lojaSQLite.ler(DB_NAME, STORES.ENTITY_CACHE, cacheKey);
  return doBanco === undefined ? copiasNaMemoria.ler(cacheKey) : copiasNaMemoria.lembrarDoBanco(cacheKey, doBanco);
};

export const getEntityCacheRecord = async (entityName, empresaId) => {
  const cacheKey = `${entityName}::${empresaId || '__GLOBAL__'}`;
  return getItem(STORES.ENTITY_CACHE, cacheKey);
};

export const getEntityCacheItems = async (entityName, empresaId) => {
  const record = await getEntityCacheRecord(entityName, empresaId);
  return record?.items || [];
};

/**
 * Grava a cópia de uma lista. SQLite: vai para a memória na hora e para o banco por trás (quem chama não espera o
 * banco). A lista guardada é a mesma que a tela recebe: não mude depois de gravar.
 */
export const setEntityCacheItems = async (entityName, empresaId, items) => {
  const cacheKey = `${entityName}::${empresaId || '__GLOBAL__'}`;
  const registro = {
    cache_key: cacheKey,
    entity_name: entityName,
    empresa_id: empresaId || '__GLOBAL__',
    items,
    updated_at: new Date().toISOString(),
  };
  if (await noSQLite()) {
    copiasNaMemoria.agendar(cacheKey, registro);
    return cacheKey;
  }
  return putItem(STORES.ENTITY_CACHE, registro);
};

/** Remove UM registro de cache (mesma chave de `setEntityCacheItems`). Nunca toca fila nem pendências. */
export const deleteEntityCacheRecord = async (entityName, empresaId) => {
  const cacheKey = `${entityName}::${empresaId || '__GLOBAL__'}`;
  return deleteItem(STORES.ENTITY_CACHE, cacheKey);
};

export const queueEntitySyncOperation = async (payload) => {
  return addItem(STORES.ENTITY_QUEUE, {
    ...payload,
    created_at: payload.created_at || new Date().toISOString(),
  });
};

export const getEntitySyncQueue = async () => {
  return getAllItems(STORES.ENTITY_QUEUE);
};

export const updateEntitySyncQueueItem = async (id, payload) => {
  const current = await getItem(STORES.ENTITY_QUEUE, id);
  if (!current) return null;
  return putItem(STORES.ENTITY_QUEUE, { ...current, ...payload, id });
};

export const deleteEntitySyncQueueItem = async (id) => {
  return deleteItem(STORES.ENTITY_QUEUE, id);
};

// Funções para Tarefas offline
// Retorna o _offlineId gerado (chave autoIncrement) para vinculação de imagens
export const saveTarefaOffline = async (action, data) => {
  const item = {
    _action: action, // 'create' | 'update'
    ...data,
    _offlineTimestamp: new Date().toISOString(),
  };
  const generatedKey = await addItem(STORES.PENDING_TAREFAS, item);
  return generatedKey; // É o _offlineId (número autoIncrement)
};

export const getPendingTarefas = async (empresaId) => {
  const all = await getAllItems(STORES.PENDING_TAREFAS);
  return empresaId ? all.filter((t) => t.empresa_id === empresaId) : all;
};

export const deletePendingTarefa = async (offlineId) => {
  return deleteItem(STORES.PENDING_TAREFAS, offlineId);
};

/** D-PROD-319: regrava a tarefa guardada (o id do aparelho e as fotos já enviadas, para não repetir). */
export const putPendingTarefa = async (item) => putItem(STORES.PENDING_TAREFAS, item);

/**
 * As fotos guardadas da tarefa SEM os bytes (no SQLite o conteúdo volta como referência ao arquivo, com o tamanho):
 * para contar, listar e regravar campos. No IndexedDB é a leitura de sempre.
 */
export const getTarefaImagesOfflineSemArquivos = async (tarefaOfflineId) => {
  if (await noSQLite()) return lojaSQLite.lerPorIndice(DB_NAME, STORES.PENDING_TAREFA_IMAGES, 'tarefa_offline_id', tarefaOfflineId, { semArquivos: true });
  return getTarefaImagesOffline(tarefaOfflineId);
};

/** Todas as fotos guardadas SEM os bytes (ver `getTarefaImagesOfflineSemArquivos`). */
export const getAllPendingTarefaImagesSemArquivos = async () => {
  if (await noSQLite()) return lojaSQLite.lerTodos(DB_NAME, STORES.PENDING_TAREFA_IMAGES, { semArquivos: true });
  return getAllPendingTarefaImages();
};

/** Uma foto guardada, COM os bytes (para enviar). */
export const getTarefaImageOffline = async (imgId) => getItem(STORES.PENDING_TAREFA_IMAGES, imgId);

// Salva blob de imagem vinculado a uma tarefa offline
export const saveTarefaImageOffline = async (tarefaOfflineId, file) => {
  const buffer = await file.arrayBuffer();
  return addItem(STORES.PENDING_TAREFA_IMAGES, {
    tarefa_offline_id: tarefaOfflineId,
    name: file.name,
    type: file.type,
    buffer,
    _offlineTimestamp: new Date().toISOString(),
  });
};

export const getTarefaImagesOffline = async (tarefaOfflineId) => {
  return getItemsByIndex(STORES.PENDING_TAREFA_IMAGES, 'tarefa_offline_id', tarefaOfflineId);
};

export const deleteTarefaImageOffline = async (imgId) => {
  return deleteItem(STORES.PENDING_TAREFA_IMAGES, imgId);
};

/** D-PROD-324: regrava a foto guardada (o endereço já enviado, para não subir de novo). */
export const putTarefaImageOffline = async (registro) => putItem(STORES.PENDING_TAREFA_IMAGES, registro);

export const getAllPendingTarefaImages = async () => {
  return getAllItems(STORES.PENDING_TAREFA_IMAGES);
};

// Função para obter contagem de pendentes
export const getPendingCounts = async () => {
  const [pesagens, apartacoes, lotes, sanidade, updates, cachedApt, cachedLotes, cachedEmb, cachedDocs, entityQueue, tarefas] = await Promise.all([
    getAllItems(STORES.PENDING_PESAGENS),
    getAllItems(STORES.PENDING_APARTACOES),
    getAllItems(STORES.PENDING_LOTES),
    getAllItems(STORES.PENDING_SANIDADE),
    getAllItems(STORES.PENDING_UPDATES),
    getAllItems(STORES.APARTACOES),
    getAllItems(STORES.LOTES),
    getAllItems(STORES.EMBARQUES),
    getAllItems(STORES.DOCUMENTOS_EMBARQUE),
    getAllItems(STORES.ENTITY_QUEUE),
    getAllItems(STORES.PENDING_TAREFAS),
  ]);

  // Contar também entidades offline no cache
  const offlineApartacoes = cachedApt.filter(a => a._isOffline);
  const offlineLotes = cachedLotes.filter(l => l._isOffline);
  const offlineEmb = cachedEmb.filter(e => e._isOffline);
  const offlineDocs = cachedDocs.filter(d => d._isOffline);

  return {
    pesagens: pesagens.length,
    apartacoes: apartacoes.length + offlineApartacoes.length,
    lotes: lotes.length + offlineLotes.length,
    embarques: offlineEmb.length,
    documentos: offlineDocs.length,
    sanidade: sanidade.length,
    updates: updates.length,
    entity_queue: entityQueue.length,
    tarefas: tarefas.length,
    total: pesagens.length + apartacoes.length + lotes.length + sanidade.length + updates.length + offlineApartacoes.length + offlineLotes.length + offlineEmb.length + offlineDocs.length + entityQueue.length + tarefas.length,
  };
};

// Limpar todas as filas pendentes
export const clearAllPending = async () => {
  await Promise.all([
    clearStore(STORES.PENDING_PESAGENS),
    clearStore(STORES.PENDING_APARTACOES),
    clearStore(STORES.PENDING_LOTES),
    clearStore(STORES.PENDING_SANIDADE),
    clearStore(STORES.PENDING_UPDATES),
  ]);
};

export const STORES_NAMES = STORES;

export default {
  initDB,
  addItem,
  putItem,
  getItem,
  getAllItems,
  getItemsByIndex,
  deleteItem,
  clearStore,
  bulkPut,
  savePesagemOffline,
  getPendingPesagens,
  deletePendingPesagem,
  cachePesagens,
  getCachedPesagens,
  saveApartacaoOffline,
  getPendingApartacoes,
  deletePendingApartacao,
  cacheApartacoes,
  getCachedApartacoes,
  saveLoteOffline,
  getPendingLotes,
  deletePendingLote,
  cacheLotes,
  getCachedLotes,
  saveSanidadeOffline,
  getPendingSanidade,
  deletePendingSanidade,
  saveUpdateOffline,
  upsertPendingUpdate,
  getPendingUpdates,
  deletePendingUpdate,
  getPendingCounts,
  clearAllPending,
  getEntityCacheRecord,
  getEntityCacheItems,
  setEntityCacheItems,
  deleteEntityCacheRecord,
  queueEntitySyncOperation,
  getEntitySyncQueue,
  updateEntitySyncQueueItem,
  deleteEntitySyncQueueItem,
  STORES_NAMES,
};