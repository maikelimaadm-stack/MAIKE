/**
 * SQLite no app — etapa 1: transforma o registro em texto (JSON) para a coluna `dados`, e de volta.
 *
 * O IndexedDB guardava o objeto "como era" (cópia estruturada). Para o SQLite devolver a mesma coisa:
 * - Blob, File, ArrayBuffer e Uint8Array (e demais vetores de bytes) viram ARQUIVO na pasta do app;
 *   no JSON fica `{"__arquivo__": caminho, tipo, nome, tamanho, forma}`. Ao ler, volta Blob (com o
 *   tipo), File (com o nome) ou ArrayBuffer, como era.
 * - Date vira `{"__data__": iso}`.
 * - undefined dentro de objeto some (ler o campo dá undefined do mesmo jeito); dentro de lista vira
 *   marca, para a lista não mudar de tamanho nem virar null.
 * - NaN/Infinity, BigInt, Map e Set ganham marca própria (o JSON puro os perderia).
 * - Objeto do próprio app que por acaso tenha um campo com o nome de uma marca é embrulhado, para não
 *   ser confundido com ela.
 * Função, símbolo e referência circular são recusados, como o IndexedDB recusa.
 */

const MARCAS = ['__arquivo__', '__data__', '__numero__', '__indefinido__', '__bigint__', '__mapa__', '__conjunto__', '__objeto__'];

const VETORES = [
  'Int8Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'Int16Array',
  'Uint16Array',
  'Int32Array',
  'Uint32Array',
  'Float32Array',
  'Float64Array',
  'BigInt64Array',
  'BigUint64Array',
];

const recusa = (/** @type {string} */ motivo) => {
  const erro = new Error(`não dá para guardar: ${motivo}`);
  erro.name = 'DataCloneError';
  return erro;
};

const etiqueta = (/** @type {unknown} */ v) => Object.prototype.toString.call(v).slice(8, -1);

const eBlob = (/** @type {any} */ v) =>
  v !== null && typeof v === 'object' && (etiqueta(v) === 'Blob' || etiqueta(v) === 'File') && typeof v.size === 'number';

/** Bytes de um Blob (com reserva para navegador sem `arrayBuffer`). @param {Blob} blob */
const bytesDoBlob = async (blob) => {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(new Uint8Array(/** @type {ArrayBuffer} */ (leitor.result)));
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsArrayBuffer(blob);
  });
};

/**
 * @typedef {{caminho: string, tipo: string|null, tamanho: number}} ArquivoGravado
 * @typedef {(bytes: Uint8Array) => Promise<string>} GravarArquivo
 * @typedef {(caminho: string) => Promise<Uint8Array>} LerArquivo
 */

/**
 * Registro → texto JSON. Grava os arquivos pelo caminho e devolve a lista deles (para o banco
 * saber quais apagar quando o registro sair).
 *
 * @param {unknown} valor
 * @param {GravarArquivo} gravarArquivo
 * @returns {Promise<{json: string, arquivos: ArquivoGravado[]}>}
 */
