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
 * ficam no SQLite. Etapa 1b: na tabela própria `respostas` (ver
 * `lib/armazenamento/respostasNoSQLite.js`), com a cópia mais usada na memória.
 * O site, os testes e o APK antigo continuam no IndexedDB.
 */
import { usaSQLite } from '@/lib/armazenamento/plataforma';
import { armazenamentoPronto } from '@/lib/armazenamento/armazenamentoPronto';
import { criarMemoriaComGravacaoPorTras } from '@/lib/armazenamento/memoriaComGravacaoPorTras';
import {
  apagarRespostaNoSQLite,
  apagarRespostasDoTenantNoSQLite,
  caminhosGuardadosNoSQLite,
  gravarRespostaNoSQLite,
  lerRespostaNoSQLite,
  pedidoGuardadoNoSQLite,
  podarRespostasNoSQLite,
} from '@/lib/armazenamento/respostasNoSQLite';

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

/** Fica a do pedido mais recente (D-PROD-343): `true` = o novo substitui o atual. */
const novoVence = (/** @type {any} */ atual, /** @type {any} */ novo) => {
  const pedidoNovo = Number(novo?.pedido_em);
  if (!Number.isFinite(pedidoNovo)) return true;
  const pedidoAtual = Number(atual?.pedido_em);
  return !(Number.isFinite(pedidoAtual) && pedidoAtual > pedidoNovo);
};

/**
 * SQLite no app — memória das cópias (TESTE 42: o mapa abria devagar e "piscava").
 *
 * Toda leitura do servidor lê a cópia antes de ir à rede, e a cópia de uma lista grande (pastos com o desenho) tem
 * vários MB. Por isso:
 *  - a última cópia de cada caminho fica na MEMÓRIA (as mais usadas, até `NA_MEMORIA`): a tela lê dali, na hora;
 *  - gravar a cópia atualiza a memória na hora e grava no SQLite POR TRÁS, na vez baixa do banco; várias gravações do
 *    mesmo caminho antes da vez dela viram UMA (a mais nova);
 *  - a regra da D-PROD-343 (fica a do pedido mais recente) vale na memória e de novo no SQLite (um comando que
 *    compara as colunas, sem ler o corpo guardado).
 * Ver `criarMemoriaComGravacaoPorTras`.
 *
 * Saída da conta (achado 3.1 da revisão): cada tenant tem uma ÉPOCA; esquecer o tenant passa para a próxima época, e
 * a gravação por trás confere a época no MESMO trabalho do banco, logo antes de escrever. Uma gravação que esperava
 * a vez baixa não volta depois do "apagar tudo do tenant" (que vai na vez alta e passava na frente).
 *
 * O corpo devolvido é o MESMO objeto para todas as telas (não é cópia, como era no IndexedDB): é SÓ LEITURA — quem
 * precisa mudar a lista faz uma cópia antes. Não é congelado: é o mesmo objeto que a leitura da rede devolve a quem
 * pediu (`nativeRequest`), e congelá-lo quebraria quem só ordena a própria lista; na revisão não se achou ninguém que
 * mude o corpo recebido.
 */
const NA_MEMORIA = 150;
/** @type {Map<string, number>} tenant → época */
const epocas = new Map();
const epocaDe = (/** @type {string} */ tenant) => epocas.get(tenant) ?? 0;

const copias = criarMemoriaComGravacaoPorTras({
  limite: NA_MEMORIA,
  nome: 'respostas guardadas',
  gravar: async (_chave, /** @type {any} */ registro, aindaVale, /** @type {{epoca: number}|undefined} */ contexto) => {
    const escreveu = await gravarRespostaNoSQLite(registro, () => aindaVale() && epocaDe(registro.tenant) === (contexto?.epoca ?? 0));
    if (escreveu) await podarSePreciso();
  },
});

/** Só para teste: espera as gravações por trás terminarem. */
export const esperarGravacoesPorTras = () => copias.esperar();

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
    const naMemoria = copias.ler(novo.chave);
    if (naMemoria && !novoVence(naMemoria, novo)) return;
    // Sem cópia na memória (o app acabou de abrir): confere a hora do pedido guardada no banco — só a coluna, sem o
    // corpo —, para a memória nunca ficar com uma resposta mais velha que a do banco.
    if (!naMemoria && Number.isFinite(Number(extra?.pedido_em))) {
      const pedidoGuardado = await semLancar(() => pedidoGuardadoNoSQLite(tenant, caminho), null);
      const naMemoriaAgora = copias.ler(novo.chave);
      if (naMemoriaAgora ? !novoVence(naMemoriaAgora, novo) : !novoVence({ pedido_em: pedidoGuardado }, novo)) return;
    }
    copias.agendar(novo.chave, novo, { epoca: epocaDe(tenant) });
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
    registro = copias.ler(chave);
    if (!registro) {
      const doBanco = await semLancar(() => lerRespostaNoSQLite(tenant, caminho), undefined);
      // Uma gravação pode ter chegado enquanto a leitura esperava: a da memória é a mais nova.
      if (doBanco) registro = copias.lembrarDoBanco(chave, doBanco);
      else registro = copias.ler(chave);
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
    const caminhos = new Set(await semLancar(() => caminhosGuardadosNoSQLite(tenant), /** @type {string[]} */ ([])));
    for (const r of copias.pendentes()) if (/** @type {any} */ (r).tenant === tenant) caminhos.add(/** @type {any} */ (r).caminho);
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
    copias.esquecer(chaveDe(tenant, caminho));
    await semLancar(() => apagarRespostaNoSQLite(tenant, caminho), undefined);
    return;
  }
  await comLoja('readwrite', (loja) => loja.delete(chaveDe(tenant, caminho)));
};

/** Apaga as respostas do tenant (logout). Nunca lança. */
export const esquecerRespostasDoTenant = async (tenant) => {
  if (!tenant) return;
  if (await noSQLite()) {
    // Próxima época primeiro: a gravação por trás deste tenant que ainda não escreveu não escreve mais.
    epocas.set(tenant, epocaDe(tenant) + 1);
    copias.esquecerSe((/** @type {any} */ r) => r?.tenant === tenant);
    await semLancar(() => apagarRespostasDoTenantNoSQLite(tenant), undefined);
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
    // A memória fica como está: o que ela tem continua certo (só deixou de estar guardado no banco).
    await semLancar(() => podarRespostasNoSQLite(LIMITE), /** @type {string[]} */ ([]));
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
