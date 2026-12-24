/**
 * Importador — a célula como ela é guardada, igual para qualquer formato de arquivo.
 *
 * `null` (vazia) | texto | `{ n }` número exato em texto canônico, com o que o formato da célula diz (`t`: os algarismos com os
 * zeros do começo, de "00000"; `s`: o símbolo de moeda; `p`: a célula é uma porcentagem, e 0.075 se vê como 7,5%; `m`: veio de
 * uma célula mesclada, que vale em mais de uma linha) | `{ d }` data ("AAAA-MM-DD", com "THH:MM" se tiver hora)
 * | `{ b }` sim/não | `{ e }` célula que não dá para ler (o código está em `ERROS_DE_CELULA`).
 */

/** @typedef {null|string|{ n: string, t?: string, s?: string, p?: boolean, m?: boolean }|{ d: string }|{ b: boolean }|{ e: string }} Celula */

/**
 * Quanto cabe numa importação. Quem lê pode apertar; afrouxar pede olhar o tempo e a memória do servidor. `letras`: a soma
 * do que está em todas as células, porque o arquivo guarda um texto repetido uma vez só e a célula, uma vez cada.
 */
export const LIMITES = Object.freeze({ bytes: 3 * 1024 * 1024, linhas: 5000, lidas: 5020, colunas: 60, abas: 20, texto: 4000, letras: 10_000_000 });

export const ERROS_DE_CELULA = Object.freeze({
  FORMULA: 'a célula tem uma fórmula sem resultado; copie e cole como valor',
  CALCULO: 'a célula está com erro na planilha (como #N/D ou #REF!)',
  TEXTO_GRANDE: `o texto passa de ${LIMITES.texto} caracteres`,
  NUMERO: 'o número está fora do que dá para ler',
  DATA: 'a data não existe',
});

// Caracteres de controle e metades de emoji não entram no banco.
const SUJEIRA = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFEFF]|[\uD800-\uDFFF]/gu;
/** O texto sem o que o banco recusa. @param {unknown} t */
export const semSujeira = (t) => String(t ?? '').replace(SUJEIRA, '');
/** Célula que a pessoa preencheu para dizer que não tem: um traço, "n/a". */
const SEM_VALOR = /^(?:[-\u2010-\u2015\u2212]+|n\/[ad]|n\.[ad]\.)$/i;
/** @param {Celula|undefined} c */
export const semValor = (c) => c === null || c === undefined || (typeof c === 'string' && c.length <= 20 && SEM_VALOR.test(c));
/** O erro que a planilha escreve na célula, em português, inglês e espanhol: num CSV ele chega como texto. */
const ERRO_ESCRITO = /^#(?:n\/[dah]|refer[eê]ncia!|ref!|valor!|value!|div\/0!|div\/o!|nome\?|name\?|nombre\?|n[uú]m!|nulo!|null!|¡nulo!|despejar!|spill!|c[aá]lc!|erro!?|error!)$/i;
/** Duas casas para a direita, no texto: a sobra de conta que a planilha guarda (0.000…011) tem casas demais para o decimal. @param {string} n @returns {string} "0.075" → "7.5" */
const vezesCem = (n) => {
  const [, sinal, inteiro, casas = ''] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(n) ?? [];
  if (inteiro === undefined) return n;
  const c = casas.padEnd(2, '0');
  const resto = c.slice(2).replace(/0+$/, '');
  return `${sinal}${`${inteiro}${c.slice(0, 2)}`.replace(/^0+(?=\d)/, '')}${resto ? `.${resto}` : ''}`;
};

/** Corta sem partir um emoji ao meio. @param {string} t @param {number} letras */
export const cortar = (t, letras) => (t.length <= letras ? t : [...t.slice(0, letras * 2)].slice(0, letras).join(''));
/** Parece documento, telefone ou e-mail de alguém? Isso não vai para resumo, aviso nem motivo. @param {string} t */
export const pareceDeGente = (t) => t.replace(/\D/g, '').length >= 6 || t.includes('@');

/**
 * O texto limpo, ou a célula de erro. Texto que começa com "=" é fórmula: nunca é calculada nem guardada como nome. O
 * `="00123"`, que as planilhas escrevem para não perder o zero, vira o texto de dentro. O apóstrofo antes de "=", "+", "-" ou
 * "@" é o que os nossos arquivos põem para a planilha não calcular (`semFormula`): na volta ele sai, e não vira parte do telefone.
 * @param {string} bruto @returns {Celula}
 */
export const celulaDeTexto = (bruto) => {
  const t = semSujeira(bruto).replace(/\r\n?/g, '\n').replace(/\u00A0/g, ' ').trim();
  if (!t) return null;
  if (t.length > LIMITES.texto) return { e: 'TEXTO_GRANDE' };
  if (/^'[\s\u00a0]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(t)) return t.slice(1).trim();
  if (ERRO_ESCRITO.test(t)) return { e: 'CALCULO' };
  if (t[0] !== '=') return t;
  const literal = /^="([^"]*)"$/.exec(t);
  return literal ? literal[1].trim() || null : { e: 'FORMULA' };
};

/** Como a pessoa vê a célula na prévia. @param {Celula|undefined} c @returns {string} */
export const textoDaCelula = (c) => {
  if (c === null || c === undefined) return '';
  if (typeof c === 'string') return c;
  if ('n' in c) return c.p ? `${vezesCem(c.n)}%` : c.t ?? c.n;
  if ('d' in c) return c.d.replace('T', ' ');
  if ('b' in c) return c.b ? 'Sim' : 'Não';
  return '#ERRO';
};

/** Sem acento, minúsculo, só letras e números, um espaço entre as palavras: para comparar nomes. @param {unknown} v */
export const chaveDoTexto = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[ºª°]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
