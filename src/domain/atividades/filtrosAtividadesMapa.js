/**
 * D-PROD-646 (C3 do plano do Mapa Geral) — os filtros e o resumo da aba Atividades. Puro: sem React, sem rede e sem
 * storage. Tudo roda sobre o que a aba já leu do servidor (lançamentos, tipos, máquinas do serviço e conclusões):
 * mudar um filtro nunca faz consulta nova.
 *
 * Dois níveis de filtro:
 * - do LANÇAMENTO (grupo, tipo, operador, máquina e período): decidem o que conta como atividade. A cor e o texto do
 *   pasto passam a ser os da última atividade que passa nos filtros ("a última roçada"), e a lista da aba mostra só
 *   esses lançamentos. Os serviços em andamento seguem grupo, tipo, operador e máquina (o período não vale: é o que
 *   está acontecendo agora);
 * - do PASTO (situação e dias desde a última): decidem quais pastos ficam no mapa.
 *
 * Situação do pasto: "em andamento" = um serviço com máquina ainda não concluído ou uma etapa de planejamento em
 * andamento; "feita" = tem atividade e nada em andamento; "sem atividade" = nenhuma das duas.
 */

import { filtroInclui, filtroSemRestricao } from "@/lib/mapaFiltroSelecao";
import { faixaDaAtividade, ultimaAtividadePorPasto } from "@/domain/atividades/ultimaAtividadePorPasto";
import { diasEntre } from "@/domain/atividades/datasPrevistasProcessoArea";
import { t } from "@/lib/i18n";

/** O grupo de um tipo sem grupo cadastrado (o mesmo "Outras" da escolha do serviço no pasto). */
export const SEM_GRUPO = "__sem_grupo__";
/** O lançamento sem operador. */
export const SEM_OPERADOR = "__sem_operador__";

/** @typedef {"em_andamento" | "feita" | "sem_atividade"} SituacaoDoPasto */
/** @typedef {"recente" | "media" | "antiga" | "sem"} FaixaDoFiltro */

export const SITUACOES_DO_PASTO = Object.freeze(/** @type {SituacaoDoPasto[]} */ (["em_andamento", "feita", "sem_atividade"]));

/** Opções do filtro "Situação". */
export const OPCOES_SITUACAO = Object.freeze([
  Object.freeze({ value: "em_andamento", get label() { return t("activities.emAndamento", "Em andamento"); } }),
  Object.freeze({ value: "feita", get label() { return t("activities.feita2", "Feita"); } }),
  Object.freeze({ value: "sem_atividade", get label() { return t("activities.semAtividade2", "Sem atividade"); } }),
]);

/** Opções do filtro "Última atividade" (com ou sem atividade e os dias desde a última, nas faixas das cores). */
export const OPCOES_ULTIMA = Object.freeze([
  Object.freeze({ value: "recente", get label() { return t("activities.ate30Dias", "Até 30 dias"); } }),
  Object.freeze({ value: "media", get label() { return t("activities.n31A90Dias", "31 a 90 dias"); } }),
  Object.freeze({ value: "antiga", get label() { return t("activities.maisDe90Dias", "Mais de 90 dias"); } }),
  Object.freeze({ value: "sem", get label() { return t("activities.semAtividade2", "Sem atividade"); } }),
]);

/** Opções do filtro "Período" (dias para trás, contando hoje). Com mais de um marcado, vale o maior. */
export const OPCOES_PERIODO = Object.freeze([
  Object.freeze({ value: "7", get label() { return t("activities.ultimos7Dias", "Últimos 7 dias"); } }),
  Object.freeze({ value: "30", get label() { return t("activities.ultimos30Dias", "Últimos 30 dias"); } }),
  Object.freeze({ value: "90", get label() { return t("activities.ultimos90Dias", "Últimos 90 dias"); } }),
  Object.freeze({ value: "365", get label() { return t("activities.ultimos12Meses", "Últimos 12 meses"); } }),
]);

/**
 * @typedef {{
 *   filtroAtividadeGrupo?: string | string[],
 *   filtroAtividadeTipo?: string | string[],
 *   filtroAtividadeOperador?: string | string[],
 *   filtroAtividadeMaquina?: string | string[],
 *   filtroAtividadePeriodo?: string | string[],
 *   filtroAtividadeSituacao?: string | string[],
 *   filtroAtividadeUltima?: string | string[],
 * }} FiltrosDeAtividade
 */

