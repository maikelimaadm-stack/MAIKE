/**
 * Fila de envio do motor de sincronização (D-PROD-295) — onde os registros
 * feitos sem internet esperam para ir ao servidor.
 *
 * Só armazenamento: nenhuma regra de envio mora aqui. O motor fala com esta
 * porta, e o teste troca o IndexedDB por memória.
 *
 * A fila é DURÁVEL: sobrevive a fechar o app, reiniciar o celular e sair da
 * conta. Nada é apagado daqui sem pedido explícito do motor (item enviado e já
 * sem ninguém que dependa do resultado dele, ou descarte pedido pela pessoa).
 *
 * IndexedDB próprio (`maike_fila_envio`), separado do cache de leituras e da
 * fila antiga de entidades: mudar um não obriga a migrar o outro.
 *
 * SQLite no app (etapa 1): no app com os plugins novos a mesma porta guarda no
 * SQLite (`criarFilaSQLite`, mesmas chaves). O site, os testes e o APK antigo
 * continuam no IndexedDB.
 *
 * Etapa 1b (TESTE 42: a fila era lida inteira, com fotos e áudios, muitas vezes por minuto):
 *  - `listarResumo()`: os itens SEM o payload — para contar, mostrar e decidir a ordem. O item do resumo leva a
 *    marca `SEM_PAYLOAD` e a porta recusa gravá-lo (apagaria o payload);
 *  - `listar({semArquivos, tipo, semEnviados})` e `ler(id, {semArquivos})`: com `semArquivos`, foto e áudio do
 *    payload ficam como `ArquivoGuardado` (tipo e tamanho, sem os bytes); gravar de volta mantém o mesmo arquivo;
 *  - no SQLite a fila tem tabela própria (`fila_envio`), e cada um desses pedidos é resolvido no banco.
 * No IndexedDB a superfície é a mesma: o Blob guardado lá não traz os bytes até alguém lê-los, então `semArquivos`
 * não muda nada, e o resumo é a lista sem o payload.
 */
import { usaSQLite } from '../../armazenamento/plataforma.js';
import { armazenamentoPronto } from '../../armazenamento/armazenamentoPronto.js';
import { criarLigacaoComBanco } from '../../armazenamento/ligacaoComBanco.js';
import { SEM_PAYLOAD, criarFilaNoSQLite } from '../../armazenamento/filaNoSQLite.js';

export { SEM_PAYLOAD };

const BANCO = 'maike_fila_envio';
const LOJA = 'itens';

/**
 * Cópia de um valor guardado na fila: o que o JSON guardaria (datas viram texto, `undefined` some), mas Blob, File,
 * bytes e qualquer objeto que não seja um objeto simples seguem como estão (a foto e o áudio do payload).
 * @param {unknown} valor
 */
export const copiaComoNaFila = (valor) => {
  /** @type {unknown[]} */
  const guardados = [];
  const marca = `\u0000fila-binario-${Math.random().toString(36).slice(2)}`;
  const texto = JSON.stringify(valor, function trocar(chave) {
    const v = /** @type {any} */ (this)[chave];
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null && !(v instanceof Date)) {
        guardados.push(v);
        return { [marca]: guardados.length - 1 };
      }
    }
    return v instanceof Date ? v.toJSON() : v;
  });
  if (texto === undefined) return undefined;
  if (!guardados.length) return JSON.parse(texto);
  return JSON.parse(texto, (_chave, v) =>
    v !== null && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, marca) ? guardados[v[marca]] : v,
  );
};
const VERSAO_DO_BANCO = 1;

