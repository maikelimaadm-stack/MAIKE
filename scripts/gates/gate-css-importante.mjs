#!/usr/bin/env node
/**
 * Gate: catraca de `!important` no CSS de `src/` (D-PROD-656).
 *
 * Cada `!important` novo obriga o próximo ajuste a usar outro, e a tela passa a depender da ordem dos arquivos.
 * Falha se a contagem passar do limite de config/css-importante.json. O limite só desce; subir é uma escolha
 * consciente, feita no próprio arquivo e explicada na PR.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';

const RAIZ = process.env.CSS_IMPORTANTE_ROOT || process.cwd();
const { maxImportante } = JSON.parse(readFileSync(`${RAIZ}/config/css-importante.json`, 'utf8'));

const arquivos = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--deduplicate', '--', 'src'], { cwd: RAIZ, encoding: 'utf8' })
  .split('\n')
  .filter((a) => a.endsWith('.css'));

/** @type {[string, number][]} */
const porArquivo = [];
for (const arquivo of arquivos) {
  let n = 0;
  let texto;
  try {
    texto = readFileSync(`${RAIZ}/${arquivo}`, 'utf8');
  } catch (erro) {
    // Apagado no disco e ainda no índice do git: não conta.
    if (/** @type {any} */ (erro)?.code === 'ENOENT') continue;
    throw erro;
  }
  postcss.parse(texto, { from: arquivo }).walk((no) => {
    if (no.type === 'decl' && no.important) n += 1;
    // `@apply … !important` também vence a cascata.
    if (no.type === 'atrule' && no.name === 'apply' && /!important\s*$/.test(no.params)) n += 1;
  });
  if (n) porArquivo.push([arquivo, n]);
}
const atual = porArquivo.reduce((t, [, n]) => t + n, 0);

if (atual > maxImportante) {
  const maiores = porArquivo.sort((a, b) => b[1] - a[1]).slice(0, 5).map(([a, n]) => `  ${n}  ${a}`).join('\n');
  console.error(
    `CSS-IMPORTANTE: ${atual} declarações com !important (limite ${maxImportante}).\n${maiores}\n` +
      'Prefira o token (--ds-*) ou a classe da peça. Se não houver outro jeito, suba o limite em config/css-importante.json e diga o motivo na PR.',
  );
  process.exit(1);
}
console.log(`gate:css-importante OK — ${atual} (limite ${maxImportante})${atual < maxImportante ? '; baixe o limite em config/css-importante.json' : ''}`);
