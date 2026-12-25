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
 * Também no app (etapa 1c do SQLite): as respostas são cópia re-baixável do servidor e ficam no IndexedDB, dentro da
 * tela, sem passar pela ponte do app a cada leitura — como no TESTE 41. O banco é aberto na versão em que estiver: no
 * TESTE 43 a cerca o deixou na 1000 (ver `abrirNaVersaoQueEstiver`).
 */
import { abrirNaVersaoQueEstiver } from '@/lib/armazenamento/indexedDBNaVersaoQueEstiver';
import { criarLigacaoComBanco } from '@/lib/armazenamento/ligacaoComBanco';

const BANCO = 'maike_respostas_offline';
const LOJA = 'respostas';
const VERSAO = 1;
/** Teto de entradas por aparelho: as mais antigas saem primeiro. */
const LIMITE = 3000;

/** Cria a loja que falta (nunca apaga nada). @param {IDBDatabase} db */
const criarLojas = (db) => {
  if (!db.objectStoreNames.contains(LOJA)) {
    const loja = db.createObjectStore(LOJA, { keyPath: 'chave' });
    loja.createIndex('tenant', 'tenant', { unique: false });
    loja.createIndex('em', 'em', { unique: false });
  }
};

const ligacao = criarLigacaoComBanco(async () => {
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB) return null;
    return await abrirNaVersaoQueEstiver({ fabrica: indexedDB, nome: BANCO, versaoMinima: VERSAO, lojas: [LOJA], criarLojas });
  } catch {
    return null;
  }
});

const chaveDe = (tenant, caminho) => `${tenant}|${caminho}`;

/**
 * @template T
 * @param {'readonly'|'readwrite'} modo
 * @param {(loja: IDBObjectStore) => IDBRequest|void} operar
 * @returns {Promise<T|undefined>}
 */
const comLoja = async (modo, operar) => {
  try {
    return await ligacao.comTransacao(
      LOJA,
      modo,
      (tx) =>
        new Promise((resolve, reject) => {
          const pedido = operar(tx.objectStore(LOJA));
          tx.oncomplete = () => resolve(pedido ? pedido.result : undefined);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        }),
      () => undefined,
    );
  } catch {
    return undefined;
  }
};

/**
 * Guarda a resposta de uma leitura. Nunca lança.
 *
 * @param {string|null} tenant
 * @param {string} caminho
 * @param {unknown} corpo
 * @param {{marca?: string, formato?: number, pedido_em?: number, conferido_em?: number}} [extra] `pedido_em` (D-PROD-318): quando o pedido saiu;
 *   `conferido_em` (D-PROD-557): quando a lista foi conferida com o servidor pela última vez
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
 * @returns {Promise<{corpo: unknown, em: number, marca: string|null, formato: number|null, pedido_em: number|null, conferido_em: number|null}|undefined>}
 */
export const lerResposta = async (tenant, caminho) => {
  if (!tenant || !caminho) return undefined;
  const registro = /** @type {any} */ (await comLoja('readonly', (loja) => loja.get(chaveDe(tenant, caminho))));
  return registro
    ? { corpo: registro.corpo, em: registro.em, marca: registro.marca ?? null, formato: registro.formato ?? null, pedido_em: Number.isFinite(registro.pedido_em) ? registro.pedido_em : null, conferido_em: Number.isFinite(registro.conferido_em) ? registro.conferido_em : null }
    : undefined;
};

/** Parâmetros que dizem QUAL página da lista (não a primeira): com eles, nenhuma outra cópia serve. */
const PARAMETROS_DE_PAGINA = Object.freeze(['cursor', 'offset', 'page', 'pagina', 'skip']);

/**
 * A primeira página de uma lista, sem o tamanho: `{ caminho, limite }`, ou `null` quando o caminho não é a primeira
 * página de uma lista com `limit` (sem `limit`, ou pedindo outra página).
 * @param {string} caminho
 * @returns {{ base: string, limite: number } | null}
 */
