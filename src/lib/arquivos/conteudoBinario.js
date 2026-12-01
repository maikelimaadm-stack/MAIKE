/**
 * Conteúdo binário (foto, áudio, bytes) — o que é, quantos bytes tem e como vira texto.
 *
 * Usado pelo armazenamento do aparelho (que guarda os bytes em arquivo) e pela hora de ENVIAR ao servidor (que recebe
 * a foto e o áudio como endereço `data:` no corpo do pedido). Sem dependência de plugin: roda no app, no site e no teste.
 */

/** Nome do tipo interno de um valor ("Blob", "File", "ArrayBuffer", "Uint8Array"…). @param {unknown} v */
export const etiqueta = (v) => Object.prototype.toString.call(v).slice(8, -1);

/** Blob ou File (do navegador, do jsdom ou do Node). @param {any} v @returns {v is Blob} */
export const eBlob = (v) =>
  v !== null && typeof v === 'object' && (etiqueta(v) === 'Blob' || etiqueta(v) === 'File') && typeof v.size === 'number';

/** Blob, File, ArrayBuffer ou vetor de bytes. @param {unknown} v */
export const eBinario = (v) => eBlob(v) || etiqueta(v) === 'ArrayBuffer' || ArrayBuffer.isView(v);

/** Bytes de um Blob (com reserva para navegador sem `arrayBuffer`). @param {Blob} blob @returns {Promise<Uint8Array>} */
export const bytesDoBlob = async (blob) => {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(new Uint8Array(/** @type {ArrayBuffer} */ (leitor.result)));
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsArrayBuffer(blob);
  });
};

/** Bytes de qualquer conteúdo binário (cópia: quem recebe pode guardar sem medo de mudança). @param {any} v */
export const bytesDe = async (v) => {
  if (eBlob(v)) return bytesDoBlob(v);
  if (etiqueta(v) === 'ArrayBuffer') return new Uint8Array(/** @type {ArrayBuffer} */ (v).slice(0));
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
  throw new TypeError('não é conteúdo binário');
};

/** @param {Uint8Array} bytes @returns {string} */
export const bytesParaBase64 = (bytes) => {
  let binario = '';
  const PASSO = 0x8000;
  for (let i = 0; i < bytes.length; i += PASSO) {
    binario += String.fromCharCode.apply(null, /** @type {any} */ (bytes.subarray(i, i + PASSO)));
  }
  return btoa(binario);
};

/** @param {string} base64 @returns {Uint8Array} */
export const base64ParaBytes = (base64) => {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
  return bytes;
};

/**
 * O conteúdo como endereço `data:` (o formato que o servidor aceita para foto e áudio no corpo do pedido).
 * @param {Blob} blob @returns {Promise<string>}
 */
export const comoDataUrl = async (blob) => {
  const tipo = typeof blob?.type === 'string' && blob.type ? blob.type : 'application/octet-stream';
  return `data:${tipo};base64,${bytesParaBase64(await bytesDoBlob(blob))}`;
};

/**
 * Endereço `data:` em base64 → Blob com o mesmo tipo (o que vier antes de `;base64`). Outro formato (sem base64, ou
 * que não é `data:`) → `null`: fica como está.
 * @param {unknown} texto @returns {Blob|null}
 */
export const blobDoDataUrl = (texto) => {
  if (typeof texto !== 'string' || !texto.startsWith('data:')) return null;
  const virgula = texto.indexOf(',');
  const cabecalho = virgula > 0 ? texto.slice(5, virgula) : '';
  if (!cabecalho.endsWith(';base64')) return null;
  try {
    // `base64ParaBytes` cria o vetor do tamanho exato: o buffer dele são os bytes, e só eles.
    const bytes = base64ParaBytes(texto.slice(virgula + 1));
    return new Blob([/** @type {ArrayBuffer} */ (bytes.buffer)], { type: cabecalho.slice(0, -';base64'.length) });
  } catch {
    return null;
  }
};
