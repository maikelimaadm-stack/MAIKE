#!/usr/bin/env node
/**
 * Gate: a fronteira do módulo único (D-PROD-734). Fórmulas, automações, relatórios e Studio têm de rodar fora do MAIKE
 * trocando só a porta. Por isso:
 *  - `compartilhado/` não importa nada de fora dela, nem pacote;
 *  - em `backend/src/plataforma/`, só `porta/` importa o resto do servidor ou um pacote; o resto recebe a porta por
 *    parâmetro, e por isso também não a importa;
 *  - em `src/makStudio/` (quando existir), só `porta/` importa o resto do aplicativo.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { walkFiles } from './lib/source-graph.mjs';

const REGRAS = [
  { pasta: 'compartilhado', porta: null, podem: ['compartilhado'], pacotes: false },
  { pasta: 'backend/src/plataforma', porta: 'backend/src/plataforma/porta', podem: ['backend/src/plataforma', 'compartilhado'], pacotes: false },
  { pasta: 'src/makStudio', porta: 'src/makStudio/porta', podem: ['src/makStudio', 'compartilhado'], pacotes: true },
];
const raiz = process.env.FRONTEIRA_ROOT || process.cwd();
const IMPORTS = /(?:^|[\n;}])\s*(?:import|export)\s+(?:[\w$*\s{},]+?\s+from\s*)?(["'])([^"'\n]+)\1|\b(?:import|require)\s*\(\s*(?:(["'])([^"'\n]+)\3|([^)"'\s][^)]*))/g;
const semComentarios = (/** @type {string} */ s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, '');
const dentro = (/** @type {string} */ arquivo, /** @type {string} */ pasta) => arquivo === pasta || arquivo.startsWith(`${pasta}/`);

let vistos = 0;
const falhas = [];
for (const regra of REGRAS) {
  if (!existsSync(join(raiz, regra.pasta))) continue;
  for (const caminho of walkFiles(join(raiz, regra.pasta))) {
    const arquivo = relative(raiz, caminho).split(sep).join('/');
    if (!/\.(m?js|jsx|cjs)$/.test(arquivo) || (regra.porta && dentro(arquivo, regra.porta))) continue;
    vistos += 1;
    for (const m of semComentarios(readFileSync(caminho, 'utf8')).matchAll(IMPORTS)) {
      const spec = m[2] ?? m[4];
      if (!spec) { falhas.push(`${arquivo}: import montado em execução (${m[5].trim()}): escreva o caminho`); continue; }
      const local = spec.startsWith('.') ? resolve(dirname(caminho), spec) : spec.startsWith('@/') ? join(raiz, 'src', spec.slice(2)) : null;
      if (!local) {
        if (!regra.pacotes) falhas.push(`${arquivo}: importa o pacote "${spec}"`);
        continue;
      }
      const alvo = relative(raiz, local).split(sep).join('/');
      if (regra.porta && dentro(alvo, regra.porta)) falhas.push(`${arquivo}: importa a porta (${alvo}); receba-a por parâmetro`);
      else if (!regra.podem.some((p) => dentro(alvo, p))) falhas.push(`${arquivo}: importa ${alvo}, fora da fronteira`);
    }
  }
}
if (falhas.length) {
  console.error('gate:fronteira-plataforma — FALHOU: o módulo só fala com o MAIKE pela pasta porta/');
  for (const f of falhas) console.error(`  [FRONTEIRA] ${f}`);
  process.exit(1);
}
console.log(`gate:fronteira-plataforma OK — ${vistos} arquivo(s) sem depender do MAIKE`);
