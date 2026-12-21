/**
 * Base compartilhada — ordem de cálculo entre definições (indicador que usa indicador, campo calculado que usa campo).
 */

/**
 * Ordena pelas dependências e acha referência circular. Dependência que não está no mapa volta em `desconhecidas`.
 * @param {Record<string, readonly string[]>} mapa  id → ids de que ele depende
 * @returns {{ ok: boolean, ordem: string[], ciclo: string[]|null, desconhecidas: string[] }}
 */
export const ordenarDependencias = (mapa) => {
  const ordem = [];
  const estado = new Map();
  const desconhecidas = new Set();
  // Pilha explícita: uma cadeia longa não estoura a pilha de chamadas.
  for (const raiz of Object.keys(mapa).sort()) {
    if (estado.has(raiz)) continue;
    const trilha = [{ id: raiz, i: 0 }];
    estado.set(raiz, 'aberto');
    while (trilha.length) {
      const topo = trilha[trilha.length - 1];
      const deps = mapa[topo.id];
      if (topo.i >= deps.length) {
        estado.set(topo.id, 'pronto');
        ordem.push(topo.id);
        trilha.pop();
        continue;
      }
      const dep = deps[topo.i];
      topo.i += 1;
      if (!Object.hasOwn(mapa, dep)) { desconhecidas.add(dep); continue; }
      if (estado.get(dep) === 'pronto') continue;
      if (estado.get(dep) === 'aberto') {
        const ids = trilha.map((t) => t.id);
        return { ok: false, ordem: [], ciclo: [...ids.slice(ids.indexOf(dep)), dep], desconhecidas: [...desconhecidas] };
      }
      estado.set(dep, 'aberto');
      trilha.push({ id: dep, i: 0 });
    }
  }
  return { ok: desconhecidas.size === 0, ordem, ciclo: null, desconhecidas: [...desconhecidas] };
};