/**
 * @typedef {'pendente'|'enviado'|'atencao'} EstadoDoItem
 *
 * @typedef {{
 *   id: string,
 *   formato: number,
 *   tipo: string,
 *   versao: number,
 *   cliente_id: string,
 *   usuario_id: string|null,
 *   empresa_id: string|null,
 *   payload?: unknown,
 *   recursos: string[],
 *   referencias: string[],
 *   rotulo: string,
 *   criado_em: string,
 *   sequencia?: number,
 *   estado: EstadoDoItem,
 *   tentado?: boolean,
 *   tentado_em?: string|null,
 *   revisao?: number,
 *   tentativas: number,
 *   proxima_tentativa_em: number,
 *   ultimo_erro: null | {codigo: string, mensagem: string, em: string, falha?: 'rede'|'sessao'},
 *   resultado?: unknown,
 *   progresso?: Record<string, any>,
 *   enviado_em?: string|null,
 *   direto_ate?: number,
 *   reserva_de?: number,
 * }} ItemDaFila
 *
 * @typedef {{semArquivos?: boolean, tipo?: string, semEnviados?: boolean}} OpcoesDeListar
 *   `semArquivos`: foto/áudio do payload sem os bytes; `tipo`: só deste tipo; `semEnviados`: sem os confirmados
 *
 * @typedef {{
 *   listar: (opcoes?: OpcoesDeListar) => Promise<ItemDaFila[]>,
 *   listarResumo: () => Promise<ItemDaFila[]>,
 *   contar: (clienteId: string) => Promise<ContagemDaFila>,
 *   idsComDataUrl: () => Promise<string[]>,
 *   ler: (id: string, opcoes?: {semArquivos?: boolean}) => Promise<ItemDaFila|undefined>,
 *   gravar: (item: ItemDaFila) => Promise<void>,
 *   remover: (id: string) => Promise<void>,
 * }} PortaDaFila
 *
 * @typedef {{pendente: number, atencao: number, pendentesComReserva: ItemDaFila[]}} ContagemDaFila
 *   os números do cliente (só contagem) e os pendentes que podem estar reservados pelo envio direto (o motor confere)
 */

/** O item sem o payload, marcado como resumo. @param {ItemDaFila} item @returns {ItemDaFila} */
const comoResumo = (item) => {
  const { payload: _payload, ...resto } = item;
  return /** @type {ItemDaFila} */ ({ ...resto, [SEM_PAYLOAD]: true });
};

/** Filtro de `listar` (tipo e "sem os enviados") para quem filtra em memória. @param {OpcoesDeListar} [opcoes] */
const filtroDeListar = (opcoes = {}) => (/** @type {ItemDaFila} */ i) =>
  (opcoes.tipo === undefined || i.tipo === opcoes.tipo) && (!opcoes.semEnviados || i.estado !== 'enviado');

/**
 * `contar` e `idsComDataUrl` para quem tem os itens na memória (IndexedDB e a fila de teste): sem ponte, a conta é feita
 * sobre a lista. @param {() => Promise<ItemDaFila[]>} todos
 */
