#!/usr/bin/env node
/**
 * Gate: todo arquivo de `backend/src` é carregado pelo servidor (D-PROD-704). `gate:source-closure` faz isso com `src/`;
 * aqui a conta parte das entradas do servidor (`server.js` e a função da hospedagem) e segue todos os imports, inclusive
 * o `import()`. O que fica de fora de propósito está em `config/backend-fora-do-servidor.json`, com o motivo; a lista é
 * exata nos dois sentidos.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildGraph, closureFrom, toRelative } from './lib/source-graph.mjs';

const CONFIG = 'config/backend-fora-do-servidor.json';
const raiz = process.env.BACKEND_ALCANCE_ROOT || process.cwd();
const { entradas, fora } = JSON.parse(readFileSync(join(raiz, CONFIG), 'utf8'));

const { files, graph } = buildGraph(join(raiz, 'backend/src'));
// A função da hospedagem mora fora de `backend/src`: entra no grafo só para se seguir o que ela importa.
for (const [arquivo, imports] of buildGraph(join(raiz, 'api')).graph) graph.set(arquivo, imports);
const alcancados = closureFrom(graph, entradas.map((e) => join(raiz, e)));

const falhas = entradas.filter((e) => !existsSync(join(raiz, e))).map((e) => `[ENTRADA] ${e} não existe`);
const permitidos = new Set();
for (const { motivo, arquivos } of fora) {
  if (!String(motivo ?? '').trim()) falhas.push(`[SEM-MOTIVO] ${arquivos.join(', ')}`);
  for (const a of arquivos) permitidos.add(a);
}
const deFora = files.filter((f) => !alcancados.has(f)).map((f) => toRelative(raiz, f)).sort();
for (const f of deFora) if (!permitidos.has(f)) falhas.push(`[SEM-USO] ${f}: o servidor não carrega este arquivo; ligue-o, apague-o ou diga o motivo em ${CONFIG}`);
for (const f of permitidos) if (!deFora.includes(f)) falhas.push(`[SOBRANDO] ${f}: o servidor já o carrega ou ele não existe mais; tire-o de ${CONFIG}`);

if (falhas.length) {
  console.error('gate:backend-alcance — FALHOU');
  for (const f of falhas) console.error(`  ${f}`);
  process.exit(1);
}
console.log(`gate:backend-alcance OK — ${files.length} arquivos, ${deFora.length} fora do servidor com motivo`);
