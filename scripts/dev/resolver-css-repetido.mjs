/**
 * Remove regras CSS repetidas SOMENTE quando for seguro (conservador):
 * mesmo arquivo, mesmo contexto (at-rules/regra pai), mesmo seletor, mesmo corpo, e nenhuma
 * regra intermediária no mesmo arquivo/contexto declara propriedade em comum. Fica a última.
 * Grupos entre arquivos/contextos diferentes só são listados.
 * Uso: node scripts/dev/resolver-css-repetido.mjs [--apply] [--json saida.json]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import postcss from 'postcss';

const apply = process.argv.includes('--apply');
const jsonIdx = process.argv.indexOf('--json');
const jsonOut = jsonIdx > 0 ? process.argv[jsonIdx + 1] : null;
const files = [...new Set([
  ...execFileSync('git', ['ls-files'], { encoding: 'utf8' }).trim().split('\n'),
  ...execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
])].filter((f) => /^(src\/)/.test(f) && f.endsWith('.css'));

const ctxOf = (node) => {
  const parts = [];
  for (let p = node.parent; p && p.type !== 'root'; p = p.parent) parts.unshift(p.type === 'atrule' ? `@${p.name} ${p.params}` : p.selector);
  return parts.join(' > ');
};
const bodyOf = (r) => r.nodes.filter((n) => n.type === 'decl').map((d) => `${d.prop}:${d.value}${d.important ? '!important' : ''}`).join(';');

const parsed = new Map();
const groups = new Map(); // selector+body -> ocorrências (todas, na ordem de arquivo)
for (const file of files) {
  const root = postcss.parse(readFileSync(file, 'utf8'), { from: file });
  const rules = [];
  root.walkRules((r) => {
    const body = bodyOf(r);
    if (!body) return;
    const o = { file, rule: r, line: r.source.start.line, ctx: ctxOf(r), selector: r.selector, body, idx: rules.length, props: new Set(r.nodes.filter((n) => n.type === 'decl').map((d) => d.prop)) };
    rules.push(o);
    const k = r.selector + '{' + body + '}';
    (groups.get(k) || groups.set(k, []).get(k)).push(o);
  });
  parsed.set(file, { root, rules });
}

const removed = [];
const remaining = [];
for (const occ of groups.values()) {
  if (occ.length < 2) continue;
  const key = (o) => o.file + '|' + o.ctx;
  const sub = new Map();
  for (const o of occ) (sub.get(key(o)) || sub.set(key(o), []).get(key(o))).push(o);
  const motivos = [];
  for (const list of sub.values()) {
    if (list.length < 2) continue;
    const { rules } = parsed.get(list[0].file);
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i];
      const b = list[i + 1];
      const conflito = rules.slice(a.idx + 1, b.idx).find((x) => x.ctx === a.ctx && !list.includes(x) && [...a.props].some((p) => x.props.has(p)));
      if (conflito) motivos.push(`${a.file}:${a.line} e :${b.line} — regra intermediária (linha ${conflito.line}) declara propriedade em comum`);
      else { removed.push({ file: a.file, line: a.line, keptLine: b.line, selector: a.selector, ctx: a.ctx }); a.remove = true; }
    }
  }
  const surv = occ.filter((o) => !o.remove);
  if (surv.length > 1) {
    const arquivos = new Set(surv.map((o) => o.file));
    const ctxs = new Set(surv.map((o) => o.ctx));
    if (arquivos.size > 1) motivos.push('arquivos diferentes (não removido)');
    if (ctxs.size > 1) motivos.push('contextos diferentes (at-rule/regra pai)');
    remaining.push({ selector: surv[0].selector, ocorrencias: surv.map((o) => ({ file: o.file, line: o.line, ctx: o.ctx })), motivos: [...new Set(motivos)] });
  }
}

if (apply) {
  const porArquivo = new Map();
  for (const occ of groups.values()) for (const o of occ) if (o.remove) (porArquivo.get(o.file) || porArquivo.set(o.file, []).get(o.file)).push(o);
  for (const [file, list] of porArquivo) {
    const { root } = parsed.get(file);
    for (const o of list) {
      o.rule.replaceWith(postcss.comment({ text: ' regra repetida removida: idêntica mais adiante (MAIKE-G4-CSS-REPETIDO.md) ' }));
    }
    writeFileSync(file, root.toString());
  }
}
const out = { applied: apply, removed, remaining };
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(out, null, 2));
console.log(JSON.stringify({ applied: apply, removidas: removed.length, gruposRestantes: remaining.length }, null, 1));
