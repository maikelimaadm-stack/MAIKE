/**
 * SQLite no app: transforma o registro em texto (JSON) para o banco, e de volta.
 *
 * O IndexedDB guardava o objeto "como era" (cópia estruturada). Para o SQLite devolver a mesma coisa:
 * - Blob, File, ArrayBuffer e Uint8Array (e demais vetores de bytes) viram ARQUIVO na pasta do app;
 *   no JSON fica `{"__arquivo__": caminho, forma, tipo, nome, tamanho}`. Ao ler, volta Blob (com o
 *   tipo), File (com o nome) ou ArrayBuffer, como era.
 * - Date vira `{"__data__": iso}`.
 * - undefined dentro de objeto some (ler o campo dá undefined do mesmo jeito); dentro de lista vira
 *   marca, para a lista não mudar de tamanho nem virar null.
 * - NaN/Infinity, BigInt, Map e Set ganham marca própria (o JSON puro os perderia).
 * - Objeto do próprio app que por acaso tenha um campo com o nome de uma marca é embrulhado, para não
 *   ser confundido com ela.
 * Função, símbolo e referência circular são recusados, como o IndexedDB recusa.
 *
 * Etapa 1b (TESTE 42: a tela travava): as duas pontas são SÍNCRONAS. Antes cada nó do registro custava um `await`
 * (uma lista de pastos com o desenho tem centenas de milhares de nós); agora é um `JSON.stringify` com troca de
 * valores e um `JSON.parse`. Os bytes dos arquivos não passam pela recursão: a serialização só ANOTA cada arquivo
 * (com o caminho já escolhido) e quem grava escreve os arquivos depois; a leitura só busca arquivo quando o texto tem
 * a marca de arquivo. O formato das marcas é o mesmo de antes (o que já está gravado no celular continua valendo).
 *
 * Leitura "sem arquivos": a marca do arquivo volta como `ArquivoGuardado` (caminho, tipo, nome e tamanho, sem os
 * bytes). Gravar de volta um registro com ele mantém o MESMO arquivo, sem ler nem escrever os bytes de novo.
 */
import { eBlob, etiqueta } from '../arquivos/conteudoBinario.js';
import { t } from '@/lib/i18n';

const MARCAS = new Set(['__arquivo__', '__data__', '__numero__', '__indefinido__', '__bigint__', '__mapa__', '__conjunto__', '__objeto__']);
/** Alguma marca no texto? (Sem nenhuma, o `JSON.parse` já é o registro.) */
const TEM_MARCA = /"__(?:arquivo|data|numero|indefinido|bigint|mapa|conjunto|objeto)__"/;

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

/**
 * Um arquivo já guardado no aparelho, lido "sem arquivos": diz onde está, o tipo, o nome e o tamanho, sem os bytes.
 * Tem `size`/`type`/`name` (como o Blob) e `byteLength` (como o ArrayBuffer) para quem só quer contar ou mostrar.
 * Só a leitura do SQLite cria este objeto; gravá-lo de volta no MESMO registro mantém o arquivo.
 *
 * Os campos não aparecem ao percorrer o objeto (como num Blob, `Object.entries` não mostra nada): quem lista o
 * conteúdo de um registro para a pessoa (o "Ver detalhes" da fila) não mostra "Caminho: maike-arquivos/…".
 */
export class ArquivoGuardado {
  /** @param {Record<string, any>} marca a marca `{__arquivo__, forma, tipo, nome, tamanho, modificado_em?}` */
  constructor(marca) {
    /** @type {string} */ this.caminho = '';
    /** @type {string} */ this.forma = '';
    /** @type {string} */ this.tipo = '';
    /** @type {string|null} */ this.nome = null;
    /** @type {number} */ this.tamanho = 0;
    /** @type {number|undefined} */ this.modificado_em = undefined;
    const campos = {
      caminho: String(marca.__arquivo__),
      forma: String(marca.forma || 'Blob'),
      tipo: typeof marca.tipo === 'string' ? marca.tipo : '',
      nome: marca.nome ?? null,
      tamanho: Number(marca.tamanho) || 0,
      modificado_em: Number.isFinite(marca.modificado_em) ? marca.modificado_em : undefined,
    };
    for (const [campo, valor] of Object.entries(campos)) Object.defineProperty(this, campo, { value: valor, enumerable: false });
    Object.freeze(this);
  }

  get size() {
    return this.tamanho;
  }

  get byteLength() {
    return this.tamanho;
  }

  get type() {
    return this.tipo;
  }

  get name() {
    return this.nome ?? '';
  }

  /** A marca gravada no JSON (a mesma de quando o arquivo foi guardado). */
  marca() {
    return {
      __arquivo__: this.caminho,
      forma: this.forma,
      tipo: this.tipo,
      nome: this.nome,
      tamanho: this.tamanho,
      ...(Number.isFinite(this.modificado_em) ? { modificado_em: this.modificado_em } : {}),
    };
  }
}

/** @param {unknown} v @returns {v is ArquivoGuardado} */
export const eArquivoGuardado = (v) => v instanceof ArquivoGuardado;

