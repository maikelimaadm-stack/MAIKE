/**
 * Remove regras CSS repetidas SOMENTE quando for seguro (conservador):
 * mesmo contexto (cadeia de at-rules/keyframes/regra pai), mesmo seletor, mesmo corpo, e nenhuma
 * regra intermediária (na ordem real de cascata: src/index.css) declara propriedade em comum.
 * Fica a última (a posterior já vale). Ordem não provada => só lista.
 * Uso: node scripts/dev/resolver-css-repetido.mjs [--apply] [--json saida.json]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import postcss from 'postcss';
import { agruparRegras } from './css-repetido-lib.mjs';

const apply = process.argv.includes('--apply');
const jsonIdx = process.argv.indexOf('--json');
const jsonOut = jsonIdx > 0 ? process.argv[jsonIdx + 1] : null;
const files = [...new Set([
  ...execFileSync('git', ['ls-files'], { encoding: 'utf8' }).trim().split('\n'),
  ...execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean),
])].filter((f) => /^(src\/)/.test(f) && f.endsWith('.css'));

const { parsed, comContexto: groups } = agruparRegras(files);

// Ordem real de cascata: @import de src/index.css. Arquivo importado também por JS/outro CSS => ordem não provada.
const ordem = [...readFileSync('src/index.css', 'utf8').matchAll(/@import\s+"\.\/([^"]+)"/g)].map((m) => 'src/' + m[1]);
const importadoFora = (f) => {
  const base = f.split('/').pop();
  return execFileSync('git', ['grep', '-l', '-F', base, '--', 'src', ':!src/index.css'], { encoding: 'utf8' }).split('\n').filter(Boolean)
    .some((x) => readFileSync(x, 'utf8').split('\n').some((l) => /import|@import/.test(l) && l.includes(base)));
};
const provaOrdem = new Map();
const ordemProvada = (f) => {
  if (!provaOrdem.has(f)) { let ok = ordem.includes(f); try { if (ok && importadoFora(f)) ok = false; } catch { /* git grep sem resultado */ } provaOrdem.set(f, ok); }
  return provaOrdem.get(f);
};
const relacionada = (a, b) => a === b || a.startsWith(b + '-') || b.startsWith(a + '-') || a === 'all' || b === 'all';
const tocaEmComum = (props, x) => [...props].some((p) => !p.startsWith('--') ? [...x.props].some((q) => relacionada(p, q)) : x.props.has(p));
// regras em ordem global de cascata (só arquivos de ordem provada)
const global = ordem.filter((f) => parsed.has(f)).flatMap((f) => parsed.get(f).rules);
const posGlobal = new Map(global.map((r, i) => [r, i]));

const removed = [];
const remaining = [];
for (const occ of groups.values()) {
  if (occ.length < 2) continue;
  const motivos = [];
  // ordena por cascata quando todas têm ordem provada; senão mantém ordem de arquivo
  const todasProvadas = occ.every((o) => ordemProvada(o.file));
  const lista = todasProvadas ? [...occ].sort((x, y) => posGlobal.get(x) - posGlobal.get(y)) : occ;
  for (let i = 0; i < lista.length - 1; i++) {
    const a = lista[i];
    const b = lista[i + 1];
    if (a.file === b.file) {
      const { rules } = parsed.get(a.file);
      const conflito = rules.slice(a.idx + 1, b.idx).find((x) => x.ctx === a.ctx && !lista.includes(x) && tocaEmComum(a.props, x));
      if (conflito) motivos.push(`${a.file}:${a.line} e :${b.line} — regra intermediária (linha ${conflito.line}) declara propriedade em comum`);
      else { removed.push({ file: a.file, line: a.line, keptLine: b.line, selector: a.selector, ctx: a.ctx }); a.remove = true; }
    } else if (!todasProvadas) {
      motivos.push(`${a.file}:${a.line} e ${b.file}:${b.line} — ordem de importação não provada (arquivo importado fora de src/index.css)`);
    } else {
      const conflito = global.slice(posGlobal.get(a) + 1, posGlobal.get(b)).find((x) => !lista.includes(x) && tocaEmComum(a.props, x));
      if (conflito) motivos.push(`${a.file}:${a.line} e ${b.file}:${b.line} — regra intermediária (${conflito.file}:${conflito.line}) declara propriedade em comum`);
      else { removed.push({ file: a.file, line: a.line, keptFile: b.file, keptLine: b.line, selector: a.selector, ctx: a.ctx }); a.remove = true; }
    }
  }
  const surv = occ.filter((o) => !o.remove);
  if (surv.length > 1) remaining.push({ selector: surv[0].selector, ocorrencias: surv.map((o) => ({ file: o.file, line: o.line, ctx: o.ctx })), motivos: [...new Set(motivos)] });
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
