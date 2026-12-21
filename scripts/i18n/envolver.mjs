#!/usr/bin/env node
/**
 * D-PROD-710 — `npm run i18n:envolver -- <dominio> <arquivo...>`: ajuda a levar uma tela para os catálogos.
 *
 * Envolve em `t()` os textos fixos que sabe reconhecer com segurança, dentro de função: texto sozinho no JSX, atributos
 * de texto, os dois lados de um `? :` nesses lugares e os campos de texto de objetos (`titulo`, `label`...). O texto em
 * português fica no lugar, ao lado da chave. O que mistura texto e valor não é tocado: sai na lista, para fazer à mão.
 *
 * No topo do arquivo o idioma ainda não foi lido, então o campo de texto vira `get titulo() { return t(...) }`: quem usa
 * não muda e o texto sai no idioma da hora. `--mapas=ROTULOS,NOMES` faz o mesmo com todos os valores dessas constantes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';
import { DOMINIOS, extrairCatalogo } from './lib.mjs';

const args = process.argv.slice(2);
const MAPAS = new Set((args.find((a) => a.startsWith('--mapas=')) ?? '').slice(8).split(',').filter(Boolean));
const [dominio, ...arquivos] = args.filter((a) => !a.startsWith('--'));
if (!DOMINIOS.includes(dominio) || !arquivos.length) {
  console.error(`uso: npm run i18n:envolver -- <${DOMINIOS.join('|')}> <arquivo...>`);
  process.exit(1);
}
const ATRIBUTOS = new Set(['aria-label', 'ariaLabel', 'alt', 'title', 'titulo', 'sub', 'subtitulo', 'subtitle', 'label', 'rotulo', 'placeholder', 'texto', 'mensagem', 'descricao', 'description', 'dica', 'vazio', 'emptyMessage', 'emptyText', 'textoVazio', 'submitLabel', 'cancelLabel', 'confirmLabel', 'cancelText', 'confirmText', 'rotuloConfirmar', 'rotuloCancelar', 'searchPlaceholder', 'ajuda', 'legenda', 'aviso', 'nome']);
const AVISOS = /^(toast|avisar|confirmar|notify|maikeNotify|alerta)$/;
/** Nome próprio não se traduz. */
const NOMES_PROPRIOS = new Set(['MAK Gestão', 'MAIKE', 'MAK IA']);
const TEM_LETRA = { test: (/** @type {string} */ x) => /[A-Za-zÀ-ÿ]{2,}/.test(x) && !NOMES_PROPRIOS.has(x.trim()) };

/** A constante do topo do arquivo em que o nó está. @param {ts.Node|undefined} no @returns {string} */
const constanteDe = (no) => {
  for (let x = no; x; x = x.parent) if (ts.isVariableDeclaration(x)) return x.name.getText();
  return '';
};

const { catalogo } = extrairCatalogo(process.cwd());
/** @type {Map<string, string>} texto → chave do domínio */
const chaveDoTexto = new Map(Object.entries(catalogo[dominio] ?? {}).map(([k, v]) => [v, k]));
const comuns = new Map(Object.entries(catalogo.common ?? {}).filter(([k]) => !/_(one|other)$/.test(k)).map(([k, v]) => [v, k]));
const usadas = new Set(Object.keys(catalogo[dominio] ?? {}));

/** @param {string} texto */
function chave(texto) {
  if (comuns.has(texto)) return `common.${comuns.get(texto)}`;
  const pronta = chaveDoTexto.get(texto);
  if (pronta) return `${dominio}.${pronta}`;
  const palavras = texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().toLowerCase().split(/\s+/).slice(0, 7);
  const base = palavras.map((p, i) => (i ? p[0].toUpperCase() + p.slice(1) : p)).join('') || 'texto';
  let nome = /^\d/.test(base) ? `n${base}` : base;
  for (let i = 2; usadas.has(nome); i += 1) nome = `${base}${i}`;
  usadas.add(nome);
  chaveDoTexto.set(texto, nome);
  return `${dominio}.${nome}`;
}

/** O que o React desenha de um JSXText. @param {string} bruto */
const textoDesenhado = (bruto) => bruto.split('\n').map((l, i, a) => (a.length === 1 ? l : i === 0 ? l.trimEnd() : i === a.length - 1 ? l.trimStart() : l.trim())).filter(Boolean).join(' ');

