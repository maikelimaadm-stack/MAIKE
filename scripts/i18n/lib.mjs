/**
 * D-PROD-710 — leitura dos textos traduzíveis no código (usada pelo `gate:i18n`, pelo extrator e pelo `envolver`).
 *
 * O texto em português do Brasil fica no código, ao lado da chave. Daqui sai o catálogo pt-BR (referência para quem
 * traduz) e a conferência de que en-US e es-419 têm todas as chaves, com as mesmas variáveis.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

export const DOMINIOS = Object.freeze([
  'common', 'navigation', 'authentication', 'livestock', 'inventory', 'finance', 'machinery', 'activities', 'maps',
  'reports', 'settings', 'validation', 'notifications', 'errors', 'status', 'sync', 'units', 'countries',
  'studio', // D-PROD-743
  'automation', // D-PROD-737
  'importer', // D-PROD-739
]);
export const IDIOMAS_TRADUZIDOS = Object.freeze(['en-US', 'es-419']);
export const PASTA_CATALOGOS = 'src/lib/i18n/catalogos';
/** Onde `t` mora; o arquivo só é lido se importar daqui. */
const RE_IMPORTA_T = /import\s*\{[^}]*\btn?\b[^}]*\}\s*from\s*["'](?:@\/lib\/i18n|(?:\.\.?\/)+(?:lib\/)?i18n(?:\/(?:index|estado)(?:\.js)?)?|\.\/(?:index|estado)(?:\.js)?)["']/;

/** @param {string} dir @param {string[]} [acc] */
export function arquivosDeCodigo(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const nome of readdirSync(dir)) {
    const abs = join(dir, nome);
    if (statSync(abs).isDirectory()) arquivosDeCodigo(abs, acc);
    else if (/\.jsx?$/.test(nome)) acc.push(abs);
  }
  return acc;
}

/** @param {ts.Node|undefined} no @returns {string|null} */
const literal = (no) => (no && (ts.isStringLiteral(no) || ts.isNoSubstitutionTemplateLiteral(no)) ? no.text : null);

/** @param {string} texto */
export const variaveisDe = (texto) => [...new Set([...texto.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]))].sort();

/**
 * As chamadas `t("dominio.chave", "texto" | { one, other }, vars?)` de um arquivo.
 * @param {string} codigo @param {string} nome
 */
export function chamadasDoArquivo(codigo, nome) {
  /** @type {{ chave: string, textos: Record<string, string>, linha: number }[]} */
  const chamadas = [];
  /** @type {{ linha: number, motivo: string }[]} */
  const falhas = [];
  if (!RE_IMPORTA_T.test(codigo)) return { chamadas, falhas };
  const arvore = ts.createSourceFile(nome, codigo, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  /** @param {ts.Node} no @param {boolean} noTopo */
  const visitar = (no, noTopo) => {
    const dentro = noTopo && !(ts.isFunctionLike(no) || ts.isClassLike(no));
    if (ts.isCallExpression(no) && ts.isIdentifier(no.expression) && (no.expression.text === 't' || no.expression.text === 'tn')) {
      const linha = arvore.getLineAndCharacterOfPosition(no.getStart()).line + 1;
      const chave = literal(no.arguments[0]);
      const padrao = no.arguments[1];
      if (dentro) falhas.push({ linha, motivo: 't() no topo do arquivo: o idioma ainda não foi lido; chame dentro de uma função' });
      if (!chave || !/^[a-z]+\.[A-Za-z0-9_-]+$/.test(chave) || /_(zero|one|two|few|many|other)$/.test(chave)) {
        falhas.push({ linha, motivo: 'a chave precisa ser um texto fixo "dominio.chave"' });
      } else if (!DOMINIOS.includes(chave.split('.')[0])) {
        falhas.push({ linha, motivo: `domínio desconhecido em "${chave}"` });
      } else {
        const simples = literal(padrao);
        if (simples !== null) chamadas.push({ chave, textos: { '': simples }, linha });
        else if (padrao && ts.isObjectLiteralExpression(padrao)) {
          /** @type {Record<string, string>} */
          const formas = {};
          for (const p of padrao.properties) {
            if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name)) {
              const v = literal(p.initializer);
              if (v !== null) formas[p.name.text] = v;
            }
          }
          if (formas.one && formas.other && no.arguments.length > 2) chamadas.push({ chave, textos: { _one: formas.one, _other: formas.other }, linha });
          else falhas.push({ linha, motivo: `"${chave}": plural pede { one, other } e a variável count` });
        } else falhas.push({ linha, motivo: `"${chave}": falta o texto em português, fixo, ao lado da chave` });
      }
    }
    ts.forEachChild(no, (f) => visitar(f, dentro));
  };
  visitar(arvore, true);
  return { chamadas, falhas };
}

