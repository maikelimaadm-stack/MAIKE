/**
 * Importador — leitor de XML do tamanho do que uma planilha usa: elementos, atributos, texto e CDATA, num passe só.
 *
 * Feito aqui, e não com um pacote, porque `compartilhado/` roda igual no aparelho sem internet e não importa nada de fora.
 * Declaração de documento e entidade própria são recusadas: não há como um arquivo fazer o texto crescer nem buscar outro
 * endereço. Etiqueta que abre e não fecha é arquivo danificado.
 */
import { ErroPlataforma } from '../erros.js';

const ENTIDADES = Object.freeze({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" });
const danificado = () => new ErroPlataforma('ARQUIVO_DANIFICADO', 'a planilha está incompleta ou danificada; abra e salve de novo');

/** @param {string} t */
const semEntidades = (t) => (t.includes('&') ? t.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-z]{2,4});/g, (tudo, nome) => {
  if (nome[0] !== '#') return Object.hasOwn(ENTIDADES, nome) ? ENTIDADES[/** @type {keyof typeof ENTIDADES} */ (nome)] : tudo;
  const c = nome[1] === 'x' ? parseInt(nome.slice(2), 16) : Number(nome.slice(1));
  return c > 0 && c <= 0x10ffff && (c < 0xd800 || c > 0xdfff) ? String.fromCodePoint(c) : '';
}) : t);

/** O nome sem o prefixo do espaço de nomes. @param {string} nome */
const semPrefixo = (nome) => nome.slice(nome.indexOf(':') + 1);

/** Bem mais do que os elementos lidos usam. A etiqueta que ninguém lê (uma lista de áreas com formatação) pode passar. */
const ETIQUETA_MAXIMA = 16_384;
/**
 * O valor de um atributo (sem olhar o prefixo). Um atributo começa onde o outro acaba (`y`): a busca nunca volta atrás, e
 * etiqueta feita só para gastar tempo para no primeiro pedaço que não é atributo.
 * @param {string} atributos @param {string} nome @returns {string|null}
 */
export const atributo = (atributos, nome) => {
  if (atributos.length > ETIQUETA_MAXIMA) throw new ErroPlataforma('ARQUIVO_RECUSADO', 'a planilha foi recusada por segurança: tem uma etiqueta grande demais');
  const um = /\s*([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  for (let m = um.exec(atributos); m; m = um.exec(atributos)) if (semPrefixo(m[1]) === nome) return semEntidades(m[2] ?? m[3]);
  return null;
};

/**
 * @param {string} xml
 * @param {{ abrir: (nome: string, atributos: string) => void, fechar?: (nome: string) => void, texto?: (t: string) => void }} ouvinte
 */
export const percorrerXml = (xml, { abrir, fechar = () => {}, texto = () => {} }) => {
  const n = xml.length;
  /** @type {string[]} */
  const abertas = [];
  let i = 0;
  while (i < n) {
    const a = xml.indexOf('<', i);
    if (a < 0) break;
    if (a > i && abertas.length) texto(semEntidades(xml.slice(i, a)));
    const segundo = xml[a + 1];
    if (segundo === '!' || segundo === '?') {
      const [de, ate] = segundo === '?' ? ['<?', '?>'] : xml.startsWith('<!--', a) ? ['<!--', '-->'] : xml.startsWith('<![CDATA[', a) ? ['<![CDATA[', ']]>'] : ['', ''];
      if (!de) throw new ErroPlataforma('ARQUIVO_RECUSADO', 'a planilha traz uma declaração que não é aceita por segurança');
      const f = xml.indexOf(ate, a + de.length);
      if (f < 0) throw danificado();
      if (de === '<![CDATA[') texto(xml.slice(a + de.length, f));
      i = f + ate.length;
      continue;
    }
    // O ">" dentro de aspas faz parte do atributo.
    let f = a + 1;
    for (let aspa = ''; ; f += 1) {
      if (f >= n) throw danificado();
      const c = xml[f];
      if (aspa) { if (c === aspa) aspa = ''; } else if (c === '"' || c === "'") aspa = c; else if (c === '>') break;
    }
    i = f + 1;
    if (segundo === '/') {
      const nome = semPrefixo(xml.slice(a + 2, f).trim());
      if (abertas.pop() !== nome) throw danificado();
      fechar(nome);
      continue;
    }
    const sozinha = xml[f - 1] === '/';
    const dentro = xml.slice(a + 1, sozinha ? f - 1 : f);
    const espaco = dentro.search(/\s/);
    const nome = semPrefixo(espaco < 0 ? dentro : dentro.slice(0, espaco));
    abrir(nome, espaco < 0 ? '' : dentro.slice(espaco));
    if (sozinha) fechar(nome); else abertas.push(nome);
  }
  if (abertas.length) throw danificado();
};