/**
 * @typedef {{caminho: string, conteudo: any, tipo: string|null, tamanho: number}} ArquivoNovo
 *   arquivo a escrever: `conteudo` é o Blob/File/ArrayBuffer/vetor original (os bytes saem dele na hora de escrever)
 * @typedef {{json: string, novos: ArquivoNovo[], mantidos: string[]}} Serializado
 *   `novos`: arquivos que ainda precisam ser escritos; `mantidos`: arquivos já guardados que o registro continua usando
 * @typedef {{novoCaminho: () => string, caminhos?: Map<object, string>}} OpcoesDeSerializar
 *   `caminhos`: conteúdo → caminho já escolhido (serializar de novo o mesmo conteúdo não cria outro arquivo)
 */

/** Tamanho em bytes de um conteúdo binário, sem ler os bytes. @param {any} v */
const tamanhoDe = (v) => (eBlob(v) ? v.size : Number(v.byteLength) || 0);

/**
 * Registro → texto JSON, numa passada síncrona. Os arquivos NÃO são escritos aqui: cada conteúdo binário ganha um
 * caminho (`novoCaminho`) e entra em `novos`, para quem grava escrever depois, fora da recursão.
 *
 * @param {unknown} valor
 * @param {OpcoesDeSerializar} opcoes
 * @returns {Serializado}
 */
export const serializar = (valor, opcoes) => {
  const caminhos = opcoes.caminhos ?? new Map();
  /** @type {ArquivoNovo[]} */
  const novos = [];
  const jaNovos = new Set();
  const mantidos = new Set();
  /** Cópias embrulhadas em `__objeto__`: ao passar por elas de novo, seguem pelas chaves. */
  const embrulhados = new WeakSet();
  let raiz = true;

  /** @param {any} v */
  const marcaDeArquivo = (v) => {
    let caminho = caminhos.get(v);
    if (!caminho) {
      caminho = opcoes.novoCaminho();
      caminhos.set(v, caminho);
    }
    const tipoDoValor = etiqueta(v);
    const eArquivo = tipoDoValor === 'File';
    const forma = eBlob(v) ? (eArquivo ? 'File' : 'Blob') : tipoDoValor;
    const tipo = eBlob(v) ? v.type || '' : '';
    const tamanho = tamanhoDe(v);
    if (!jaNovos.has(caminho)) {
      jaNovos.add(caminho);
      novos.push({ caminho, conteudo: v, tipo: tipo || null, tamanho });
    }
    return {
      __arquivo__: caminho,
      forma,
      tipo,
      nome: eArquivo ? v.name : null,
      tamanho,
      ...(eArquivo && Number.isFinite(v.lastModified) ? { modificado_em: v.lastModified } : {}),
    };
  };

  /** @this {any} @param {string} chave */
  function trocar(chave) {
    const v = this[chave];
    const ehRaiz = raiz;
    raiz = false;
    if (v === null) return null;
    switch (typeof v) {
      case 'string':
      case 'boolean':
        return v;
      case 'number':
        return Number.isFinite(v) ? v : { __numero__: Number.isNaN(v) ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity' };
      case 'undefined':
        // No objeto o campo some (como antes); na lista (e sozinho) vira marca.
        return ehRaiz || Array.isArray(this) ? { __indefinido__: 1 } : undefined;
      case 'bigint':
        return { __bigint__: String(v) };
      case 'function':
      case 'symbol':
        throw recusa(typeof v);
      default:
        break;
    }
    if (embrulhados.has(v)) return v;
    if (v instanceof ArquivoGuardado) {
      mantidos.add(v.caminho);
      return v.marca();
    }
    const tipo = etiqueta(v);
    if (tipo === 'Date') {
      const ms = v.getTime();
      return { __data__: Number.isNaN(ms) ? null : v.toISOString() };
    }
    if (eBlob(v) || tipo === 'ArrayBuffer' || ArrayBuffer.isView(v)) return marcaDeArquivo(v);
    if (Array.isArray(v)) return v;
    if (tipo === 'Map') return { __mapa__: [...v] };
    if (tipo === 'Set') return { __conjunto__: [...v] };
    for (const k of Object.keys(v)) {
      if (MARCAS.has(k)) {
        const copia = { ...v };
        embrulhados.add(copia);
        return { __objeto__: copia };
      }
    }
    return v;
  }

  let json;
  try {
    json = JSON.stringify(valor, trocar);
  } catch (erro) {
    if (/** @type {any} */ (erro)?.name === 'DataCloneError') throw erro;
    // Circular: o JSON recusa (TypeError) ou, com objeto embrulhado no caminho, a pilha estoura (RangeError).
    if (erro instanceof TypeError || erro instanceof RangeError) throw recusa(t("common.referenciaCircular", "referência circular"));
    throw erro;
  }
  return { json, novos, mantidos: [...mantidos] };
};

/** @param {Uint8Array} bytes @param {{forma?: string, tipo?: string, nome?: string|null, modificado_em?: number}} marca */
export const reconstruirBytes = (bytes, marca) => {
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

/** Troca o valor do campo sem passar por setter (um campo chamado `__proto__` continua sendo só um campo). */
const porCampo = (/** @type {any} */ dono, /** @type {string|number} */ chave, /** @type {unknown} */ valor) => {
  Object.defineProperty(dono, chave, { value: valor, writable: true, enumerable: true, configurable: true });
};

/**
 * Desfaz as marcas na árvore que o `JSON.parse` acabou de criar (de cima para baixo, numa passada síncrona).
 * @param {any} v @param {ArquivoGuardado[]} arquivos os arquivos achados (anotados aqui)
 */
const decodificar = (v, arquivos) => {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i += 1) {
      const x = decodificar(v[i], arquivos);
      if (x !== v[i]) v[i] = x;
    }
    return v;
  }
  const tem = (/** @type {string} */ k) => Object.prototype.hasOwnProperty.call(v, k);
  let alvo = v;
  if (tem('__objeto__')) alvo = v.__objeto__;
  else if (tem('__arquivo__')) {
    const arquivo = new ArquivoGuardado(v);
    arquivos.push(arquivo);
    return arquivo;
  } else if (tem('__data__')) return new Date(v.__data__ === null ? NaN : v.__data__);
  else if (tem('__indefinido__')) return undefined;
  else if (tem('__numero__')) return Number(v.__numero__);
  else if (tem('__bigint__')) return BigInt(v.__bigint__);
  else if (tem('__mapa__')) return new Map(v.__mapa__.map((/** @type {any[]} */ [k, x]) => [decodificar(k, arquivos), decodificar(x, arquivos)]));
  else if (tem('__conjunto__')) return new Set(v.__conjunto__.map((/** @type {any} */ x) => decodificar(x, arquivos)));
  for (const k of Object.keys(alvo)) {
    const x = decodificar(alvo[k], arquivos);
    if (x !== alvo[k]) porCampo(alvo, k, x);
  }
  return alvo;
};