/**
 * O catálogo pt-BR tirado do código, por domínio.
 * @param {string} raiz
 * @param {Record<string, Record<string, string>>} [declarados] textos que vêm de um registro (`textosDeRegistro`)
 */
export function extrairCatalogo(raiz, declarados = {}) {
  /** @type {Map<string, { texto: string, onde: string }>} */
  const vistos = new Map();
  /** @type {string[]} */
  const falhas = [];
  /** @param {string} chave @param {string} texto @param {string} onde */
  const registrar = (chave, texto, onde) => {
    const antes = vistos.get(chave);
    if (antes && antes.texto !== texto) falhas.push(`${onde}: "${chave}" já tem outro texto em ${antes.onde} ("${antes.texto}" × "${texto}")`);
    else if (!antes) vistos.set(chave, { texto, onde });
  };
  for (const abs of arquivosDeCodigo(join(raiz, 'src'))) {
    const rel = relative(raiz, abs).replaceAll('\\', '/');
    if (rel.startsWith(`${PASTA_CATALOGOS}/`) || rel === 'src/lib/i18n/index.js') continue;
    const { chamadas, falhas: f } = chamadasDoArquivo(readFileSync(abs, 'utf8'), rel);
    for (const x of f) falhas.push(`${rel}:${x.linha}: ${x.motivo}`);
    for (const c of chamadas) for (const [sufixo, texto] of Object.entries(c.textos)) registrar(c.chave + sufixo, texto, `${rel}:${c.linha}`);
  }
  for (const [dominio, textos] of Object.entries(declarados)) {
    for (const [chave, texto] of Object.entries(textos)) registrar(`${dominio}.${chave}`, texto, 'registro');
  }
  /** @type {Record<string, Record<string, string>>} */
  const catalogo = {};
  for (const [chave, { texto }] of [...vistos].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const ponto = chave.indexOf('.');
    (catalogo[chave.slice(0, ponto)] ??= {})[chave.slice(ponto + 1)] = texto;
  }
  return { catalogo, falhas };
}

/** O catálogo gravado de um idioma. @param {string} raiz @param {string} idioma @returns {Record<string, Record<string, string>>} */
export function lerCatalogo(raiz, idioma) {
  const pasta = join(raiz, PASTA_CATALOGOS, idioma);
  if (!existsSync(pasta)) return {};
  return Object.fromEntries(
    readdirSync(pasta).filter((n) => n.endsWith('.json')).sort().map((n) => [n.slice(0, -5), JSON.parse(readFileSync(join(pasta, n), 'utf8'))]),
  );
}

/** Compara um idioma com o pt-BR do código. @param {any} base @param {any} outro @param {string} idioma @returns {string[]} */
export function conferirIdioma(base, outro, idioma) {
  /** @type {string[]} */
  const falhas = [];
  for (const [dominio, textos] of Object.entries(base)) {
    for (const [chave, texto] of Object.entries(/** @type {Record<string,string>} */ (textos))) {
      const traduzido = outro[dominio]?.[chave];
      if (typeof traduzido !== 'string' || !traduzido.trim()) falhas.push(`${idioma}: falta "${dominio}.${chave}" (${JSON.stringify(texto)})`);
      else if (variaveisDe(texto).join() !== variaveisDe(traduzido).join() && !(chave.endsWith('_one') && !variaveisDe(traduzido).some((v) => !variaveisDe(texto).includes(v)))) {
        falhas.push(`${idioma}: "${dominio}.${chave}" usa variáveis diferentes ({{${variaveisDe(texto)}}} × {{${variaveisDe(traduzido)}}})`);
      }
    }
  }
  for (const [dominio, textos] of Object.entries(outro)) {
    for (const chave of Object.keys(/** @type {any} */ (textos))) {
      // Outra forma de plural do idioma (ex.: `_many` do espanhol) é aceita quando a chave existe.
      const raizPlural = chave.replace(/_(zero|two|few|many)$/, '_other');
      if (base[dominio]?.[chave] === undefined && base[dominio]?.[raizPlural] === undefined) falhas.push(`${idioma}: "${dominio}.${chave}" não é usada no código`);
    }
  }
  return falhas;
}
