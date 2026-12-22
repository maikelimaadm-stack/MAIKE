#!/usr/bin/env node
/**
 * Gate: dependências circulares só diminuem (D-PROD-704). Dois arquivos que se importam em roda carregam numa ordem que
 * muda conforme quem chegou primeiro, e o erro só aparece em alguns casos. Os ciclos que já existem estão em
 * `config/ciclos-permitidos.json`; ciclo novo, ou arquivo novo num ciclo antigo, reprova. Resolveu um? Tire da lista.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { acharCiclos } from './lib/ciclos.mjs';

const CONFIG = 'config/ciclos-permitidos.json';
const raiz = process.env.CICLOS_ROOT || process.cwd();
const { pastas, ciclos: permitidos } = JSON.parse(readFileSync(join(raiz, CONFIG), 'utf8'));
const { arquivos, ciclos } = acharCiclos(raiz, pastas);

const novos = ciclos.filter((c) => !permitidos.some((p) => c.every((f) => p.includes(f))));
if (novos.length) {
  console.error('gate:ciclos — FALHOU: arquivos que se importam em roda');
  for (const c of novos) console.error(`  [CICLO-NOVO] ${c.join(' ↔ ')}`);
  console.error('Mova o que os dois usam para um terceiro arquivo, sem import de volta.');
  process.exit(1);
}
const resolvidos = permitidos.filter((p) => !ciclos.some((c) => c.every((f) => p.includes(f))));
if (resolvidos.length) {
  console.error(`gate:ciclos — FALHOU: estes ciclos já não existem; tire-os de ${CONFIG}`);
  for (const p of resolvidos) console.error(`  [CICLO-RESOLVIDO] ${p.join(' ↔ ')}`);
  process.exit(1);
}
console.log(`gate:ciclos OK — ${ciclos.length} ciclo(s) antigo(s), nenhum novo (${arquivos} arquivos)`);
