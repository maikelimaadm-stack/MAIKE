/**
 * ATIVIDADES-C — regras de tela do Processo na área (lista, filtros e formulário).
 * ATIVIDADES-D — e do lançamento das etapas (situação da etapa, "Feito", atraso, unidade da medida).
 *
 * As datas previstas vêm da função pura `datasPrevistasProcessoArea` (a mesma conta do servidor). As datas são texto
 * `AAAA-MM-DD` (dia puro, sem fuso) e aparecem como dd/mm/aaaa.
 */

import { formatarDia } from "@/lib/diaCivil";
import { dinheiroNaTela, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

export const SITUACAO_ABERTO = "ABERTO";
export const SITUACAO_CONCLUIDO = "CONCLUIDO";
export const SITUACAO_CANCELADO = "CANCELADO";
export const SITUACAO_TODAS = "TODAS";
/** Filtro de situação da lista: abre em "Aberto". */
export const SITUACAO_FILTRO_PADRAO = SITUACAO_ABERTO;
export const SITUACAO_FILTRO_OPCOES = Object.freeze([
  { value: SITUACAO_ABERTO, get label() { return t("activities.aberto", "Aberto"); } },
  { value: SITUACAO_CONCLUIDO, get label() { return t("common.concluido", "Concluído"); } },
  { value: SITUACAO_CANCELADO, get label() { return t("activities.cancelado", "Cancelado"); } },
  { value: SITUACAO_TODAS, get label() { return t("activities.todas", "Todas"); } },
]);
/** Filtros de Modelo e Setor: "Todos" não filtra. */
export const FILTRO_TODOS = "TODOS";
/** ATIVIDADES-D — filtro de atraso: "Todos" ou só os processos com etapa atrasada (`atraso_dias` > 0). */
export const FILTRO_SO_ATRASADOS = "ATRASADOS";
export const ATRASO_FILTRO_OPCOES = Object.freeze([
  { value: FILTRO_TODOS, get label() { return t("common.todos", "Todos"); } },
  { value: FILTRO_SO_ATRASADOS, get label() { return t("activities.soAtrasados", "Só atrasados"); } },
]);

const ROTULOS_SITUACAO = /** @type {Record<string, string>} */ ({
  get [SITUACAO_ABERTO]() { return t("activities.aberto", "Aberto"); },
  get [SITUACAO_CONCLUIDO]() { return t("common.concluido", "Concluído"); },
  get [SITUACAO_CANCELADO]() { return t("activities.cancelado", "Cancelado"); },
});

/** @param {unknown} situacao */
export const rotuloSituacao = (situacao) => ROTULOS_SITUACAO[String(situacao ?? "")] ?? String(situacao ?? "");

// ── ATIVIDADES-D: etapas, lançamentos e atraso (os números vêm prontos do servidor) ──

export const ETAPA_PENDENTE = "PENDENTE";
export const ETAPA_EM_ANDAMENTO = "EM_ANDAMENTO";
export const ETAPA_FEITA = "FEITA";
export const ETAPA_PULADA = "PULADA";

const ROTULOS_ETAPA = /** @type {Record<string, string>} */ ({
  get [ETAPA_PENDENTE]() { return t("common.pendente", "Pendente"); },
  get [ETAPA_EM_ANDAMENTO]() { return t("activities.emAndamento", "Em andamento"); },
  get [ETAPA_FEITA]() { return t("activities.feita2", "Feita"); },
  get [ETAPA_PULADA]() { return t("activities.pulada", "Pulada"); },
});

/** @param {unknown} situacao */
export const rotuloSituacaoEtapa = (situacao) => ROTULOS_ETAPA[String(situacao ?? "")] ?? String(situacao ?? "");

const UNIDADES = /** @type {Record<string, string>} */ ({ HA: "ha", HORA: "h", METRO: "m", UNIDADE: "un" });

/** A unidade curta de "medido em" (ha, h, m, un). @param {unknown} medidoEm */
export const unidadeDaMedida = (medidoEm) => UNIDADES[String(medidoEm ?? "")] ?? "";

/** Número em pt-BR (até 2 casas); sem número, "". @param {unknown} valor */
export const formatarNumero = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  return Number.isFinite(n) ? numeroNaTela(n, { maximumFractionDigits: 2 }) : "";
};

/** "12 h", "20 ha"; sem número, "". @param {unknown} valor @param {unknown} medidoEm */
export const formatarQuantidade = (valor, medidoEm) => {
  const n = formatarNumero(valor);
  if (!n) return "";
  const unidade = unidadeDaMedida(medidoEm);
  return unidade ? `${n} ${unidade}` : n;
};

/**
 * O "Feito" da etapa: em ha, a soma sobre a área trabalhada ("20 / 60 ha"); nas outras medidas, só a soma ("12 h").
 * Sem nada lançado fora de ha, "".
 * @param {any} etapa @param {unknown} areaTrabalhadaHa
 */
export const textoDoFeito = (etapa, areaTrabalhadaHa) => {
  const feito = Number(etapa?.feito_total ?? 0);
  if (etapa?.medido_em === "HA") {
    const total = formatarNumero(areaTrabalhadaHa);
    return total ? `${formatarNumero(feito) || "0"} / ${total} ha` : formatarQuantidade(feito, "HA");
  }
  if (!Number.isFinite(feito) || feito <= 0) return "";
  return formatarQuantidade(feito, etapa?.medido_em);
};

/** "1 dia", "7 dias"; sem atraso, "". @param {unknown} dias */
export const textoDoAtraso = (dias) => {
  const n = Number(dias);
  if (!Number.isFinite(n) || n <= 0) return "";
  return n === 1 ? t("activities.n1Dia", "1 dia") : t("activities.dias", "{{n}} dias", { n });
};