/** Os campos dos filtros da aba (os mesmos nomes da preferência salva). */
export const CAMPOS_FILTRO_ATIVIDADE = Object.freeze([
  "filtroAtividadeGrupo",
  "filtroAtividadeTipo",
  "filtroAtividadeOperador",
  "filtroAtividadeMaquina",
  "filtroAtividadePeriodo",
  "filtroAtividadeSituacao",
  "filtroAtividadeUltima",
]);

/** Algum filtro da aba ligado. @param {FiltrosDeAtividade} f */
export const filtroDeAtividadeLigado = (f) => CAMPOS_FILTRO_ATIVIDADE.some((k) => !filtroSemRestricao(/** @type {any} */ (f || {})[k]));

/** Algum filtro do LANÇAMENTO ligado (os que mudam o que conta como atividade). @param {FiltrosDeAtividade} f */
export const filtroDeLancamentoLigado = (f) =>
  ["filtroAtividadeGrupo", "filtroAtividadeTipo", "filtroAtividadeOperador", "filtroAtividadeMaquina", "filtroAtividadePeriodo"].some(
    (k) => !filtroSemRestricao(/** @type {any} */ (f || {})[k]),
  );

/** @param {unknown} v */
const texto = (v) => (v === null || v === undefined ? "" : String(v).trim());

/**
 * Os tipos por id (para achar o grupo).
 * @param {any[]} tipos
 * @returns {Map<string, any>}
 */
export const tiposPorId = (tipos) => new Map((Array.isArray(tipos) ? tipos : []).filter((t) => t && t.id !== undefined).map((t) => [String(t.id), t]));

/** O grupo do tipo (o valor do filtro). @param {Map<string, any>} porId @param {unknown} tipoId */
export const grupoDoTipo = (porId, tipoId) => texto(porId.get(texto(tipoId))?.grupo_atividade_nome) || SEM_GRUPO;

/**
 * A chave do operador no filtro: o id quando há; senão o nome em maiúsculas; sem nenhum, `SEM_OPERADOR`.
 * @param {unknown} id @param {unknown} nome
 */
export const chaveDoOperador = (id, nome) => {
  if (texto(id)) return `id:${texto(id)}`;
  if (texto(nome)) return `nome:${texto(nome).toUpperCase()}`;
  return SEM_OPERADOR;
};

/** Os operadores de um lançamento (o do lançamento e o de cada máquina). @param {any} item @returns {string[]} */
const operadoresDoLancamento = (item) => {
  const chaves = [];
  if (texto(item?.operador_id) || texto(item?.operador_nome)) chaves.push(chaveDoOperador(item?.operador_id, item?.operador_nome));
  for (const m of Array.isArray(item?.maquinas) ? item.maquinas : []) {
    if (texto(m?.operador_id) || texto(m?.operador_nome)) chaves.push(chaveDoOperador(m?.operador_id, m?.operador_nome));
  }
  return chaves.length ? chaves : [SEM_OPERADOR];
};

/** As máquinas de um lançamento (ids dos bens). @param {any} item @returns {string[]} */
const maquinasDoLancamento = (item) => (Array.isArray(item?.maquinas) ? item.maquinas : []).map((m) => texto(m?.bem_id)).filter(Boolean);

/** Algum dos valores passa na seleção. @param {string | string[] | undefined} selecao @param {string[]} valores */
const algumInclui = (selecao, valores) => filtroSemRestricao(selecao) || valores.some((v) => filtroInclui(selecao, v));

/**
 * O maior número de dias do filtro "Período" (null = sem limite).
 * @param {string | string[] | undefined} selecao
 * @returns {number|null}
 */
export const diasDoPeriodo = (selecao) => {
  if (filtroSemRestricao(selecao)) return null;
  const lista = (Array.isArray(selecao) ? selecao : [selecao]).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return lista.length ? Math.max(...lista) : null;
};

