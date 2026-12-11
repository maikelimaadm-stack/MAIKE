/**
 * D-PROD-558 — o símbolo no botão da condição do filtro rápido usa as mesmas chaves dos operadores da lógica
 * (com, ter, mai, maie, men, mene). Antes as chaves eram outras e o botão mostrava "•".
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { operadoresParaTipo } from '@/components/cadastro/base1/cadastroColunaFiltroLogic';

const fonte = readFileSync(join(process.cwd(), 'src/components/cadastro/base1/FiltrosRapidos.jsx'), 'utf8');
const bloco = fonte.slice(fonte.indexOf('const SIMBOLO_OP = {'), fonte.indexOf('};', fonte.indexOf('const SIMBOLO_OP = {')));
const chaves = [...bloco.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]);

describe('D-PROD-558 — símbolo da condição do filtro', () => {
  it('todo operador de texto, número e data tem símbolo', () => {
    for (const tipo of ['texto', 'num', 'data']) {
      for (const [op] of operadoresParaTipo(tipo)) {
        if (op) expect(chaves, `${tipo}: ${op}`).toContain(op);
      }
    }
  });
  it('sem chaves que nenhum operador usa', () => {
    const usadas = new Set(['texto', 'num', 'data'].flatMap((t) => operadoresParaTipo(t).map(([op]) => op)));
    for (const k of chaves) expect(usadas.has(k), k).toBe(true);
  });
});