export const serializar = async (valor, gravarArquivo) => {
  /** @type {ArquivoGravado[]} */
  const arquivos = [];
  /** @type {Set<object>} */
  const caminhoAtual = new Set();

  /** @param {Uint8Array} bytes @param {string|null} tipo */
  const guardarBytes = async (bytes, tipo) => {
    const caminho = await gravarArquivo(bytes);
    arquivos.push({ caminho, tipo, tamanho: bytes.byteLength });
    return caminho;
  };

  /** @param {any} v @returns {Promise<any>} */
  const codificar = async (v) => {
    if (v === null) return null;
    const tipo = typeof v;
    if (tipo === 'string' || tipo === 'boolean') return v;
    if (tipo === 'number') {
      if (Number.isFinite(v)) return v;
      return { __numero__: Number.isNaN(v) ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity' };
    }
    if (tipo === 'undefined') return { __indefinido__: 1 };
    if (tipo === 'bigint') return { __bigint__: String(v) };
    if (tipo === 'function' || tipo === 'symbol') throw recusa(tipo);

    if (caminhoAtual.has(v)) throw recusa('referência circular');
    caminhoAtual.add(v);
    try {
      if (v instanceof Date || etiqueta(v) === 'Date') {
        const ms = v.getTime();
        return { __data__: Number.isNaN(ms) ? null : v.toISOString() };
      }
      if (eBlob(v)) {
        const bytes = await bytesDoBlob(v);
        const eArquivo = etiqueta(v) === 'File';
        const caminho = await guardarBytes(bytes, v.type || null);
        return {
          __arquivo__: caminho,
          forma: eArquivo ? 'File' : 'Blob',
          tipo: v.type || '',
          nome: eArquivo ? v.name : null,
          tamanho: bytes.byteLength,
          ...(eArquivo && Number.isFinite(v.lastModified) ? { modificado_em: v.lastModified } : {}),
        };
      }
      if (etiqueta(v) === 'ArrayBuffer') {
        const bytes = new Uint8Array(v.slice(0));
        const caminho = await guardarBytes(bytes, null);
        return { __arquivo__: caminho, forma: 'ArrayBuffer', tipo: '', nome: null, tamanho: bytes.byteLength };
      }
      if (ArrayBuffer.isView(v)) {
        const forma = etiqueta(v);
        const bytes = new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
        const caminho = await guardarBytes(bytes, null);
        return { __arquivo__: caminho, forma, tipo: '', nome: null, tamanho: bytes.byteLength };
      }
      if (Array.isArray(v)) {
        const lista = [];
        for (let i = 0; i < v.length; i += 1) lista.push(await codificar(v[i]));
        return lista;
      }
      if (v instanceof Map || etiqueta(v) === 'Map') {
        const pares = [];
        for (const [k, x] of v) pares.push([await codificar(k), await codificar(x)]);
        return { __mapa__: pares };
      }
      if (v instanceof Set || etiqueta(v) === 'Set') {
        const itens = [];
        for (const x of v) itens.push(await codificar(x));
        return { __conjunto__: itens };
      }
      /** @type {Record<string, any>} */
      const objeto = {};
      let temMarca = false;
      for (const chave of Object.keys(v)) {
        const x = v[chave];
        if (x === undefined) continue;
        if (MARCAS.includes(chave)) temMarca = true;
        objeto[chave] = await codificar(x);
      }
      return temMarca ? { __objeto__: objeto } : objeto;
    } finally {
      caminhoAtual.delete(v);
    }
  };

  const codificado = await codificar(valor);
  return { json: JSON.stringify(codificado), arquivos };
};

/** @param {Uint8Array} bytes @param {any} marca */
const reconstruirBytes = (bytes, marca) => {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const forma = String(marca.forma || 'Blob');
  if (forma === 'File') {
    const opcoes = /** @type {FilePropertyBag} */ ({ type: marca.tipo || '' });
    if (Number.isFinite(marca.modificado_em)) opcoes.lastModified = marca.modificado_em;
    if (typeof File === 'function') return new File([buffer], marca.nome ?? '', opcoes);
    return new Blob([buffer], { type: marca.tipo || '' });
  }
  if (forma === 'Blob') return new Blob([buffer], { type: marca.tipo || '' });
  if (forma === 'ArrayBuffer') return buffer;
  if (forma === 'DataView') return new DataView(buffer);
  if (VETORES.includes(forma)) {
    const Construtor = /** @type {any} */ (globalThis)[forma];
    if (typeof Construtor === 'function') return new Construtor(buffer);
  }
  return buffer;
};

/**
 * Texto JSON → registro, lendo os arquivos de volta.
 *
 * @param {string} json
 * @param {LerArquivo} lerArquivo
 * @returns {Promise<any>}
 */
export const desserializar = async (json, lerArquivo) => {
  /** @param {any} v @returns {Promise<any>} */
  const decodificar = async (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) {
      const lista = [];
      for (const x of v) lista.push(await decodificar(x));
      return lista;
    }
    if (Object.prototype.hasOwnProperty.call(v, '__objeto__')) {
      /** @type {Record<string, any>} */
      const objeto = {};
      for (const chave of Object.keys(v.__objeto__)) objeto[chave] = await decodificar(v.__objeto__[chave]);
      return objeto;
    }
    if (Object.prototype.hasOwnProperty.call(v, '__arquivo__')) {
      return reconstruirBytes(await lerArquivo(v.__arquivo__), v);
    }
    if (Object.prototype.hasOwnProperty.call(v, '__data__')) return new Date(v.__data__ === null ? NaN : v.__data__);
    if (Object.prototype.hasOwnProperty.call(v, '__indefinido__')) return undefined;
    if (Object.prototype.hasOwnProperty.call(v, '__numero__')) return Number(v.__numero__);
    if (Object.prototype.hasOwnProperty.call(v, '__bigint__')) return BigInt(v.__bigint__);
    if (Object.prototype.hasOwnProperty.call(v, '__mapa__')) {
      const mapa = new Map();
      for (const [k, x] of v.__mapa__) mapa.set(await decodificar(k), await decodificar(x));
      return mapa;
    }
    if (Object.prototype.hasOwnProperty.call(v, '__conjunto__')) {
      const conjunto = new Set();
      for (const x of v.__conjunto__) conjunto.add(await decodificar(x));
      return conjunto;
    }
    /** @type {Record<string, any>} */
    const objeto = {};
    for (const chave of Object.keys(v)) objeto[chave] = await decodificar(v[chave]);
    return objeto;
  };
  return decodificar(JSON.parse(json));
};
