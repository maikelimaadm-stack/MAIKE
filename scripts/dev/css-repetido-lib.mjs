/**
 * Repetição real de CSS = mesmo CONTEXTO + mesmo seletor + mesmo corpo.
 * Contexto = cadeia de at-rules (@media/@supports/@layer/@keyframes nome) e regras-pai.
 * Passos de @keyframes (from/to/0%) e regras iguais em @media diferentes NÃO são repetição.
 */
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import postcss from 'postcss';

export const contextoDe = (node) => {
  const partes = [];
  for (let p = node.parent; p && p.type !== 'root'; p = p.parent) partes.unshift(p.type === 'atrule' ? `@${p.name} ${p.params}` : p.selector);
  return partes.join(' > ');
};
export const corpoDe = (r) => r.nodes.filter((n) => n.type === 'decl').map((d) => `${d.prop}:${d.value}${d.important ? '!important' : ''}`).join(';');

/** Lê os arquivos e devolve { parsed, comContexto: Map, semContexto: Map } de ocorrências (ordem de arquivo). */
export function agruparRegras(files) {
  const parsed = new Map();
  const comContexto = new Map();
  const semContexto = new Map();
  const add = (m, k, o) => (m.get(k) || m.set(k, []).get(k)).push(o);
  for (const file of files) {
    const root = postcss.parse(readFileSync(file, 'utf8'), { from: file });
    const rules = [];
    root.walkRules((r) => {
      const body = corpoDe(r);
      if (!body) return;
      const o = { file, rule: r, line: r.source.start.line, ctx: contextoDe(r), selector: r.selector, body, idx: rules.length, props: new Set(r.nodes.filter((n) => n.type === 'decl').map((d) => d.prop)) };
      rules.push(o);
      add(semContexto, r.selector + '{' + body + '}', o);
      add(comContexto, o.ctx + '\u0000' + r.selector + '{' + body + '}', o);
    });
    parsed.set(file, { root, rules });
  }
  return { parsed, comContexto, semContexto };
}

/** Arquivos CSS de src/ (rastreados + novos), mesma seleção do inventário. */
export function arquivosCssSrc() {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  return [...new Set([...git('ls-files'), ...git('ls-files', '--others', '--exclude-standard')])].filter((f) => /^src\/.*\.css$/.test(f) && existsSync(f));
}
/** Contagem em processo (sem rodar o inventário inteiro). */
export function contarRepeticaoReal() {
  const { comContexto, semContexto } = agruparRegras(arquivosCssSrc());
  const n = (m) => [...m.values()].filter((g) => g.length > 1).length;
  return { exactRepeatedRules: n(comContexto), exactRepeatedRulesSemContexto: n(semContexto) };
}
