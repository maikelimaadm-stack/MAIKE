/**
 * ATIVIDADES-C — regras de tela do Processo na área (lista, filtros e formulário).
 *
 * As datas previstas vêm da função pura `datasPrevistasProcessoArea` (a mesma conta do servidor). As datas são texto
 * `AAAA-MM-DD` (dia puro, sem fuso) e aparecem como dd/mm/aaaa.
 */

import { formatarDia } from "@/lib/diaCivil";

export const SITUACAO_ABERTO = "ABERTO";
export const SITUACAO_CANCELADO = "CANCELADO";
export const SITUACAO_TODAS = "TODAS";
/** Filtro de situação da lista: abre em "Aberto". */
export const SITUACAO_FILTRO_PADRAO = SITUACAO_ABERTO;
export const SITUACAO_FILTRO_OPCOES = Object.freeze([
  { value: SITUACAO_ABERTO, label: "Aberto" },
  { value: SITUACAO_CANCELADO, label: "Cancelado" },
  { value: SITUACAO_TODAS, label: "Todas" },
]);
/** Filtros de Modelo e Setor: "Todos" não filtra. */
export const FILTRO_TODOS = "TODOS";

/** @param {unknown} situacao */
export const rotuloSituacao = (situacao) =>
  situacao === SITUACAO_CANCELADO ? "Cancelado" : situacao === SITUACAO_ABERTO ? "Aberto" : String(situacao ?? "");

/** Dia `AAAA-MM-DD` → dd/mm/aaaa; sem dia, "". @param {unknown} dia */
export const formatarData = (dia) => (typeof dia === "string" && dia ? formatarDia(dia.slice(0, 10)) : "");

/** Hectares em pt-BR ("12,5 ha"); sem número, "". @param {unknown} valor */
export const formatarHectares = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "";
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} ha`;
};

/** "DESSECAÇÃO em 05/01/2027"; sem próxima etapa, "". @param {any} item */
export const textoDaProximaEtapa = (item) => {
  const proxima = item?.proxima_etapa;
  if (!proxima?.tipo_atividade_nome) return "";
  const data = formatarData(proxima.data_prevista);
  return data ? `${proxima.tipo_atividade_nome} em ${data}` : String(proxima.tipo_atividade_nome);
};

/** @param {unknown} valor */
const semAcento = (valor) =>
  String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toUpperCase();

/**
 * O uso da área serve para o "Vale para" do modelo? Igual ao servidor: Pastagem aceita PASTAGEM ou AMBOS; Agricultura
 * aceita LAVOURA ou AMBOS; reserva, APP e infraestrutura nunca.
 * @param {unknown} tipoCultura @param {unknown} valePara
 */
export const areaServeParaModelo = (tipoCultura, valePara) => {
  const cultura = semAcento(tipoCultura || "Pastagem");
  if (cultura === "PASTAGEM") return valePara === "PASTAGEM" || valePara === "AMBOS";
  if (cultura === "AGRICULTURA" || cultura === "LAVOURA") return valePara === "LAVOURA" || valePara === "AMBOS";
  return false;
};

/** Ids das áreas que já têm processo ABERTO. @param {any[]} processos */
export const areasComProcessoAberto = (processos) =>
  new Set(
    (Array.isArray(processos) ? processos : [])
      .filter((p) => p?.situacao === SITUACAO_ABERTO)
      .map((p) => String(p.area_id)),
  );

/**
 * As áreas que o processo pode receber: ativas, que servem para o "Vale para" do modelo e sem processo ABERTO, por nome.
 * @param {any[]} areas @param {any} modelo @param {any[]} processos
 */
export const areasQueServem = (areas, modelo, processos) => {
  if (!modelo) return [];
  const abertas = areasComProcessoAberto(processos);
  return (Array.isArray(areas) ? areas : [])
    .filter(
      (a) => a?.ativo !== false && areaServeParaModelo(a?.tipo_cultura, modelo.vale_para) && !abertas.has(String(a.id)),
    )
    .sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR", { numeric: true }));
};

/**
 * Filtra a lista pela situação, pelo modelo e pelo setor escolhidos.
 * @param {any[]} processos @param {{ situacao?: string, modelo?: string, setor?: string }} filtros
 */
export const filtrarProcessos = (processos, { situacao = SITUACAO_FILTRO_PADRAO, modelo = FILTRO_TODOS, setor = FILTRO_TODOS } = {}) =>
  (Array.isArray(processos) ? processos : []).filter(
    (p) =>
      (situacao === SITUACAO_TODAS || p?.situacao === situacao) &&
      (modelo === FILTRO_TODOS || String(p?.modelo_processo_id) === modelo) &&
      (setor === FILTRO_TODOS || String(p?.setor_id ?? "") === setor),
  );

/**
 * Opções de um filtro (Modelo ou Setor) a partir da lista: os valores distintos, por nome, com "Todos" no topo.
 * @param {any[]} processos @param {string} campoId @param {string} campoNome @param {string} rotuloTodos
 */
export const opcoesDoFiltro = (processos, campoId, campoNome, rotuloTodos) => {
  const vistos = new Map();
  for (const p of Array.isArray(processos) ? processos : []) {
    const id = p?.[campoId];
    if (id === null || id === undefined || id === "") continue;
    if (!vistos.has(String(id))) vistos.set(String(id), String(p?.[campoNome] || String(id)));
  }
  const opcoes = [...vistos.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR", { numeric: true }));
  return [{ value: FILTRO_TODOS, label: rotuloTodos }, ...opcoes];
};