/**
 * Botões e campos de toque (celular e tablet, abaixo de 1024px): botão de 44px. O desenho é o do motor (`tb-btn`); só a
 * altura cresce no toque, igual no app, no site do computador e no do celular (R14).
 */
export const BOTAO_TOQUE = "max-lg:!h-11 max-lg:!min-h-[44px]";

/** Dia `AAAA-MM-DD` → dd/mm/aaaa; sem dia, "". @param {unknown} dia */
export const formatarData = (dia) => (typeof dia === "string" && dia ? formatarDia(dia.slice(0, 10)) : "");

/** Hectares em pt-BR ("12,5 ha"); sem número, "". @param {unknown} valor */
export const formatarHectares = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "";
  return `${numeroNaTela(n, { maximumFractionDigits: 2 })} ha`;
};

/** ATIVIDADES-F1 — "R$ 1.234,56"; sem valor (ou sem permissão de ver custo), "". @param {unknown} valor */
export const formatarReais = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "";
  return dinheiroNaTela(n);
};

/** ATIVIDADES-F1 — o servidor só manda `custo` a quem tem `ver_custo` em Processos. @param {readonly any[]} processos */
export const algumTemCusto = (processos) =>
  (processos ?? []).some((p) => p && typeof p === "object" && p.custo && typeof p.custo === "object");

/** "DESSECAÇÃO em 05/01/2027"; sem próxima etapa, "". @param {any} item */
export const textoDaProximaEtapa = (item) => {
  const proxima = item?.proxima_etapa;
  if (!proxima?.tipo_atividade_nome) return "";
  const data = formatarData(proxima.data_prevista);
  return data ? t("activities.em2", "{{tipo_atividade_nome}} em {{data}}", { tipo_atividade_nome: proxima.tipo_atividade_nome, data }) : String(proxima.tipo_atividade_nome);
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
 * Filtra a lista pela situação, pelo modelo, pelo setor e pelo atraso escolhidos.
 * @param {any[]} processos @param {{ situacao?: string, modelo?: string, setor?: string, atraso?: string }} filtros
 */
export const filtrarProcessos = (
  processos,
  { situacao = SITUACAO_FILTRO_PADRAO, modelo = FILTRO_TODOS, setor = FILTRO_TODOS, atraso = FILTRO_TODOS } = {},
) =>
  (Array.isArray(processos) ? processos : []).filter(
    (p) =>
      (situacao === SITUACAO_TODAS || p?.situacao === situacao) &&
      (modelo === FILTRO_TODOS || String(p?.modelo_processo_id) === modelo) &&
      (setor === FILTRO_TODOS || String(p?.setor_id ?? "") === setor) &&
      (atraso !== FILTRO_SO_ATRASADOS || Number(p?.atraso_dias ?? 0) > 0),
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

/** Soma em centavos (sem erro de ponto flutuante acumulado). @param {number[]} valores */
const somarReais = (valores) => valores.reduce((t, v) => t + Math.round(Number(v ?? 0) * 100), 0) / 100;

/**
 * ATIVIDADES-F1 — o custo por pasto: soma o custo de todos os processos de cada área (abertos, concluídos e
 * cancelados — o que foi gasto num processo cancelado foi gasto do mesmo jeito). O R$/ha usa o tamanho da área.
 * Processo sem `custo` (sem permissão) fica de fora. Ordem: maior custo primeiro.
 * ATIVIDADES-G1 — os lançamentos AVULSOS (pasto + tipo, sem planejamento) entram no mesmo total do pasto, com o custo
 * que o servidor mandou (sem "ver custos", não vem custo e ficam de fora).
 * @param {readonly any[]} processos @param {readonly any[]} [avulsos]
 * @returns {Array<{area_id: string, area_nome: string, area_tamanho_ha: number|null, processos: number, avulsos: number, produtos: number, maquinas: number, mao_de_obra: number, total: number, por_ha: number|null, linhas_sem_custo: number}>}
 */
export const custoPorPasto = (processos, avulsos = []) => {
  /** @type {Map<string, any[]>} */
  const porArea = new Map();
  const doAvulso = (avulsos ?? []).map((a) => ({ ...a, avulso: true }));
  for (const p of [...(processos ?? []), ...doAvulso]) {
    if (!p?.custo || typeof p.custo !== "object" || !p.area_id) continue;
    const chave = String(p.area_id);
    if (!porArea.has(chave)) porArea.set(chave, []);
    /** @type {any[]} */ (porArea.get(chave)).push(p);
  }
  return [...porArea.entries()]
    .map(([areaId, lista]) => {
      const custos = lista.map((p) => p.custo);
      const total = somarReais(custos.map((c) => c.total));
      const tamanho = lista.map((p) => Number(p.area_tamanho_ha)).find((n) => Number.isFinite(n) && n > 0) ?? null;
      return {
        area_id: areaId,
        area_nome: String(lista[0].area_nome ?? ""),
        area_tamanho_ha: tamanho,
        processos: lista.filter((p) => !p.avulso).length,
        avulsos: lista.filter((p) => p.avulso).length,
        produtos: somarReais(custos.map((c) => c.produtos)),
        maquinas: somarReais(custos.map((c) => c.maquinas)),
        mao_de_obra: somarReais(custos.map((c) => c.mao_de_obra)),
        total,
        por_ha: tamanho ? Math.round((total / tamanho) * 100) / 100 : null,
        linhas_sem_custo: custos.reduce((t, c) => t + Number(c.linhas_sem_custo ?? 0), 0),
      };
    })
    .sort((a, b) => b.total - a.total || a.area_nome.localeCompare(b.area_nome));
};