/**
 * Os lançamentos (itens de `historicoDeLancamentos`) que passam nos filtros do lançamento.
 * @param {any[]} itens
 * @param {FiltrosDeAtividade} filtros
 * @param {{ hoje?: string, tipos?: Map<string, any> }} [contexto]
 */
export const filtrarLancamentosDoMapa = (itens, filtros, { hoje = "", tipos = new Map() } = {}) => {
  const lista = Array.isArray(itens) ? itens : [];
  const f = filtros || {};
  if (!filtroDeLancamentoLigado(f)) return lista;
  const dias = diasDoPeriodo(f.filtroAtividadePeriodo);
  return lista.filter((item) => {
    if (!filtroInclui(f.filtroAtividadeGrupo, grupoDoTipo(tipos, item?.tipo_id))) return false;
    if (!filtroInclui(f.filtroAtividadeTipo, texto(item?.tipo_id))) return false;
    if (!algumInclui(f.filtroAtividadeOperador, operadoresDoLancamento(item))) return false;
    if (!filtroSemRestricao(f.filtroAtividadeMaquina) && !algumInclui(f.filtroAtividadeMaquina, maquinasDoLancamento(item))) return false;
    if (dias !== null) {
      const data = texto(item?.data).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !hoje) return false;
      const atras = diasEntre(data, hoje);
      // "Últimos 7 dias" = hoje e os 6 dias antes; data depois de hoje conta como de hoje.
      if (atras === null || !Number.isFinite(atras) || atras >= dias) return false;
    }
    return true;
  });
};

/**
 * As máquinas de serviço ainda em andamento (ativas, num serviço não concluído).
 * @param {any[]} escala @param {any[]} conclusoes
 */
export const servicosEmAndamento = (escala, conclusoes) => {
  const concluidos = new Set((Array.isArray(conclusoes) ? conclusoes : []).map((c) => texto(c?.servico_id)));
  return (Array.isArray(escala) ? escala : []).filter((m) => m && m.ativo !== false && !concluidos.has(texto(m.servico_id)));
};

/**
 * As máquinas de serviço que passam nos filtros (grupo, tipo, operador e máquina; o período não vale).
 * @param {any[]} servicos @param {FiltrosDeAtividade} filtros @param {Map<string, any>} [tipos]
 */
export const filtrarServicosDoMapa = (servicos, filtros, tipos = new Map()) => {
  const f = filtros || {};
  return (Array.isArray(servicos) ? servicos : []).filter((m) => {
    if (!filtroInclui(f.filtroAtividadeGrupo, grupoDoTipo(tipos, m?.tipo_atividade_id))) return false;
    if (!filtroInclui(f.filtroAtividadeTipo, texto(m?.tipo_atividade_id))) return false;
    if (!filtroInclui(f.filtroAtividadeOperador, chaveDoOperador(m?.operador_id, m?.operador_nome))) return false;
    if (!filtroInclui(f.filtroAtividadeMaquina, texto(m?.bem_id))) return false;
    return true;
  });
};

/**
 * As etapas de planejamento em andamento (planejamento ABERTO, etapa EM_ANDAMENTO), por pasto. Seguem grupo e tipo;
 * a etapa não diz operador nem máquina, então com um desses filtros ligado ela não entra.
 * @param {any[]} processos @param {FiltrosDeAtividade} filtros @param {Map<string, any>} [tipos]
 * @returns {Array<{ area_id: string, tipo_id: string }>}
 */
export const etapasEmAndamento = (processos, filtros, tipos = new Map()) => {
  const f = filtros || {};
  if (!filtroSemRestricao(f.filtroAtividadeOperador) || !filtroSemRestricao(f.filtroAtividadeMaquina)) return [];
  /** @type {Array<{ area_id: string, tipo_id: string }>} */
  const lista = [];
  for (const p of Array.isArray(processos) ? processos : []) {
    if (!p || p.situacao !== "ABERTO" || !texto(p.area_id)) continue;
    for (const etapa of Array.isArray(p.etapas) ? p.etapas : []) {
      if (String(etapa?.situacao || "") !== "EM_ANDAMENTO") continue;
      const tipoId = texto(etapa?.tipo_atividade_id);
      if (!filtroInclui(f.filtroAtividadeGrupo, grupoDoTipo(tipos, tipoId))) continue;
      if (!filtroInclui(f.filtroAtividadeTipo, tipoId)) continue;
      lista.push({ area_id: texto(p.area_id), tipo_id: tipoId });
    }
  }
  return lista;
};

