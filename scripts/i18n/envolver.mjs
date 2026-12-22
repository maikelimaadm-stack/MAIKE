#!/usr/bin/env node
/**
 * D-PROD-710 — `npm run i18n:envolver -- <dominio> <arquivo...>`: ajuda a levar uma tela para os catálogos.
 *
 * Envolve em `t()` os textos fixos que sabe reconhecer com segurança, dentro de função: texto sozinho no JSX, atributos
 * de texto, os dois lados de um `? :` nesses lugares e os campos de texto de objetos (`titulo`, `label`...). O texto em
 * português fica no lugar, ao lado da chave. Texto com valor no meio vira uma frase só com variáveis (`tn()` quando a frase
 * é do JSX), "1 dia / 2 dias" vira plural e a frase com um `? :` dentro vira duas frases. O que sobra sai na lista, para
 * fazer à mão.
 *
 * No topo do arquivo o idioma ainda não foi lido, então o campo de texto vira `get titulo() { return t(...) }`: quem usa
 * não muda e o texto sai no idioma da hora. `--mapas=ROTULOS,NOMES` faz o mesmo com todos os valores dessas constantes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';
import { DOMINIOS, arquivosDeCodigo, extrairCatalogo } from './lib.mjs';

const args = process.argv.slice(2);
const MAPAS = new Set((args.find((a) => a.startsWith('--mapas=')) ?? '').slice(8).split(',').filter(Boolean));
const [dominio, ...arquivos] = args.filter((a) => !a.startsWith('--'));
if (!DOMINIOS.includes(dominio) || !arquivos.length) {
  console.error(`uso: npm run i18n:envolver -- <${DOMINIOS.join('|')}> <arquivo...>`);
  process.exit(1);
}
const ATRIBUTOS = new Set(['aria-label', 'ariaLabel', 'alt', 'title', 'titulo', 'sub', 'subtitulo', 'subtitle', 'label', 'rotulo', 'placeholder', 'texto', 'mensagem', 'descricao', 'description', 'dica', 'vazio', 'emptyMessage', 'emptyText', 'textoVazio', 'submitLabel', 'cancelLabel', 'confirmLabel', 'cancelText', 'confirmText', 'rotuloConfirmar', 'rotuloCancelar', 'searchPlaceholder', 'ajuda', 'legenda', 'aviso', 'nome', 'textoConfirmar', 'textoCancelar', 'textoAcao', 'textoEnviando', 'createLabel', 'createNewLabel', 'workspaceTitle', 'rotuloBotao', 'sourceLabel', 'singular', 'curto', 'detalhe', 'frase', 'pergunta', 'rotuloTipo']);
const AVISOS = /^(toast|avisar|confirmar|notify|maikeNotify|alerta)$/;
/** Funções que recebem texto pronto em qualquer posição; id e nome de campo, em minúscula, ficam como estão. */
const RECEBEM_TEXTO = /^(notify(Warning|Success|Error|Info)|getApiErrorMessage|mensagem(Erro|DoErro|Falha)\w*|tratarErro\w*|confirmarExclusao|set(Erro|Aviso)\w*|campo|linha|item|mostrar|comAviso|nada|recusa|indisponivel|naoDaMais|erroDe|erroDaTarefa|linkVersao|concluirComando|campoDeEscolha|showRequiredPopup|openPermissionDialog)$/;
/** Constante, variável ou função cujo nome diz que guarda texto de tela. */
const GUARDA_TEXTO = {
  test: (/** @type {string} */ nome) => nome.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_.]+/).some((p) => /^(rotulos?|titulos?|textos?|labels?|frases?|avisos?|mensage(m|ns)|legendas?|subtitulos?|dicas?|vazios?)$/.test(p)),
};
/** Texto que vai para o banco ou para a fila: fica em português. */
const GRAVADOS = /^(observacoes|observacao\w*)$/;
/** Nome próprio não se traduz. */
const NOMES_PROPRIOS = new Set(['MAK Gestão', 'MAIKE', 'MAK IA']);
const TEM_LETRA = { test: (/** @type {string} */ x) => /[A-Za-zÀ-ÿ]{2,}/.test(x) && !NOMES_PROPRIOS.has(x.trim()) };