const primeiraPaginaSemTamanho = (caminho) => {
  const i = caminho.indexOf('?');
  if (i < 0) return null;
  const params = new URLSearchParams(caminho.slice(i + 1));
  const limite = Number(params.get('limit'));
  if (!Number.isFinite(limite) || limite < 1) return null;
  if (PARAMETROS_DE_PAGINA.some((p) => params.has(p))) return null;
  params.delete('limit');
  /** @type {Array<[string, string]>} */
  const resto = [];
  params.forEach((valor, chave) => {
    resto.push([chave, valor]);
  });
  resto.sort(([a, va], [b, vb]) => (a === b ? va.localeCompare(vb) : a.localeCompare(b)));
  return { base: `${caminho.slice(0, i)}?${new URLSearchParams(resto).toString()}`, limite };
};

/**
 * D-PROD-428 — `true` quando `guardado` é a mesma lista que `pedido`, só com outro tamanho de página (`limit`).
 * @param {string} pedido @param {string} guardado
 */
export const mesmaListaComOutroTamanho = (pedido, guardado) => {
  const a = primeiraPaginaSemTamanho(pedido);
  const b = primeiraPaginaSemTamanho(guardado);
  return Boolean(a && b && a.base === b.base && a.limite !== b.limite);
};

/**
 * D-PROD-428 — sem a cópia exata, a mesma lista guardada com outro tamanho de página (a maior).
 *
 * A baixa dos dados guarda as listas com `limit=100`, e no celular as telas de cadastro e o Estoque pedem 200 por vez
 * (`CadastroListaChrome`): sem internet, a tela não achava a cópia e mostrava "Serviço de dados indisponível" — num
 * celular que nunca tinha aberto aquela tela com internet. Só vale para a PRIMEIRA página (sem `cursor`): o resto da
 * lista, se houver, só com internet, como antes. Quem chama usa isto só sem internet (lê as chaves, não as respostas).
 *
 * @param {string|null} tenant
 * @param {string} caminho
 */
export const lerRespostaDaMesmaLista = async (tenant, caminho) => {
  if (!tenant || !caminho || !primeiraPaginaSemTamanho(caminho)) return undefined;
  if (typeof IDBKeyRange === 'undefined') return undefined;
  const prefixo = chaveDe(tenant, caminho.slice(0, caminho.indexOf('?') + 1));
  const chaves = /** @type {string[]|undefined} */ (
    await comLoja('readonly', (loja) => loja.getAllKeys(IDBKeyRange.bound(prefixo, `${prefixo}￿`)))
  );
  const inicio = `${tenant}|`.length;
  let melhor = null;
  let maior = 0;
  for (const chave of chaves ?? []) {
    const guardado = String(chave).slice(inicio);
    if (!mesmaListaComOutroTamanho(caminho, guardado)) continue;
    const limite = /** @type {{ limite: number }} */ (primeiraPaginaSemTamanho(guardado)).limite;
    if (limite > maior) {
      maior = limite;
      melhor = guardado;
    }
  }
  return melhor ? lerResposta(tenant, melhor) : undefined;
};

/**
 * Caminhos guardados do tenant (para atualizar tudo de uma vez).
 *
 * @param {string|null} tenant
 * @returns {Promise<string[]>}
 */
export const listarCaminhosGuardados = async (tenant) => {
  if (!tenant) return [];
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
  await comLoja('readwrite', (loja) => loja.delete(chaveDe(tenant, caminho)));
};

/**
 * D-PROD-881: tira a marca da sincronização incremental e deixa o corpo. A próxima leitura baixa a lista inteira; sem internet,
 * a cópia continua servindo. Nunca lança. @param {string|null} tenant @param {string} caminho
 */
export const esquecerMarca = async (tenant, caminho) => {
  if (!tenant || !caminho) return;
  await comLoja('readwrite', (loja) => {
    const atual = loja.get(chaveDe(tenant, caminho));
    atual.onsuccess = () => { if (atual.result?.marca) loja.put({ ...atual.result, marca: null }); };
    return atual;
  });
};

/** Apaga as respostas do tenant (logout). Nunca lança. */
export const esquecerRespostasDoTenant = async (tenant) => {
  if (!tenant) return;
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
