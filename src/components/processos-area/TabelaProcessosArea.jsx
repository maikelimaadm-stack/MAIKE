import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import {
  formatarData,
  formatarHectares,
  formatarReais,
  textoDaCarencia,
  rotuloSituacao,
  textoDaProximaEtapa,
  textoDoAtraso,
} from "@/components/processos-area/opcoesProcessoArea";

export const PROCESSOS_AREA_STORAGE_KEY = "colunas_largura_processos_area";

export const PROCESSOS_AREA_COLUNAS = [
  { id: "area_nome", label: "Área", default: true, sortable: true, width: 180 },
  { id: "setor_nome", label: "Setor", default: true, sortable: true, width: 150 },
  { id: "modelo_processo_nome", label: "Modelo", default: true, sortable: true, width: 240 },
  { id: "data_inicio", label: "Início", default: true, sortable: true, width: 110 },
  { id: "proxima_etapa", label: "Próxima etapa", default: true, sortable: true, width: 240 },
  { id: "atraso_dias", label: "Atraso", default: true, sortable: true, width: 100, align: "right" },
  { id: "fim_previsto", label: "Fim previsto", default: true, sortable: true, width: 120 },
  { id: "situacao", label: "Situação", default: true, sortable: true, width: 110 },
  { id: "carencia", label: "Carência", default: true, sortable: true, width: 200 },
  { id: "area_trabalhada_ha", label: "Área trabalhada", default: false, sortable: true, width: 130, align: "right" },
  { id: "motivo_cancelamento", label: "Motivo do cancelamento", default: false, sortable: true, width: 240 },
  { id: "observacao", label: "Observação", default: false, sortable: true, width: 240 },
];

/** ATIVIDADES-F1 — só aparecem para quem tem `ver_custo` (o servidor não manda o custo aos outros). */
export const PROCESSOS_AREA_COLUNAS_CUSTO = [
  { id: "custo_total", label: "Custo", default: true, sortable: true, width: 130, align: "right" },
  { id: "custo_por_ha", label: "R$/ha", default: true, sortable: true, width: 110, align: "right" },
];

/** @param {boolean} mostrarCusto */
export const colunasDosProcessos = (mostrarCusto) =>
  mostrarCusto ? [...PROCESSOS_AREA_COLUNAS, ...PROCESSOS_AREA_COLUNAS_CUSTO] : PROCESSOS_AREA_COLUNAS;

/** ATIVIDADES-C — o texto de cada coluna (datas em dd/mm/aaaa; o atraso em dias, vazio sem atraso). @param {any} item @param {string} colunaId */
export function getProcessoAreaFieldValue(item, colunaId) {
  if (colunaId === "area_nome") return item.area_nome || "";
  if (colunaId === "setor_nome") return item.setor_nome || "";
  if (colunaId === "modelo_processo_nome") return item.modelo_processo_nome || "";
  if (colunaId === "data_inicio") return formatarData(item.data_inicio);
  if (colunaId === "proxima_etapa") return textoDaProximaEtapa(item);
  if (colunaId === "atraso_dias") return textoDoAtraso(item.atraso_dias);
  if (colunaId === "fim_previsto") return formatarData(item.fim_previsto);
  if (colunaId === "situacao") return rotuloSituacao(item.situacao);
  if (colunaId === "carencia") return textoDaCarencia(item.carencia);
  if (colunaId === "area_trabalhada_ha") return formatarHectares(item.area_trabalhada_ha);
  if (colunaId === "motivo_cancelamento") return item.motivo_cancelamento || "";
  if (colunaId === "observacao") return item.observacao || "";
  if (colunaId === "custo_total") return formatarReais(item.custo?.total);
  if (colunaId === "custo_por_ha") return formatarReais(item.custo?.por_ha);
  return "";
}

/** Datas pelo dia `AAAA-MM-DD` (não pelo texto dd/mm/aaaa); a próxima etapa, pela data dela. */
const VALOR_DE_ORDEM = {
  data_inicio: (/** @type {any} */ item) => item?.data_inicio || "",
  fim_previsto: (/** @type {any} */ item) => item?.fim_previsto || "",
  proxima_etapa: (/** @type {any} */ item) => item?.proxima_etapa?.data_prevista || "",
  carencia: (/** @type {any} */ item) => item?.carencia?.ate || "",
};

/** @param {any} a @param {any} b @param {string} colId */
export const compararProcessosParaOrdenar = (a, b, colId) => {
  // ATIVIDADES-D — o atraso pelo número de dias (não pelo texto "7 dias").
  if (colId === "atraso_dias") return Number(a?.atraso_dias ?? 0) - Number(b?.atraso_dias ?? 0);
  // ATIVIDADES-F1 — o custo pelo valor (não pelo texto "R$ 1.234,56").
  if (colId === "custo_total") return Number(a?.custo?.total ?? 0) - Number(b?.custo?.total ?? 0);
  if (colId === "custo_por_ha") return Number(a?.custo?.por_ha ?? 0) - Number(b?.custo?.por_ha ?? 0);
  const valor = VALOR_DE_ORDEM[/** @type {keyof typeof VALOR_DE_ORDEM} */ (colId)];
  if (!valor) return null;
  return String(valor(a)).localeCompare(String(valor(b)));
};

/**
 * ATIVIDADES-F1 — com as colunas de custo a grade guarda a largura/ordem/visíveis noutra chave: assim a coluna nova
 * aparece mesmo para quem já tinha as preferências salvas sem ela (e volta ao normal se perder a permissão).
 * @param {boolean} mostrarCusto
 */
export const chaveDasColunas = (mostrarCusto) => (mostrarCusto ? `${PROCESSOS_AREA_STORAGE_KEY}_custo` : PROCESSOS_AREA_STORAGE_KEY);

export default function TabelaProcessosArea({
  processos = [],
  colunas = PROCESSOS_AREA_COLUNAS,
  storageKey = PROCESSOS_AREA_STORAGE_KEY,
  ...props
}) {
  return (
    <CadastroBase1Grade
      rows={processos}
      columns={colunas}
      storageKey={storageKey}
      droppableId="colunas-processos-area"
      getFieldValue={getProcessoAreaFieldValue}
      renderCell={(item, colId) => getProcessoAreaFieldValue(item, colId) || "–"}
      compararParaOrdenar={compararProcessosParaOrdenar}
      defaultSortKey="area_nome"
      emptyText={props.emptyText ?? "Nenhum planejamento encontrado"}
      onOpen={props.onEdit}
      showConfigColunas={props.showConfigColunas}
      setShowConfigColunas={props.setShowConfigColunas}
      searchQuery={props.searchQuery}
      resetFiltersKey={props.resetFiltersKey}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
      isLoading={props.isLoading}
      onSelectionChange={props.onSelectionChange}
      onFiltersActiveChange={props.onFiltersActiveChange}
      viewMode={props.viewMode}
      displayLimit={props.displayLimit}
      onListMetrics={props.onListMetrics}
      cardFields={props.cardFields}
      cardsPerRow={props.cardsPerRow}
      matchesSearch={
        props.matchesSearch ??
        ((item, q) =>
          [item.area_nome, item.setor_nome, item.modelo_processo_nome].filter(Boolean).join(" ").toLowerCase().includes(q))
      }
    />
  );
}
