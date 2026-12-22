/**
 * D-PROD-761 — "primeiro o setor, depois a área": os setores que têm pasto na lista, para a pessoa escolher antes.
 * Um lugar só para a Nova atividade, o "+ Pasto" do lançamento (site, Android e iPhone) e o Planejamento.
 */

/** A chave das áreas sem setor (cadastro antigo). */
export const SEM_SETOR = "__sem_setor__";

/** O setor de uma área. @param {any} area */
export const setorDaArea = (area) => (area?.setor_id ? String(area.setor_id) : String(area?.setor_nome || "").trim() || SEM_SETOR);

/**
 * Os setores das áreas, em ordem de nome e com quantas áreas cada um tem; as sem setor ficam no fim.
 * @param {any[]} areas @param {string} nomeSemSetor
 * @returns {{ id: string, nome: string, quantas: number }[]}
 */
export function setoresDasAreas(areas, nomeSemSetor) {
  /** @type {Map<string, { id: string, nome: string, quantas: number }>} */
  const mapa = new Map();
  for (const a of areas) {
    const id = setorDaArea(a);
    const atual = mapa.get(id);
    if (atual) atual.quantas += 1;
    else mapa.set(id, { id, nome: id === SEM_SETOR ? nomeSemSetor : String(a.setor_nome || id).toUpperCase(), quantas: 1 });
  }
  return [...mapa.values()].sort((x, y) => (x.id === SEM_SETOR ? 1 : y.id === SEM_SETOR ? -1 : x.nome.localeCompare(y.nome, "pt-BR", { numeric: true })));
}

/** O setor em uso: o escolhido, se ainda estiver na lista; com um só, ele mesmo. @param {{ id: string }[]} setores @param {string} escolhido */
export const setorEmUso = (setores, escolhido) => (setores.length === 1 ? setores[0].id : setores.some((s) => s.id === escolhido) ? escolhido : "");
