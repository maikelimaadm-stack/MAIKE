/**
 * D-PROD-703 — o que NUNCA entra na trilha de auditoria. Um filtro só, no caminho de toda gravação (`auditService.js`).
 *
 *   segredo    a chave é reconhecida por PALAVRA (`senhaAtual`, `senha_atual`, `Senha-Atual`), nunca pelo valor: tentar
 *              reconhecer "isto parece uma senha" é heurística, e heurística falha calada. O valor vira `[removido]`.
 *              `true`/`false` passam: `senha_alterada: true` é o fato, não a senha.
 *   documento  CPF, chave Pix, conta bancária e número de cartão saem mascarados (`***01`): dá para conferir que mudou,
 *              não dá para usar.
 *   binário    Buffer vira `[removido]`; imagem, áudio ou arquivo em texto (`data:…;base64,…`) vira o resumo
 *              `{ removido: 'binario', tipo, bytes, sha256 }`: a trilha prova que mudou (o hash) sem guardar a cópia.
 *
 * A AuditLog também é o banco de cartões, cotações, conversa ao vivo e extrato da IA: o que eles leem de volta passa por
 * aqui sem mudar. A única chave deles com nome de segredo é a impressão da resposta da cotação (`SEM_SEGREDO`).
 */

import { createHash } from 'node:crypto';

export const MARCADOR = '[removido]';
const PROFUNDIDADE_MAXIMA = 8;

const PALAVRAS_DE_SEGREDO = new Set([
  'senha', 'senhas', 'password', 'passwords', 'passwd', 'passphrase', 'pwd',
  'token', 'tokens', 'jwt', 'bearer', 'authorization', 'cookie', 'cookies',
  'segredo', 'segredos', 'secret', 'secrets', 'credencial', 'credenciais', 'credential', 'credentials', 'hash',
  // escritas coladas, sem nada que separe as palavras
  'apikey', 'senhahash', 'senhaatual', 'novasenha', 'accesstoken', 'refreshtoken', 'clientsecret', 'privatekey', 'secretkey',
]);
/** Pares em sequência. "chave" sozinha não: chave de nota, de documento e de unicidade são dado do negócio. */
const PARES_DE_SEGREDO = new Set(['api key', 'openai key', 'access key', 'private key', 'secret key', 'chave api', 'chave privada', 'chave secreta']);

const PALAVRAS_DE_DOCUMENTO = new Set(['cpf', 'pix', 'iban', 'agencia', 'bancario', 'bancarios', 'bancaria', 'bancarias']);
const PARES_DE_DOCUMENTO = new Set(['conta corrente', 'conta poupanca', 'numero conta', 'conta numero', 'numero cartao', 'cartao numero']);

/** Chave com nome de segredo que é dado do módulo, por entidade: só passa com a forma exata do valor. */
const SEM_SEGREDO = Object.freeze({
  AssistenteCotacao: Object.freeze({ hash: /^[0-9a-f]{64}$/ }), // SHA-256 do texto da resposta, usado para não repeti-la
});

/** Texto livre que vem do banco da pessoa: a descrição do extrato pode trazer documento, conta ou e-mail de terceiro. */
const TEXTO_DE_TERCEIRO = Object.freeze({ ConectorExtrato: Object.freeze(['descricao']) });

/** @param {unknown} chave @returns {string[]} */
const palavrasDe = (chave) =>
  String(chave)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** @param {string[]} palavras @param {Set<string>} soltas @param {Set<string>} pares */
const contem = (palavras, soltas, pares) => palavras.some((p, i) => soltas.has(p) || (i > 0 && pares.has(`${palavras[i - 1]} ${p}`)));

/** Uma chave repete milhares de vezes; a classificação dela não muda. @type {Map<string, 'segredo'|'documento'|'livre'>} */
const CLASSES = new Map();
const MAXIMO_DE_CLASSES = 5000;

/** @param {string} chave */
export const classeDaChave = (chave) => {
  const conhecida = CLASSES.get(chave);
  if (conhecida) return conhecida;
  const palavras = palavrasDe(chave);
  /** @type {'segredo'|'documento'|'livre'} */
  let classe = 'livre';
  if (contem(palavras, PALAVRAS_DE_SEGREDO, PARES_DE_SEGREDO)) classe = 'segredo';
  // `tipo_chave_pix: 'CPF'` diz o tipo, não o documento.
  else if (palavras[0] !== 'tipo' && contem(palavras, PALAVRAS_DE_DOCUMENTO, PARES_DE_DOCUMENTO)) classe = 'documento';
  if (CLASSES.size < MAXIMO_DE_CLASSES) CLASSES.set(chave, classe);
  return classe;
};

