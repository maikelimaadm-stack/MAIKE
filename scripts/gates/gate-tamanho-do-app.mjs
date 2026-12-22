#!/usr/bin/env node
/**
 * Gate: o app não engorda sem querer (D-PROD-704). Lê o build pronto (`dist/`) e compara, já comprimido (gzip), o que o
 * aparelho baixa: o que entra antes da primeira tela (o que o `index.html` pede), o maior pedaço de cada tela e o total.
 * Os limites estão em `config/tamanho-do-app.json`, com folga de uns 5%. Passou? Primeiro veja se algo pesado entrou no
 * pacote inicial (`import()` resolve); se o crescimento é de propósito, suba o limite na mesma PR e diga por quê.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const CONFIG = 'config/tamanho-do-app.json';
const raiz = process.env.TAMANHO_ROOT || process.cwd();
const dist = join(raiz, 'dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('gate:tamanho-do-app — FALHOU: não há build em dist/. Rode antes: npm run build');
  process.exit(1);
}

const kb = (/** @type {string} */ arquivo) => gzipSync(readFileSync(join(dist, arquivo))).length / 1024;
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const iniciais = [...new Set([...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]))];
const todos = readdirSync(join(dist, 'assets')).filter((f) => /\.(js|css)$/.test(f)).map((f) => ({ arquivo: `assets/${f}`, kb: kb(`assets/${f}`) }));
const soma = (/** @type {Array<{ kb: number }>} */ lista) => lista.reduce((t, x) => t + x.kb, 0);
const js = todos.filter((x) => x.arquivo.endsWith('.js'));
const css = todos.filter((x) => x.arquivo.endsWith('.css'));
const sobDemanda = js.filter((x) => !iniciais.includes(x.arquivo)).sort((a, b) => b.kb - a.kb);

/** @type {Record<string, number>} */
const medido = {
  js_inicial: soma(js.filter((x) => iniciais.includes(x.arquivo))),
  css_inicial: soma(css.filter((x) => iniciais.includes(x.arquivo))),
  maior_pedaco_js: sobDemanda[0]?.kb ?? 0,
  js_total: soma(js),
  css_total: soma(css),
};
const { limites_kb_gzip: limites } = JSON.parse(readFileSync(join(raiz, CONFIG), 'utf8'));
const linhas = Object.entries(medido).map(([nome, v]) => `${nome} ${v.toFixed(0)}/${limites[nome]} KB`);
const passou = Object.entries(medido).filter(([nome, v]) => !(v <= limites[nome]));
if (medido.js_inicial === 0) {
  console.error('gate:tamanho-do-app — FALHOU: não achei o JavaScript inicial no index.html');
  process.exit(1);
}
if (passou.length) {
  console.error(`gate:tamanho-do-app — FALHOU: ${passou.map(([nome]) => nome).join(', ')} passou do limite de ${CONFIG}`);
  for (const l of linhas) console.error(`  ${l}`);
  console.error(`  maiores pedaços: ${sobDemanda.slice(0, 5).map((x) => `${x.arquivo.slice(7)} ${x.kb.toFixed(0)} KB`).join(', ')}`);
  process.exit(1);
}
console.log(`gate:tamanho-do-app OK — ${linhas.join(', ')} (gzip)`);
