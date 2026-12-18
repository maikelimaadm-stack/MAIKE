/**
 * D-PROD-624 — a OpenAI fica só no servidor: nenhum arquivo do app (src/, android/, ios/) importa o SDK `openai`
 * nem cita OPENAI_API_KEY, e nenhuma variável pública (VITE_*) carrega chave da OpenAI.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const PASTAS = ['src', 'android/app/src', 'ios/App/App'];
const EXT = /\.(js|jsx|mjs|cjs|ts|tsx|swift|kt|java|json|html)$/;

const arquivos = (dir) => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((nome) => {
    if (nome === 'node_modules' || nome.startsWith('.')) return [];
    const p = join(dir, nome);
    return statSync(p).isDirectory() ? arquivos(p) : EXT.test(nome) ? [p] : [];
  });
};

test('o app não importa o SDK da OpenAI nem cita a chave', () => {
  const achados = [];
  for (const f of PASTAS.flatMap(arquivos)) {
    const t = readFileSync(f, 'utf8');
    if (/from\s+['"]openai['"]|require\(\s*['"]openai['"]\s*\)|import\(\s*['"]openai['"]\s*\)/.test(t) || /OPENAI_API_KEY|VITE_OPENAI/.test(t)) achados.push(f);
  }
  assert.deepEqual(achados, []);
});

test('nenhuma variável pública de exemplo expõe chave da OpenAI', () => {
  for (const f of ['.env.example']) {
    if (!existsSync(f)) continue;
    assert.doesNotMatch(readFileSync(f, 'utf8'), /^\s*VITE_\w*OPENAI/m, f);
  }
});