for (const arquivo of arquivos) {
  const codigo = readFileSync(arquivo, 'utf8');
  const arvore = ts.createSourceFile(arquivo, codigo, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  /** @type {{ de: number, ate: number, novo: string }[]} */
  const trocas = [];
  /** @type {string[]} */
  const mao = [];
  /** @param {ts.Node} no */
  const linha = (no) => arvore.getLineAndCharacterOfPosition(no.getStart()).line + 1;
  /** @param {string} s */
  const aspas = (s) => JSON.stringify(s);
  /** @param {ts.Expression} no */
  const envolver = (no) => {
    if (ts.isStringLiteral(no) || ts.isNoSubstitutionTemplateLiteral(no)) {
      if (TEM_LETRA.test(no.text)) trocas.push({ de: no.getStart(), ate: no.getEnd(), novo: `t(${aspas(chave(no.text))}, ${aspas(no.text)})` });
    } else if (ts.isConditionalExpression(no)) {
      envolver(no.whenTrue);
      envolver(no.whenFalse);
    } else if (ts.isParenthesizedExpression(no)) envolver(no.expression);
    else if (ts.isBinaryExpression(no) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(no.operatorToken.kind)) envolver(no.right);
    else if (ts.isTemplateExpression(no) && TEM_LETRA.test(no.head.text + no.templateSpans.map((s) => s.literal.text).join(' '))) mao.push(`${linha(no)}: ${no.getText().slice(0, 120)}`);
  };
  /** @param {ts.Node} no @param {boolean} emFuncao */
  const visitar = (no, emFuncao) => {
    const f = emFuncao || ts.isFunctionLike(no);
    if (ts.isCallExpression(no) && ts.isIdentifier(no.expression) && no.expression.text === 't') return;
    if (ts.isJsxText(no) && TEM_LETRA.test(no.text)) {
      const irmaos = no.parent.children.filter((c) => !(ts.isJsxText(c) && !c.text.trim()));
      const texto = textoDesenhado(no.text);
      const colado = irmaos.some((c) => c !== no && ts.isJsxExpression(c) && c.expression) && (/^\s/.test(texto) || /\s$/.test(texto) || irmaos.some((c) => ts.isJsxExpression(c) && (c.getEnd() === no.getFullStart() || c.getStart() === no.getEnd())));
      if (!f) mao.push(`${linha(no)}: fora de função: ${texto}`);
      else if (colado) mao.push(`${linha(no)}: ${no.parent.getText().replace(/\s+/g, ' ').slice(0, 160)}`);
      else {
        const ini = no.getFullStart() + (no.text.length - no.text.trimStart().length);
        const fim = no.getEnd() - (no.text.length - no.text.trimEnd().length);
        const limpo = texto.trim();
        trocas.push({ de: ini, ate: fim, novo: `{t(${aspas(chave(limpo))}, ${aspas(limpo)})}` });
      }
    } else if (ts.isJsxAttribute(no) && no.initializer && ATRIBUTOS.has(no.name.getText())) {
      if (ts.isStringLiteral(no.initializer)) {
        const x = no.initializer;
        if (f && TEM_LETRA.test(x.text)) trocas.push({ de: x.getStart(), ate: x.getEnd(), novo: `{t(${aspas(chave(x.text))}, ${aspas(x.text)})}` });
      } else if (f && ts.isJsxExpression(no.initializer) && no.initializer.expression) envolver(no.initializer.expression);
    } else if (f && ts.isJsxExpression(no) && no.expression && !ts.isJsxAttribute(no.parent)) envolver(no.expression);
    else if (ts.isPropertyAssignment(no) && (ATRIBUTOS.has(no.name.getText().replace(/['"]/g, '')) || MAPAS.has(constanteDe(no)))) {
      if (f) envolver(no.initializer);
      else if (ts.isStringLiteral(no.initializer) && TEM_LETRA.test(no.initializer.text)) {
        const x = no.initializer.text;
        trocas.push({ de: no.getStart(), ate: no.getEnd(), novo: `get ${no.name.getText()}() { return t(${aspas(chave(x))}, ${aspas(x)}); }` });
      }
    } else if (f && ts.isCallExpression(no) && AVISOS.test((ts.isPropertyAccessExpression(no.expression) ? no.expression.expression : no.expression).getText()) && no.arguments[0] && !ts.isObjectLiteralExpression(no.arguments[0])) envolver(no.arguments[0]);
    ts.forEachChild(no, (c) => visitar(c, f));
  };
  visitar(arvore, false);
  const unicas = [...new Map(trocas.map((x) => [x.de, x])).values()].sort((a, b) => b.de - a.de);
  let novo = codigo;
  for (const x of unicas) novo = novo.slice(0, x.de) + x.novo + novo.slice(x.ate);
  if (unicas.length && !/import\s*\{[^}]*\bt\b[^}]*\}\s*from\s*["']@\/lib\/i18n["']/.test(novo)) {
    const q = /from\s+'/.test(novo) && !/from\s+"/.test(novo) ? "'" : '"';
    const ultimo = arvore.statements.filter(ts.isImportDeclaration).at(-1);
    const semi = !ultimo || ultimo.getText().endsWith(';') ? ';' : '';
    const pos = ultimo ? ultimo.getEnd() : 0;
    // Os imports ficam antes de qualquer troca: a posição do original ainda vale.
    novo = `${novo.slice(0, pos)}${pos ? '\n' : ''}import { t } from ${q}@/lib/i18n${q}${semi}${pos ? '' : '\n'}${novo.slice(pos)}`;
  }
  if (novo !== codigo) writeFileSync(arquivo, novo);
  console.log(`${arquivo}: ${unicas.length} envolvido(s)${mao.length ? `\n  à mão:\n    ${mao.join('\n    ')}` : ''}`);
}
