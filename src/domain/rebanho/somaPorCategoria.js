/**
 * Rebanho por pasto × categoria, etapa 2 — a LISTA do pasto soma o mesmo grupo vindo de entradas diferentes.
 *
 * Hoje cada entrada de animais vira uma posição própria no pasto; duas posições "Pasto 4 · Garrote" de entradas
 * diferentes são, para quem maneja, o MESMO grupo. A lista do pasto mostra uma linha só, com as cabeças somadas
 * (a etapa 3 junta as posições no banco; até lá a soma é só na tela — nenhum comando muda).
 *
 * A identidade do grupo é a da posição nova (plano D-PROD-389, 1.2): categoria + sexo + categoria de manejo +
 * identificador (a sigla e, sem sigla, o nome), comparados sem caixa e sem espaços nas pontas.
 *
 * Puro: sem React.
 */

/** @param {unknown} v */
const norm = (v) => String(v ?? "").trim().toUpperCase();

/** @param {unknown} v */
const numero = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Chave do grupo de uma posição (formato do modelo da aba Lotes: `categoria`, `sexo`, `ident.sigla`,
 * `ident.identificador`, `ident.catManejo` e `raw.categoria_manejo_id`).
 * @param {any} l
 */
export const chaveDoGrupo = (l) =>
  JSON.stringify([
    norm(l?.categoria),
    norm(l?.sexo ?? l?.ident?.sexo),
    String(l?.raw?.categoria_manejo_id ?? "").trim() || norm(l?.ident?.catManejo),
    norm(l?.ident?.sigla) || norm(l?.ident?.identificador),
    String(l?.loteOperacionalId ?? l?.raw?.lote_operacional_id ?? "").trim(),
  ]);

/**
 * Junta as posições do mesmo grupo, na ordem em que o primeiro de cada grupo aparece.
 * `principal` = a posição do grupo com mais cabeças (é a que a linha abre); `cab` = soma; `peso` = médio ponderado
 * pelas cabeças com peso (null sem nenhum); `partCab`/`partUA` = somas (null se nenhuma tem).
 * @template {{ cab: number, peso?: number|null, partCab?: number|null, partUA?: number|null }} T
 * @param {T[]} posicoes
 * @returns {Array<{ chave: string, posicoes: T[], principal: T, cab: number, peso: number|null, partCab: number|null, partUA: number|null }>}
 */
export function somarPorCategoria(posicoes) {
  /** @type {Map<string, T[]>} */
  const grupos = new Map();
  for (const p of Array.isArray(posicoes) ? posicoes : []) {
    const chave = chaveDoGrupo(p);
    const lista = grupos.get(chave);
    if (lista) lista.push(p);
    else grupos.set(chave, [p]);
  }
  return [...grupos.entries()].map(([chave, lista]) => {
    const cab = lista.reduce((t, p) => t + (numero(p.cab) ?? 0), 0);
    let somaPeso = 0;
    let cabComPeso = 0;
    for (const p of lista) {
      const peso = numero(p.peso);
      const c = numero(p.cab) ?? 0;
      if (peso !== null && c > 0) {
        somaPeso += peso * c;
        cabComPeso += c;
      }
    }
    /** @param {'partCab'|'partUA'} campo */
    const soma = (campo) => {
      const vals = lista.map((p) => numero(p[campo])).filter((v) => v !== null);
      return vals.length ? vals.reduce((t, v) => t + v, 0) : null;
    };
    const principal = lista.reduce((a, b) => ((numero(b.cab) ?? 0) > (numero(a.cab) ?? 0) ? b : a));
    return {
      chave,
      posicoes: lista,
      principal,
      cab,
      peso: cabComPeso > 0 ? somaPeso / cabComPeso : null,
      partCab: soma("partCab"),
      partUA: soma("partUA"),
    };
  });
}