/**
 * Texto JSON → registro, numa passada síncrona. Os arquivos ficam como `ArquivoGuardado` (sem ler os bytes).
 * @param {string} json
 * @returns {{valor: any, arquivos: ArquivoGuardado[]}}
 */
export const decodificarTexto = (json) => {
  const bruto = JSON.parse(json);
  if (!TEM_MARCA.test(json)) return { valor: bruto, arquivos: [] };
  /** @type {ArquivoGuardado[]} */
  const arquivos = [];
  return { valor: decodificar(bruto, arquivos), arquivos };
};

/**
 * Troca cada `ArquivoGuardado` da árvore pelo conteúdo já lido (síncrono).
 * @param {any} v @param {Map<ArquivoGuardado, unknown>} lidos
 */
const porConteudos = (v, lidos) => {
  if (v instanceof ArquivoGuardado) return lidos.has(v) ? lidos.get(v) : v;
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i += 1) v[i] = porConteudos(v[i], lidos);
    return v;
  }
  if (v instanceof Map) {
    const pares = [...v].map(([k, x]) => [porConteudos(k, lidos), porConteudos(x, lidos)]);
    v.clear();
    for (const [k, x] of pares) v.set(k, x);
    return v;
  }
  if (v instanceof Set) {
    const itens = [...v].map((x) => porConteudos(x, lidos));
    v.clear();
    for (const x of itens) v.add(x);
    return v;
  }
  if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) return v;
  for (const k of Object.keys(v)) {
    const x = porConteudos(v[k], lidos);
    if (x !== v[k]) porCampo(v, k, x);
  }
  return v;
};

/**
 * Texto JSON → registro, sem ler arquivo nenhum (os arquivos voltam como `ArquivoGuardado`).
 * @param {string} json
 */
export const desserializarSemArquivos = (json) => decodificarTexto(json).valor;

/**
 * Texto JSON → registro, lendo os arquivos de volta (um `await` por ARQUIVO, nunca por nó).
 *
 * @param {string} json
 * @param {(caminho: string) => Promise<Uint8Array>} lerArquivo
 * @returns {Promise<any>}
 */
export const desserializar = async (json, lerArquivo) => {
  const { valor, arquivos } = decodificarTexto(json);
  return carregarArquivos(valor, arquivos, lerArquivo);
};

/**
 * Troca os `ArquivoGuardado` achados na decodificação pelo conteúdo de cada arquivo (um `await` por ARQUIVO).
 * @param {any} valor o que `decodificarTexto` devolveu @param {ArquivoGuardado[]} arquivos os arquivos achados nele
 * @param {(caminho: string) => Promise<Uint8Array>} lerArquivo
 */
export const carregarArquivos = async (valor, arquivos, lerArquivo) => {
  if (!arquivos.length) return valor;
  /** @type {Map<ArquivoGuardado, unknown>} */
  const lidos = new Map();
  for (const arquivo of arquivos) lidos.set(arquivo, reconstruirBytes(await lerArquivo(arquivo.caminho), arquivo));
  return porConteudos({ raiz: valor }, lidos).raiz;
};

/** O texto tem marca de arquivo? (Só então vale a pena buscar arquivo para ele.) @param {string} json */
export const temArquivoNoTexto = (json) => typeof json === 'string' && json.includes('"__arquivo__"');
