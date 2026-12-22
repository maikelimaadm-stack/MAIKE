/**
 * Dependências circulares entre arquivos (D-PROD-704): junta os arquivos que se importam em roda. Só conta import
 * ESTÁTICO: o `import()` é resolvido no uso, depois que todos já carregaram.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { toRelative, walkFiles } from './source-graph.mjs';

const EXTS = ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx'];
const ESTATICO = /(?:^|[\n;}])\s*(?:import|export)\s+(?:[\w$*\s{},]+?\s+from\s*)?(["'])([^"'\n]+)\1/g;
const semComentarios = (/** @type {string} */ s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, '');

/** @param {string} raiz @param {string} spec @param {string} de */
const resolver = (raiz, spec, de) => {
  const base = spec.startsWith('@/') ? join(raiz, 'src', spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(de), spec) : null;
  if (!base) return null;
  const limpa = base.replace(/\?.*$/, '');
  return [limpa, ...EXTS.map((e) => limpa + e), ...EXTS.map((e) => join(limpa, `index${e}`))].find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
};

/**
 * Os grupos de arquivos em ciclo (componentes fortemente conexos), com caminhos relativos e em ordem.
 * @param {string} raiz @param {string[]} pastas
 * @returns {{ arquivos: number, ciclos: string[][] }}
 */
export const acharCiclos = (raiz, pastas) => {
  const arquivos = pastas.flatMap((p) => walkFiles(join(raiz, p))).filter((f) => EXTS.some((e) => f.endsWith(e))).sort();
  const conjunto = new Set(arquivos);
  /** @type {Map<string, string[]>} */
  const vizinhos = new Map(arquivos.map((a) => {
    const alvos = [...semComentarios(readFileSync(a, 'utf8')).matchAll(ESTATICO)].map((m) => resolver(raiz, m[2], a));
    return [a, [...new Set(alvos.filter((x) => x && conjunto.has(x)))]];
  }));
  // Kosaraju, sem recursão: ordem de término e depois a volta no grafo invertido.
  const inverso = new Map(arquivos.map((a) => [a, /** @type {string[]} */ ([])]));
  for (const [de, lista] of vizinhos) for (const para of lista) inverso.get(para)?.push(de);
  const visitado = new Set();
  const termino = [];
  for (const inicio of arquivos) {
    if (visitado.has(inicio)) continue;
    visitado.add(inicio);
    /** @type {Array<[string, number]>} */
    const pilha = [[inicio, 0]];
    while (pilha.length) {
      const topo = pilha[pilha.length - 1];
      const proximo = (vizinhos.get(topo[0]) ?? [])[topo[1]];
      topo[1] += 1;
      if (proximo === undefined) { termino.push(topo[0]); pilha.pop(); }
      else if (!visitado.has(proximo)) { visitado.add(proximo); pilha.push([proximo, 0]); }
    }
  }
  const agrupado = new Set();
  const ciclos = [];
  for (const inicio of termino.reverse()) {
    if (agrupado.has(inicio)) continue;
    agrupado.add(inicio);
    const grupo = [inicio];
    for (let i = 0; i < grupo.length; i += 1) for (const v of inverso.get(grupo[i]) ?? []) if (!agrupado.has(v)) { agrupado.add(v); grupo.push(v); }
    if (grupo.length > 1 || vizinhos.get(inicio)?.includes(inicio)) ciclos.push(grupo.map((f) => toRelative(raiz, f)).sort());
  }
  return { arquivos: arquivos.length, ciclos: ciclos.sort((a, b) => a[0].localeCompare(b[0])) };
};