/** @param {string} texto */
const mascarar = (texto) => {
  const util = texto.replace(/[^\p{L}\p{N}]/gu, '');
  if (!util) return texto;
  return util.length >= 8 ? `***${util.slice(-2)}` : '***';
};

/** @param {string} texto */
const mascararNoTexto = (texto) =>
  texto.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '***').replace(/\d(?:[.\-/]?\d){4,}/g, (n) => mascarar(n));

/** @param {unknown} valor */
const ehBinario = (valor) => valor instanceof Uint8Array || valor instanceof ArrayBuffer || (typeof Buffer !== 'undefined' && Buffer.isBuffer(valor));

/** @param {string} tipo @param {string} base64 */
const resumoDoBinario = (tipo, base64) => {
  const bytes = Buffer.from(base64, 'base64');
  return { removido: 'binario', tipo: tipo || 'desconhecido', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
};

/** O binário no meio de um texto maior (nota, HTML). O valor inteiro é tratado antes, sem expressão regular. */
const BINARIO_NO_TEXTO = /data:([\w.+-]+\/[\w.+-]+)?(?:;[\w=.+-]+)*;base64,([A-Za-z0-9+/_-]+={0,2})/g;

/** @param {string} texto */
const textoSemBinario = (texto) => {
  const fim = texto.indexOf(';base64,');
  if (fim < 0) return texto;
  const inicio = texto.trimStart();
  if (inicio.slice(0, 5).toLowerCase() === 'data:' && !/\s/.test(texto.slice(0, fim).trimStart())) {
    return resumoDoBinario(inicio.slice(5, inicio.indexOf(';')).toLowerCase(), texto.slice(fim + 8));
  }
  return texto.replace(BINARIO_NO_TEXTO, (_, tipo, base64) => {
    const r = resumoDoBinario(tipo ?? '', base64);
    return `[removido: binario ${r.tipo} ${r.bytes} bytes sha256 ${r.sha256}]`;
  });
};

/** @param {any} valor */
const ehDecimal = (valor) => typeof valor.toFixed === 'function' && typeof valor.toJSON === 'function';

/**
 * Tira segredo, documento e binário de um payload, preservando a forma.
 *
 * @param {unknown} valor
 * @param {string|null} [entidade] a entidade da linha, para as duas exceções fechadas deste arquivo
 * @returns {unknown}
 */
export const sanitizarPayload = (valor, entidade = null) => {
  const semSegredo = entidade && Object.hasOwn(SEM_SEGREDO, entidade) ? /** @type {Record<string, RegExp>} */ (SEM_SEGREDO[/** @type {keyof typeof SEM_SEGREDO} */ (entidade)]) : {};
  const deTerceiro = entidade && Object.hasOwn(TEXTO_DE_TERCEIRO, entidade) ? TEXTO_DE_TERCEIRO[/** @type {keyof typeof TEXTO_DE_TERCEIRO} */ (entidade)] : [];

  /** @param {any} v @param {number} nivel @param {boolean} documento @returns {unknown} */
  const andar = (v, nivel, documento) => {
    if (v === null || v === undefined) return null;
    if (nivel > PROFUNDIDADE_MAXIMA) return MARCADOR;
    if (ehBinario(v)) return MARCADOR;
    if (typeof v === 'string') return documento ? mascarar(v) : textoSemBinario(v);
    if (typeof v === 'number' || typeof v === 'bigint') return documento ? mascarar(String(v)) : v;
    if (typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map((item) => andar(item, nivel + 1, documento));
    if (v instanceof Date) return v.toISOString();
    if (ehDecimal(v)) return documento ? mascarar(String(v.toJSON())) : v.toJSON();
    /** @type {Record<string, unknown>} */
    const saida = {};
    for (const [chave, conteudo] of Object.entries(v)) saida[chave] = daChave(chave, conteudo, nivel, documento);
    return saida;
  };

  /** @param {string} chave @param {any} conteudo @param {number} nivel @param {boolean} documento */
  const daChave = (chave, conteudo, nivel, documento) => {
    if (conteudo === null || conteudo === undefined) return null;
    if (typeof conteudo === 'boolean') return conteudo;
    const classe = classeDaChave(chave);
    if (classe === 'segredo') {
      const forma = Object.hasOwn(semSegredo, chave) ? semSegredo[chave] : null;
      const contagem = typeof conteudo === 'number' && palavrasDe(chave).includes('tokens'); // consumo da IA, não credencial
      return contagem || (forma && typeof conteudo === 'string' && forma.test(conteudo)) ? conteudo : MARCADOR;
    }
    if (typeof conteudo === 'string' && deTerceiro.includes(chave)) return mascararNoTexto(conteudo);
    return andar(conteudo, nivel + 1, documento || classe === 'documento');
  };

  return andar(valor, 0, false);
};