const contasEmMemoria = (todos) => ({
  contar: async (/** @type {string} */ clienteId) => {
    const doCliente = (await todos()).filter((i) => i.cliente_id === clienteId);
    const pendentes = doCliente.filter((i) => i.estado === 'pendente');
    return {
      pendente: pendentes.length,
      atencao: doCliente.filter((i) => i.estado === 'atencao').length,
      pendentesComReserva: pendentes.filter((i) => i.direto_ate !== undefined).map(comoResumo),
    };
  },
  idsComDataUrl: async () =>
    (await todos())
      .filter((i) => i.estado !== 'enviado' && /"data:/.test(JSON.stringify(i.payload ?? null) ?? ''))
      .map((i) => String(i.id)),
});

const recusarResumo = (/** @type {any} */ item) => {
  if (item?.[SEM_PAYLOAD]) throw new Error('item da fila sem o payload (veio do resumo): não pode ser gravado');
};

const ligacao = criarLigacaoComBanco(
  () =>
    new Promise((resolve) => {
      try {
        if (typeof indexedDB === 'undefined' || !indexedDB) {
          resolve(null);
          return;
        }
        const pedido = indexedDB.open(BANCO, VERSAO_DO_BANCO);
        pedido.onupgradeneeded = () => {
          const db = pedido.result;
          if (!db.objectStoreNames.contains(LOJA)) {
            const loja = db.createObjectStore(LOJA, { keyPath: 'id' });
            loja.createIndex('cliente_id', 'cliente_id', { unique: false });
          }
        };
        pedido.onsuccess = () => resolve(pedido.result);
        pedido.onerror = () => resolve(null);
        pedido.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }),
);

/**
 * Uma operação numa transação. Ao contrário do cache de leituras, a fila NÃO
 * engole erro de gravação: perder um registro em silêncio é exatamente o que
 * ela existe para impedir. Quem grava fica sabendo.
 *
 * @template T
 * @param {'readonly'|'readwrite'} modo
 * @param {(loja: IDBObjectStore) => IDBRequest} operar
 * @returns {Promise<T>}
 */
const naLoja = (modo, operar) =>
  ligacao.comTransacao(
    LOJA,
    modo,
    (tx) =>
      new Promise((resolve, reject) => {
        const pedido = operar(tx.objectStore(LOJA));
        tx.oncomplete = () => resolve(/** @type {T} */ (pedido.result));
        tx.onerror = () => reject(tx.error ?? pedido.error ?? new Error('falha na fila de envio'));
        tx.onabort = () => reject(tx.error ?? new Error('fila de envio abortada'));
      }),
    /** @returns {T} */ () => {
      throw new Error('fila de envio indisponível neste aparelho');
    },
  );

/** A fila durável existe neste aparelho? */
export const filaDeEnvioDisponivel = () => usaSQLite() || (typeof indexedDB !== 'undefined' && indexedDB !== null);

/** @returns {PortaDaFila} */
export const criarFilaIndexedDB = () => {
  const todos = async () => {
    const itens = await naLoja('readonly', (loja) => loja.getAll());
    return Array.isArray(itens) ? /** @type {ItemDaFila[]} */ (itens) : [];
  };
  return {
    listar: async (opcoes) => (await todos()).filter(filtroDeListar(opcoes)),
    listarResumo: async () => (await todos()).map(comoResumo),
    ...contasEmMemoria(todos),
    ler: (id) => naLoja('readonly', (loja) => loja.get(id)),
    gravar: async (item) => {
      recusarResumo(item);
      await naLoja('readwrite', (loja) => loja.put(item));
    },
    remover: async (id) => {
      await naLoja('readwrite', (loja) => loja.delete(id));
    },
  };
};

/**
 * A mesma porta sobre o SQLite (mesmos métodos e semântica: `listar` na ordem
 * das chaves, como o IndexedDB; `ler` devolve undefined quando não há; erro de
 * gravação chega a quem gravou). Ver `lib/armazenamento/filaNoSQLite.js`.
 *
 * @returns {PortaDaFila}
 */
export const criarFilaSQLite = () => /** @type {PortaDaFila} */ (criarFilaNoSQLite());

/**
 * A fila do SQLite com as LEITURAS LEVES na memória do app.
 *
 * Por quê: o SQLite fica fora da tela (cada pedido atravessa a ponte nativa), e a fila é consultada o tempo todo — cada
 * camada do mapa pergunta o que espera envio ao abrir. Com um pedido por consulta, o mapa esperava o banco e as
 * camadas chegavam uma de cada vez. Aqui a fila leve (sem os bytes de foto e áudio) é lida UMA vez e fica na memória;
 * quem só lê (`listarResumo`, `contar`, `listar`/`ler` com `semArquivos`) é atendido dali, na hora.
 *
 * O SQLite continua sendo o lugar da fila: toda gravação e remoção vai primeiro ao banco e só depois acerta a
 * memória (com o item relido do banco, leve). Ler completo (com os bytes, para ENVIAR) vai sempre ao banco. No app
 * há uma tela só escrevendo na fila (uma WebView), então a memória não fica para trás; no site (várias abas) a fila
 * é a do IndexedDB, sem esta memória.
 *
 * @param {PortaDaFila} porta a fila no SQLite
 * @returns {PortaDaFila}
 */
export const comLeiturasNaMemoria = (porta) => {
  /** @type {Promise<Map<string, ItemDaFila>>|null} */
  let carregando = null;
  const memoria = () => {
    if (!carregando) {
      carregando = porta.listar({ semArquivos: true }).then(
        (itens) => new Map(itens.map((i) => [String(i.id), i])),
        (erro) => {
          carregando = null;
          throw erro;
        },
      );
    }
    return carregando;
  };
  const copia = (/** @type {any} */ v) => (v === undefined ? v : copiaComoNaFila(v));
  const ordenados = async () =>
    [...(await memoria()).values()].sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
  /** Depois de mexer no banco: a memória fica com o que o banco tem agora para este item. */
  const acertar = async (/** @type {string} */ id) => {
    if (!carregando) return;
    try {
      const mapa = await carregando;
      const atual = await porta.ler(id, { semArquivos: true });
      if (atual) mapa.set(id, atual);
      else mapa.delete(id);
    } catch {
      // não deu para acertar: a próxima leitura recarrega do banco
      carregando = null;
    }
  };
  return {
    listar: async (opcoes = {}) => (opcoes.semArquivos ? (await ordenados()).filter(filtroDeListar(opcoes)).map(copia) : porta.listar(opcoes)),
    listarResumo: async () => (await ordenados()).map((i) => comoResumo(copia(i))),
    contar: contasEmMemoria(ordenados).contar,
    idsComDataUrl: () => porta.idsComDataUrl(),
    ler: async (id, opcoes = {}) => (opcoes.semArquivos ? copia((await memoria()).get(String(id))) : porta.ler(id, opcoes)),
    gravar: async (item) => {
      recusarResumo(item);
      await porta.gravar(item);
      await acertar(String(item.id));
    },
    remover: async (id) => {
      await porta.remover(id);
      await acertar(String(id));
    },
  };
};

/**
 * Porta do app que tem SQLite: espera a migração terminar e usa o SQLite; se
 * nesta abertura o SQLite não ficou pronto, usa o IndexedDB (nada se perde).
 *
 * @returns {PortaDaFila}
 */
export const criarFilaDoAparelho = () => {
  const sqlite = comLeiturasNaMemoria(criarFilaSQLite());
  const idb = criarFilaIndexedDB();
  const porta = async () => ((await armazenamentoPronto()) === 'sqlite' ? sqlite : idb);
  return {
    listar: async (opcoes) => (await porta()).listar(opcoes),
    listarResumo: async () => (await porta()).listarResumo(),
    contar: async (clienteId) => (await porta()).contar(clienteId),
    idsComDataUrl: async () => (await porta()).idsComDataUrl(),
    ler: async (id, opcoes) => (await porta()).ler(id, opcoes),
    gravar: async (item) => (await porta()).gravar(item),
    remover: async (id) => (await porta()).remover(id),
  };
};

/**
 * Fila em memória, para teste (e como reserva quando o aparelho não tem
 * IndexedDB — aí o motor recusa guardar e só envia com internet).
 *
 * @returns {PortaDaFila}
 */
export const criarFilaEmMemoria = () => {
  /** @type {Map<string, ItemDaFila>} */
  const itens = new Map();
  // Cópia como a do JSON, mas foto e áudio (Blob, bytes) seguem como estão, como no IndexedDB.
  const copia = (/** @type {any} */ v) => (v === undefined ? v : copiaComoNaFila(v));
  const ordenados = () => [...itens.values()].sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
  return {
    listar: async (opcoes) => ordenados().filter(filtroDeListar(opcoes)).map(copia),
    listarResumo: async () => ordenados().map((i) => comoResumo(copia(i))),
    ...contasEmMemoria(async () => ordenados()),
    ler: async (id) => copia(itens.get(id)),
    gravar: async (item) => {
      recusarResumo(item);
      itens.set(item.id, copia(item));
    },
    remover: async (id) => {
      itens.delete(id);
    },
  };
};