/**
 * @typedef {{ situacao: SituacaoDoPasto, ultima: import("@/domain/atividades/ultimaAtividadePorPasto").UltimaAtividade | null }} AtividadeDoPasto
 */

/**
 * A situação e a última atividade de cada pasto, com os filtros do lançamento já aplicados.
 * @param {{ areas: any[], lancamentos: any[], servicos?: any[], etapas?: Array<{ area_id: string }>, hoje: string }} p
 * @returns {{ porArea: Map<string, AtividadeDoPasto>, ultimas: Map<string, any> }}
 */
export const atividadesDosPastos = ({ areas, lancamentos, servicos = [], etapas = [], hoje }) => {
  const ultimas = ultimaAtividadePorPasto(lancamentos, hoje);
  const emAndamento = new Set([...servicos.map((m) => texto(m?.area_id)), ...etapas.map((e) => texto(e?.area_id))].filter(Boolean));
  /** @type {Map<string, AtividadeDoPasto>} */
  const porArea = new Map();
  for (const a of Array.isArray(areas) ? areas : []) {
    const id = texto(a?.id);
    if (!id) continue;
    const ultima = ultimas.get(id) ?? null;
    /** @type {SituacaoDoPasto} */
    const situacao = emAndamento.has(id) ? "em_andamento" : ultima ? "feita" : "sem_atividade";
    porArea.set(id, { situacao, ultima });
  }
  return { porArea, ultimas };
};

/**
 * O pasto passa nos filtros do PASTO (situação e dias desde a última).
 * @param {AtividadeDoPasto | undefined} info @param {FiltrosDeAtividade} filtros
 */
export const pastoPassaNosFiltros = (info, filtros) => {
  const f = filtros || {};
  const situacao = info?.situacao ?? "sem_atividade";
  if (!filtroInclui(f.filtroAtividadeSituacao, situacao)) return false;
  const faixa = info?.ultima ? faixaDaAtividade(info.ultima.dias) : "sem";
  if (!filtroInclui(f.filtroAtividadeUltima, faixa)) return false;
  return true;
};

/** Algum filtro do PASTO ligado (os que escondem pastos). @param {FiltrosDeAtividade} f */
export const filtroDePastoLigado = (f) => !filtroSemRestricao(f?.filtroAtividadeSituacao) || !filtroSemRestricao(f?.filtroAtividadeUltima);

/**
 * O resumo de baixo da aba: em andamento · feitas · sem atividade, dos pastos que o mapa mostra.
 * @param {any[]} areas os pastos que o mapa mostra @param {Map<string, AtividadeDoPasto>} porArea
 */
export const resumoDasAtividades = (areas, porArea) => {
  const resumo = { emAndamento: 0, feitas: 0, semAtividade: 0 };
  for (const a of Array.isArray(areas) ? areas : []) {
    const s = porArea.get(texto(a?.id))?.situacao ?? "sem_atividade";
    if (s === "em_andamento") resumo.emAndamento += 1;
    else if (s === "feita") resumo.feitas += 1;
    else resumo.semAtividade += 1;
  }
  return resumo;
};

/** @param {Map<string, string>} mapa */
const opcoesEmOrdem = (mapa) =>
  [...mapa.entries()].map(([value, label]) => ({ value, label })).sort((x, y) => x.label.localeCompare(y.label, "pt-BR"));

/**
 * As opções dos filtros de grupo, tipo, operador e máquina, tiradas do que a aba já leu (os tipos cadastrados, os
 * lançamentos e as máquinas do serviço). "Outras" e "Sem operador" vão no fim, quando existem.
 * @param {{ tipos?: any[], lancamentos?: any[], servicos?: any[] }} p
 */
