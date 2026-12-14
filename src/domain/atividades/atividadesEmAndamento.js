/**
 * D-PROD-573 — o que está EM ANDAMENTO na tela Atividades (a seção do topo): as etapas do planejamento começadas
 * (situação EM_ANDAMENTO) e os lançamentos sem planejamento salvos com "ainda não terminei". Cada uma some quando a
 * etapa fica FEITA ou o avulso é finalizado. Funções puras, sem React e sem rede: testadas em `tests/smoke`.
 */

const EM_ABERTO = "ABERTO";

/**
 * As etapas começadas de um planejamento aberto, na ordem do processo.
 * @param {any[]} processos
 */
const etapasComecadas = (processos) =>
  (Array.isArray(processos) ? processos : [])
    .filter((p) => p && p.situacao === EM_ABERTO)
    .flatMap((p) =>
      (Array.isArray(p.etapas) ? p.etapas : [])
        .filter((e) => String(e?.situacao || "") === "EM_ANDAMENTO")
        .map((e) => ({
          chave: `pl:${p.id}:${e.id}`,
          origem: "planejamento",
          processo: p,
          etapa: e,
          tipo_nome: String(e.tipo_atividade_nome || "Atividade"),
          ordem: e.ordem ?? null,
          area_nome: String(p.area_nome || ""),
          feito: (Array.isArray(e.apontamentos) ? e.apontamentos : []).reduce((t, a) => t + (Number(a.quantidade) || 0), 0),
          medido_em: e.medido_em || "HA",
        })),
    );

/**
 * Os avulsos em andamento, um item por onde + tipo (os lançamentos do mesmo pasto e tipo são a mesma atividade).
 * @param {any[]} avulsos
 */
const avulsosEmAndamento = (avulsos) => {
  /** @type {Map<string, any>} */
  const porOndeETipo = new Map();
  for (const a of Array.isArray(avulsos) ? avulsos : []) {
    if (!a || a.em_andamento !== true) continue;
    const chave = `av:${a.area_id ?? a.centro_custo_id ?? ""}:${a.tipo_atividade_id ?? ""}`;
    const atual = porOndeETipo.get(chave);
    if (atual) {
      atual.ids.push(String(a.id));
      atual.quantidade += Number(a.quantidade) || 0;
      if (String(a.data || "") > String(atual.data || "")) atual.data = a.data;
      continue;
    }
    porOndeETipo.set(chave, {
      chave,
      origem: "avulsa",
      ids: [String(a.id)],
      area_id: a.area_id ?? null,
      area_nome: String(a.area_nome || ""),
      centro_custo_id: a.centro_custo_id ?? null,
      centro_custo_nome: String(a.centro_custo_nome || ""),
      tipo_atividade_id: a.tipo_atividade_id ?? null,
      tipo_nome: String(a.tipo_atividade_nome || "Atividade"),
      medido_em: a.medido_em || "HA",
      data: a.data ?? null,
      quantidade: Number(a.quantidade) || 0,
    });
  }
  return [...porOndeETipo.values()];
};

/**
 * Tudo o que está em andamento: `planejamento` (as etapas começadas) e `avulsos` (os lançamentos abertos).
 * @param {any[]} processos @param {any[]} avulsos
 * @returns {{ planejamento: any[], avulsos: any[], total: number }}
 */
export const atividadesEmAndamento = (processos, avulsos) => {
  const planejamento = etapasComecadas(processos);
  const abertos = avulsosEmAndamento(avulsos);
  return { planejamento, avulsos: abertos, total: planejamento.length + abertos.length };
};

/**
 * O que está em andamento em UM pasto: as etapas começadas do planejamento daquele pasto e os avulsos abertos nele.
 * É o que o toque na área mostra (Detalhes da Área e Atividades do pasto).
 * @param {any[]} processos @param {any[]} avulsos @param {string|number} areaId
 * @returns {{ planejamento: any[], avulsos: any[], total: number }}
 */
export const emAndamentoDoPasto = (processos, avulsos, areaId) => {
  const tudo = atividadesEmAndamento(processos, avulsos);
  /** @param {unknown} id */
  const doPasto = (id) => String(id ?? "") === String(areaId);
  const planejamento = tudo.planejamento.filter((i) => doPasto(i.processo?.area_id));
  const abertos = tudo.avulsos.filter((i) => doPasto(i.area_id));
  return { planejamento, avulsos: abertos, total: planejamento.length + abertos.length };
};