/** A constante do topo do arquivo em que o nó está. @param {ts.Node|undefined} no @returns {string} */
const constanteDe = (no) => {
  for (let x = no; x; x = x.parent) if (ts.isVariableDeclaration(x)) return x.name.getText();
  return '';
};

/** O nome da função mais próxima. @param {ts.Node|undefined} no @returns {string} */
const funcaoDe = (no) => {
  for (let x = no; x; x = x.parent) {
    if (!ts.isFunctionLike(x)) continue;
    if (x.name) return x.name.getText();
    const p = x.parent;
    return ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) ? p.name.getText() : '';
  }
  return '';
};

const { catalogo } = extrairCatalogo(process.cwd());
/** @type {Map<string, string>} texto → chave do domínio */
const chaveDoTexto = new Map(Object.entries(catalogo[dominio] ?? {}).map(([k, v]) => [v, k]));
const comuns = new Map(Object.entries(catalogo.common ?? {}).filter(([k]) => !/_(one|other)$/.test(k)).map(([k, v]) => [v, k]));
const usadas = new Set(Object.keys(catalogo[dominio] ?? {}));

/** @param {string} texto @param {string} [identidade] o texto inteiro, quando a chave é de um plural */
function chave(texto, identidade = texto) {
  if (identidade === texto && comuns.has(texto)) return `common.${comuns.get(texto)}`;
  const pronta = chaveDoTexto.get(identidade);
  if (pronta) return `${dominio}.${pronta}`;
  const palavras = texto.replace(/\{\{\w+\}\}/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().toLowerCase().split(/\s+/).slice(0, 7);
  const base = palavras.map((p, i) => (i ? p[0].toUpperCase() + p.slice(1) : p)).join('') || 'texto';
  let nome = /^\d/.test(base) ? `n${base}` : base;
  for (let i = 2; usadas.has(nome); i += 1) nome = `${base}${i}`;
  usadas.add(nome);
  chaveDoTexto.set(identidade, nome);
  return `${dominio}.${nome}`;
}

/** O que o React desenha de um JSXText. @param {string} bruto */
const textoDesenhado = (bruto) => bruto.replace(/&(quot|gt|lt|amp|nbsp);/g, (_, e) => ({ quot: '"', gt: '>', lt: '<', amp: '&', nbsp: '\u00a0' })[/** @type {'quot'} */ (e)]).split('\n').map((l, i, a) => (a.length === 1 ? l : i === 0 ? l.trimEnd() : i === a.length - 1 ? l.trimStart() : l.trim())).filter(Boolean).join(' ');

/** Só a medida, sem palavra: fica igual em todo idioma. */
const SO_MEDIDA = /^[\s\d.,;:()/%·×=+–—-]*(?:\{\{\w+\}\}|kg|ha|km|mm|cm|cab|ac|lb|min|MB|KB|px|UA|PV|CPF|CNPJ|QR|GPS|ID|[\s\d.,;:()/%·×=+–—-])*$/;
/** Frase pronta que uma regra devolve: começa com maiúscula e termina como frase, ou é comprida. @param {string} x */
const E_FRASE = (x) => /^[A-ZÀ-Ý"“]/.test(x) && /\s/.test(x.trim()) && (/[.?!…]$/.test(x.trim()) || x.trim().split(/\s+/).length >= 4) && !/^(SELECT|INSERT|UPDATE|DELETE|M\d|GMT)\b/.test(x);
/** Rótulo: começa com maiúscula, ou tem espaço e acento. @param {string} x */
const E_ROTULO = (x) => /^["“(]?[A-ZÀ-Ý]/.test(x) || (/\s/.test(x.trim()) && /[à-ý]/.test(x));
const temTexto = (/** @type {string} */ x) => TEM_LETRA.test(x.replace(/\{\{\w+\}\}/g, ' ')) && !SO_MEDIDA.test(x) && !/^(rgba?|hsla?|var|url|calc|translate\w*|scale|M)\(|^#|^https?:|^[A-Z0-9]+(_[A-Z0-9]+)+$|^[\w{}]+(\.[\w{}]+)+$/.test(x.trim());

/** Nome de variável para uma expressão. @param {ts.Expression} e @returns {string} */
const nomeDaVariavel = (e) => {
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text === 'length' ? `n${maiuscula(nomeDaVariavel(e.expression))}` : e.name.text;
  const arg = ts.isCallExpression(e) ? e.arguments.find((a) => !ts.isLiteralExpression(a) && !ts.isFunctionLike(a)) : undefined;
  if (ts.isCallExpression(e)) return arg ? nomeDaVariavel(arg) : ts.isPropertyAccessExpression(e.expression) ? nomeDaVariavel(e.expression.expression) : 'valor';
  if (ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e)) return nomeDaVariavel(e.expression);
  if (ts.isBinaryExpression(e) || ts.isElementAccessExpression(e)) return nomeDaVariavel(ts.isBinaryExpression(e) ? e.left : e.expression);
  if (ts.isAwaitExpression(e) || ts.isAsExpression(e)) return nomeDaVariavel(e.expression);
  return 'valor';
};
const maiuscula = (/** @type {string} */ x) => x[0].toUpperCase() + x.slice(1);

/** As constantes de texto do topo dos arquivos (`const NADA = "Nada foi gravado."`): nome → texto. @type {Map<string, Set<string>>} */
const constantesExportadas = new Map();
/** @param {ts.SourceFile} arvore @param {boolean} soExportadas @returns {[string, string][]} */
const constantesDeTexto = (arvore, soExportadas) => arvore.statements.filter(ts.isVariableStatement)
  .filter((s) => !soExportadas || s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
  .flatMap((s) => s.declarationList.declarations)
  .filter((d) => ts.isIdentifier(d.name) && d.initializer && (ts.isStringLiteral(d.initializer) || ts.isNoSubstitutionTemplateLiteral(d.initializer)) && temTexto(d.initializer.text) && E_FRASE(d.initializer.text))
  .map((d) => [d.name.getText(), /** @type {ts.StringLiteral} */ (d.initializer).text]);
for (const f of arquivosDeCodigo('src')) {
  const arvore = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  for (const [n, x] of constantesDeTexto(arvore, true)) constantesExportadas.set(n, (constantesExportadas.get(n) ?? new Set()).add(x));
}

for (const arquivo of arquivos) {
  const codigo = readFileSync(arquivo, 'utf8');
  const arvore = ts.createSourceFile(arquivo, codigo, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  /** Texto fixo atrás de um nome, deste arquivo ou importado. @type {Map<string, string>} */
  const constantes = new Map(constantesDeTexto(arvore, false));
  for (const s of arvore.statements.filter(ts.isImportDeclaration)) {
    const nomes = s.importClause?.namedBindings;
    if (nomes && ts.isNamedImports(nomes)) for (const e of nomes.elements) {
      const x = constantesExportadas.get(e.name.text);
      if (!e.propertyName && x?.size === 1) constantes.set(e.name.text, [...x][0]);
    }
  }
  /** @type {{ de: number, ate: number, novo: () => string }[]} */
  const trocas = [];
  /** @type {string[]} */
  const mao = [];
  let usaTn = false;
  let usaT = false;
  /** @param {ts.Node} no */
  const linha = (no) => arvore.getLineAndCharacterOfPosition(no.getStart()).line + 1;
  /** @param {string} s */
  const aspas = (s) => JSON.stringify(s);
  /** O trecho com as trocas de dentro já feitas. @param {number} de @param {number} ate */
  const trecho = (de, ate) => {
    const dentro = [...new Map(trocas.filter((x) => x.de >= de && x.ate <= ate).map((x) => [`${x.de}:${x.ate}`, x])).values()]
      .filter((x, _, todas) => !todas.some((y) => y !== x && y.de <= x.de && y.ate >= x.ate && (y.de !== x.de || y.ate !== x.ate)))
      .sort((a, b) => b.de - a.de);
    let s = codigo.slice(de, ate);
    for (const x of dentro) s = s.slice(0, x.de - de) + x.novo() + s.slice(x.ate - de);
    return s;
  };
  /** @param {string} texto */
  const chamada = (texto) => {
    usaT = true;
    return `t(${aspas(chave(texto))}, ${aspas(texto)})`;
  };

  /**
   * Uma frase com valores: partes fixas e expressões. Devolve a chamada, ou `null` quando só dá para fazer à mão.
   * @param {(string | ts.Expression)[]} partes @param {'t'|'tn'} fn @returns {(() => string)|null}
   */
  const frase = (partes, fn) => {
    const conds = partes.filter((p) => typeof p !== 'string' && ts.isConditionalExpression(semParenteses(p)) && [semParenteses(p).whenTrue, semParenteses(p).whenFalse].some((r) => temLiteral(r)));
    const outros = partes.filter((p) => typeof p !== 'string' && !conds.includes(p));
    // Palavra reserva no meio da frase (`nome || "um pasto"`): ela ganha a chave dela.
    for (const p of outros) if (typeof p !== 'string' && temLiteral(p)) envolver(p);
    if (conds.length) {
      const testes = new Set(conds.map((c) => semParenteses(c).condition.getText()));
      if (testes.size !== 1) return comValores(partes, fn);
      const c0 = semParenteses(conds[0]).condition;
      /** @param {boolean} lado @returns {(string | ts.Expression)[]|null} */
      const ramo = (lado) => {
        /** @type {(string | ts.Expression)[]} */
        const r = [];
        for (const p of partes) {
          if (!conds.includes(p)) { r.push(p); continue; }
          const v = semParenteses(lado ? semParenteses(p).whenTrue : semParenteses(p).whenFalse);
          if (ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v)) r.push(v.text);
          else if (ts.isTemplateExpression(v)) r.push(...partesDoMolde(v));
          else if (v.kind === ts.SyntaxKind.NullKeyword && fn === 'tn') r.push('');
          else if (temLiteral(v) || fn === 'tn') return null;
          else r.push(v);
        }
        return r;
      };
      const [sim, nao] = [ramo(true), ramo(false)];
      if (!sim || !nao) return comValores(partes, fn);
      const um = ts.isBinaryExpression(c0) && c0.right.getText() === '1' && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(c0.operatorToken.kind);
      if (um) {
        const igual = c0.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken;
        const conta = c0.left.getText();
        const a = montar(igual ? sim : nao, conta);
        const b = montar(igual ? nao : sim, conta);
        if (!temTexto(b.texto)) return comValores(partes, fn);
        return () => {
          usaT ||= fn === 't';
          usaTn ||= fn === 'tn';
          const vars = { ...a.vars, ...b.vars };
          return `${fn}(${aspas(chave(b.texto, `${a.texto}|${b.texto}`))}, { one: ${aspas(a.texto)}, other: ${aspas(b.texto)} }, ${objeto({ count: c0.left, ...vars })})`;
        };
      }
      const [x, y] = [montar(sim), montar(nao)];
      const um1 = (/** @type {{ texto: string, vars: any }} */ m) => () => (temTexto(m.texto) ? escrita(m, fn) : literalDe(m));
      if (![x, y].some((m) => temTexto(m.texto)) || [x, y].some((m) => !temTexto(m.texto) && Object.keys(m.vars).length)) return comValores(partes, fn);
      return () => `${fn === 't' && !partes.solta ? '(' : ''}${trecho(c0.getStart(), c0.getEnd())} ? ${um1(x)()} : ${um1(y)()}${fn === 't' && !partes.solta ? ')' : ''}`;
    }
    return comValores(partes, fn);
  };
  /** A frase com cada valor numa variável; o que o valor escreve ganha a chave dele. @param {(string | ts.Expression)[]} partes @param {'t'|'tn'} fn @returns {(() => string)|null} */
  const comValores = (partes, fn) => {
    const m = montar(partes);
    if (!temTexto(m.texto)) return null;
    for (const p of Object.values(m.vars)) envolver(p);
    return () => escrita(m, fn);
  };
  const literalDe = (/** @type {{ texto: string }} */ m) => aspas(m.texto);
  /** @param {{ texto: string, vars: Record<string, ts.Expression> }} m @param {'t'|'tn'} fn */
  const escrita = (m, fn) => {
    if (!Object.keys(m.vars).length) return chamada(m.texto);
    if (fn === 't') usaT = true;
    else usaTn = true;
    return `${fn}(${aspas(chave(m.texto))}, ${aspas(m.texto)}, ${objeto(m.vars)})`;
  };
  /** @param {Record<string, ts.Expression>} vars */
  const objeto = (vars) => `{ ${Object.entries(vars).map(([k, e]) => { const v = trecho(e.getStart(), e.getEnd()); return v === k ? k : `${k}: ${v}`; }).join(', ')} }`;
  /** @param {(string | ts.Expression)[]} partes @param {string} [conta] */
  const montar = (partes, conta) => {
    /** @type {Record<string, ts.Expression>} */
    const vars = {};
    let texto = '';
    for (const p of partes) {
      if (typeof p === 'string') { texto += p; continue; }
      if (conta && p.getText() === conta) { texto += '{{count}}'; continue; }
      const base = nomeDaVariavel(p).replace(/[^\w]/g, '') || 'valor';
      let nome = base === 'count' ? 'valor' : base;
      for (let i = 2; vars[nome] && vars[nome].getText() !== p.getText(); i += 1) nome = `${base}${i}`;
      vars[nome] = p;
      texto += `{{${nome}}}`;
    }
    return { texto, vars };
  };
  /** @param {ts.Expression} e @returns {any} */
  const semParenteses = (e) => (ts.isParenthesizedExpression(e) ? semParenteses(e.expression) : e);
  /** A expressão escreve palavra? @param {ts.Node} no */
  const temLiteral = (no) => {
    let tem = false;
    /** @param {ts.Node} x */
    const olhar = (x) => {
      if (tem) return;
      if (ts.isObjectLiteralExpression(x) || ts.isElementAccessExpression(x)) return;
      if (ts.isCallExpression(x)) { x.arguments.filter((a) => !ts.isStringLiteral(a)).forEach(olhar); olhar(x.expression); return; }
      if (ts.isBinaryExpression(x) && /^(===|!==|==|!=|in|instanceof)$/.test(x.operatorToken.getText())) return;
      if ((ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x)) && /[A-Za-zÀ-ÿ]/.test(x.text)) tem = true;
      else if (ts.isTemplateExpression(x) && /[A-Za-zÀ-ÿ]/.test(x.head.text + x.templateSpans.map((s) => s.literal.text).join(''))) tem = true;
      else ts.forEachChild(x, olhar);
    };
    olhar(no);
    return tem;
  };
  /** @param {ts.TemplateExpression} no @returns {(string | ts.Expression)[]} */
  const partesDoMolde = (no) => [no.head.text, ...no.templateSpans.flatMap((s) => [ts.isIdentifier(s.expression) ? constantes.get(s.expression.text) ?? s.expression : s.expression, s.literal.text])];

  /** @param {ts.Expression} no @param {(x: string) => boolean} [serve] */
  const envolver = (no, serve = temTexto) => {
    if (ts.isIdentifier(no) && constantes.has(no.text)) trocas.push({ de: no.getStart(), ate: no.getEnd(), novo: () => chamada(/** @type {string} */ (constantes.get(no.text))) });
    else if (ts.isStringLiteral(no) || ts.isNoSubstitutionTemplateLiteral(no)) {
      if (serve(no.text) && temTexto(no.text)) trocas.push({ de: no.getStart(), ate: no.getEnd(), novo: () => chamada(no.text) });
    } else if (ts.isConditionalExpression(no)) {
      envolver(no.whenTrue, serve);
      envolver(no.whenFalse, serve);
    } else if (ts.isParenthesizedExpression(no)) envolver(no.expression, serve);
    else if (ts.isBinaryExpression(no) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(no.operatorToken.kind)) envolver(no.right, serve);
    else if (ts.isTemplateExpression(no)) {
      const cru = partesDoMolde(no).map((p) => (typeof p === 'string' ? p : ' ')).join('');
      if (!temTexto(cru) || !serve(no.head.text.trim() ? cru : `X${cru}`)) return;
      const f = frase(partesDoMolde(no), 't');
      if (f) trocas.push({ de: no.getStart(), ate: no.getEnd(), novo: f });
      else mao.push(`${linha(no)}: ${no.getText().slice(0, 160)}`);
    }
  };

  /** O filho do JSX é texto? @param {ts.Node} c */
  const vazio = (c) => ts.isJsxExpression(c) && !c.expression;
  /** Trechos de texto e valor encostados viram uma frase. @param {ts.JsxElement|ts.JsxFragment} pai */
  const filhos = (pai) => {
    /** @type {(ts.JsxText|ts.JsxExpression)[][]} */
    const grupos = [];
    let atual = /** @type {any[]} */ ([]);
    const fechar = () => { if (atual.length) grupos.push(atual); atual = []; };
    for (const c of pai.children) {
      if (vazio(c)) { fechar(); continue; }
      if (ts.isJsxText(c)) {
        if (!c.text.trim()) { if (/\n/.test(c.text)) fechar(); else if (atual.length) atual.push(c); continue; }
        if (/^\s*\n/.test(c.text)) fechar();
        atual.push(c);
        if (/\n\s*$/.test(c.text)) fechar();
      } else if (ts.isJsxExpression(c)) atual.push(c);
      else fechar();
    }
    fechar();
    for (const g of grupos) {
      while (g.length && ts.isJsxText(g.at(-1)) && !g.at(-1).text.trim()) g.pop();
      const textos = g.filter((c) => ts.isJsxText(c));
      if (textos.some((c) => /&#?\w+;/.test(textoDesenhado(c.text)))) {
        mao.push(`${linha(g[0])}: entidade HTML: ${codigo.slice(g[0].getStart(), g.at(-1).getEnd()).replace(/\s+/g, ' ').slice(0, 160)}`);
        continue;
      }
      if (!textos.some((c) => temTexto(textoDesenhado(c.text)))) continue;
      if (g.length === 1) {
        const no = g[0];
        const ini = no.getFullStart() + (no.text.length - no.text.trimStart().length);
        const fim = no.getEnd() - (no.text.length - no.text.trimEnd().length);
        trocas.push({ de: ini, ate: fim, novo: () => `{${chamada(textoDesenhado(no.text).trim())}}` });
        continue;
      }
      const partes = g.map((c) => (ts.isJsxText(c) ? textoDesenhado(c.text) : /** @type {ts.Expression} */ (c.expression)));
      if (typeof partes[0] === 'string') partes[0] = partes[0].trimStart();
      const ultimo = partes.at(-1);
      if (typeof ultimo === 'string') partes[partes.length - 1] = ultimo.trimEnd();
      // @ts-ignore marca: a condição fica solta dentro das chaves do JSX
      partes.solta = true;
      const f = frase(partes, 'tn');
      const de0 = ts.isJsxText(g[0]) ? g[0].getFullStart() + (g[0].text.length - g[0].text.trimStart().length) : g[0].getStart();
      const u = g.at(-1);
      const ate0 = ts.isJsxText(u) ? u.getEnd() - (u.text.length - u.text.trimEnd().length) : u.getEnd();
      if (f) trocas.push({ de: de0, ate: ate0, novo: () => `{${f()}}` });
      else mao.push(`${linha(g[0])}: ${codigo.slice(de0, ate0).replace(/\s+/g, ' ').slice(0, 160)}`);
    }
  };

  /** @param {ts.Node} no @param {boolean} emFuncao */
  const visitar = (no, emFuncao) => {
    const f = emFuncao || ts.isFunctionLike(no);
    if (ts.isCallExpression(no) && ts.isIdentifier(no.expression) && ['t', 'tn'].includes(no.expression.text)) return;
    if ((ts.isJsxElement(no) || ts.isJsxFragment(no)) && f) filhos(no);
    if (ts.isJsxText(no)) {
      if (!f && temTexto(no.text)) mao.push(`${linha(no)}: fora de função: ${no.text.trim()}`);
    } else if (ts.isJsxAttribute(no) && no.initializer && ATRIBUTOS.has(no.name.getText())) {
      if (ts.isStringLiteral(no.initializer)) {
        const x = no.initializer;
        if (f && temTexto(x.text)) trocas.push({ de: x.getStart(), ate: x.getEnd(), novo: () => `{${chamada(x.text)}}` });
      } else if (f && ts.isJsxExpression(no.initializer) && no.initializer.expression) envolver(no.initializer.expression);
    } else if (f && ts.isJsxExpression(no) && no.expression && !ts.isJsxAttribute(no.parent)) envolver(no.expression);
    else if (ts.isPropertyAssignment(no) && GRAVADOS.test(no.name.getText())) return;
    else if (ts.isPropertyAssignment(no) && no.name.getText() === 'nome') {
      if (f) envolver(no.initializer, E_ROTULO);
    } else if (ts.isPropertyAssignment(no) && (ATRIBUTOS.has(no.name.getText().replace(/['"]/g, '')) || MAPAS.has(constanteDe(no)) || (!f && GUARDA_TEXTO.test(constanteDe(no)) && ts.isStringLiteral(no.initializer) && E_ROTULO(no.initializer.text)))) {
      if (f) envolver(no.initializer);
      else if (ts.isStringLiteral(no.initializer) && temTexto(no.initializer.text)) {
        const x = no.initializer.text;
        trocas.push({ de: no.getStart(), ate: no.getEnd(), novo: () => `get ${no.name.getText()}() { return ${chamada(x)}; }` });
      }
    } else if (ts.isPropertyAssignment(no)) {
      if (f) envolver(no.initializer, E_FRASE);
      else if (ts.isStringLiteral(no.initializer) && E_FRASE(no.initializer.text) && temTexto(no.initializer.text)) {
        const x = no.initializer.text;
        trocas.push({ de: no.getStart(), ate: no.getEnd(), novo: () => `get ${no.name.getText()}() { return ${chamada(x)}; }` });
      }
    } else if (f && ts.isReturnStatement(no) && no.expression) envolver(no.expression, GUARDA_TEXTO.test(funcaoDe(no)) ? E_ROTULO : E_FRASE);
    else if (f && ts.isArrowFunction(no) && !ts.isBlock(no.body)) envolver(no.body, GUARDA_TEXTO.test(funcaoDe(no)) ? E_ROTULO : E_FRASE);
    else if (f && ts.isVariableDeclaration(no) && no.initializer) envolver(no.initializer, GUARDA_TEXTO.test(no.name.getText()) ? E_ROTULO : E_FRASE);
    else if (f && (ts.isBindingElement(no) || ts.isParameter(no)) && no.initializer && ts.isIdentifier(no.name) && (ATRIBUTOS.has(no.name.text) || GUARDA_TEXTO.test(no.name.text))) envolver(no.initializer, E_ROTULO);
    else if (f && ts.isBinaryExpression(no) && no.operatorToken.kind === ts.SyntaxKind.EqualsToken) envolver(no.right, GUARDA_TEXTO.test(no.left.getText()) ? E_ROTULO : E_FRASE);
    else if (f && ts.isCallExpression(no)) {
      const quem = (ts.isPropertyAccessExpression(no.expression) ? no.expression.expression : no.expression).getText();
      if (AVISOS.test(quem) && no.arguments[0] && !ts.isObjectLiteralExpression(no.arguments[0])) envolver(no.arguments[0]);
      else if (RECEBEM_TEXTO.test(quem)) for (const a of no.arguments) envolver(a, E_ROTULO);
      else if (ts.isPropertyAccessExpression(no.expression) && no.expression.name.text === 'push' || /^set[A-Z]\w*(Erro|Aviso|Mensagem|Motivo)/.test(quem)) for (const a of no.arguments) envolver(a, E_FRASE);
    }
    if (f && ts.isNewExpression(no) && /Error$|Erro$/.test(no.expression.getText())) for (const a of no.arguments ?? []) envolver(a, E_FRASE);
    ts.forEachChild(no, (c) => visitar(c, f));
  };
  visitar(arvore, false);
  let novo = trecho(0, codigo.length);
  const quer = [usaT && 't', usaTn && 'tn'].filter(Boolean);
  if (quer.length) {
    const re = /import\s*\{([^}]*)\}\s*from\s*(["'])(@\/lib\/i18n|[./]+\/i18n\/estado\.js)\2/;
    const ja = re.exec(novo);
    if (ja) {
      const nomes = [...new Set([...ja[1].split(',').map((x) => x.trim()).filter(Boolean), ...quer])];
      novo = novo.replace(re, `import { ${nomes.join(', ')} } from ${ja[2]}${ja[3]}${ja[2]}`);
    } else {
      const q = /from\s+'/.test(novo) && !/from\s+"/.test(novo) ? "'" : '"';
      const primeira = Math.min(...trocas.map((x) => x.de));
      const ultimo = arvore.statements.filter((x) => ts.isImportDeclaration(x) && x.getEnd() < primeira).at(-1);
      const semi = !ultimo || ultimo.getText().endsWith(';') ? ';' : '';
      const pos = ultimo ? ultimo.getEnd() : 0;
      const linhaNova = `import { ${quer.join(', ')} } from ${q}@/lib/i18n${q}${semi}`;
      novo = pos ? `${novo.slice(0, pos)}\n${linhaNova}${novo.slice(pos)}` : `${linhaNova}\n${novo}`;
    }
  }
  if (novo !== codigo) writeFileSync(arquivo, novo);
  const n = trocas.length;
  console.log(`${arquivo}: ${n} envolvido(s)${mao.length ? `\n  à mão:\n    ${mao.join('\n    ')}` : ''}`);
}