export const opcoesDosFiltrosDeAtividade = ({ tipos = [], lancamentos = [], servicos = [] }) => {
  const porId = tiposPorId(tipos);
  /** @type {Map<string, string>} */ const grupos = new Map();
  /** @type {Map<string, string>} */ const tiposOp = new Map();
  /** @type {Map<string, string>} */ const operadores = new Map();
  /** @type {Map<string, string>} */ const maquinas = new Map();
  let semGrupo = false;
  let semOperador = false;
  const notaTipo = (/** @type {unknown} */ id, /** @type {unknown} */ nome) => {
    const tid = texto(id);
    if (!tid) return;
    const tipo = porId.get(tid);
    if (!tiposOp.has(tid)) tiposOp.set(tid, texto(tipo?.nome) || texto(nome) || "Atividade");
    const grupo = grupoDoTipo(porId, tid);
    if (grupo === SEM_GRUPO) semGrupo = true;
    else grupos.set(grupo, grupo);
  };
  const notaOperador = (/** @type {unknown} */ id, /** @type {unknown} */ nome) => {
    const chave = chaveDoOperador(id, nome);
    if (chave === SEM_OPERADOR) return;
    if (!operadores.has(chave) || !operadores.get(chave)) operadores.set(chave, texto(nome).toUpperCase() || t("maps.operador", "Operador"));
  };
  for (const t of Array.isArray(tipos) ? tipos : []) notaTipo(t?.id, t?.nome);
  for (const i of Array.isArray(lancamentos) ? lancamentos : []) {
    notaTipo(i?.tipo_id, i?.tipo_nome);
    if (!texto(i?.operador_id) && !texto(i?.operador_nome) && !(Array.isArray(i?.maquinas) && i.maquinas.some((m) => texto(m?.operador_id) || texto(m?.operador_nome)))) semOperador = true;
    notaOperador(i?.operador_id, i?.operador_nome);
    for (const m of Array.isArray(i?.maquinas) ? i.maquinas : []) {
      if (texto(m?.operador_id) || texto(m?.operador_nome)) notaOperador(m?.operador_id, m?.operador_nome);
      if (texto(m?.bem_id) && !maquinas.has(texto(m.bem_id))) maquinas.set(texto(m.bem_id), texto(m?.bem_nome).toUpperCase() || t("maps.maquina", "Máquina"));
    }
  }
  for (const m of Array.isArray(servicos) ? servicos : []) {
    notaTipo(m?.tipo_atividade_id, m?.tipo_atividade_nome);
    notaOperador(m?.operador_id, m?.operador_nome);
    if (texto(m?.bem_id) && !maquinas.has(texto(m.bem_id))) maquinas.set(texto(m.bem_id), texto(m?.bem_nome).toUpperCase() || t("maps.maquina", "Máquina"));
  }
  return {
    grupos: [...opcoesEmOrdem(grupos), ...(semGrupo ? [{ value: SEM_GRUPO, label: t("common.outras", "Outras") }] : [])],
    tipos: opcoesEmOrdem(tiposOp),
    operadores: [...opcoesEmOrdem(operadores), ...(semOperador ? [{ value: SEM_OPERADOR, label: t("activities.semOperador", "Sem operador") }] : [])],
    maquinas: opcoesEmOrdem(maquinas),
  };
};

/**
 * O que a lista da aba ("Atividades da fazenda") mostra com os filtros: os lançamentos que passam nos filtros do
 * lançamento e, com filtro de área ligado (setor ou filtros do pasto), só os dos pastos que o mapa mostra — o
 * lançamento sem áreas (centro de custo) não tem pasto e sai nesse caso. Os serviços em andamento, do mesmo jeito.
 * @param {{ filtros: FiltrosDeAtividade, hoje: string, tipos: Map<string, any>, areaIds: Set<string> | null }} p
 */
export const filtroDaListaDeAtividades = ({ filtros, hoje, tipos, areaIds }) => {
  const naArea = (/** @type {unknown} */ areaId) => !areaIds || (Boolean(texto(areaId)) && areaIds.has(texto(areaId)));
  return {
    ligado: Boolean(areaIds) || filtroDeLancamentoLigado(filtros),
    lancamentos: (/** @type {any[]} */ itens) => filtrarLancamentosDoMapa(itens, filtros, { hoje, tipos }).filter((i) => naArea(i?.area_id)),
    servicos: (/** @type {any[]} */ lista) => filtrarServicosDoMapa(lista, filtros, tipos).filter((m) => naArea(m?.area_id)),
  };
};
