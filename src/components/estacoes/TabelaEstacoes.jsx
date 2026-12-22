import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { CADASTRO_BASE1_CELL_KIND } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import { diasEntre, ehDiaValido, formatarDia } from "@/lib/diaCivil";
import { rotuloTipoEstacao } from "@/services/estacaoCadastroService";
import { dataHoraNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

export const ESTACOES_STORAGE_KEY = "colunas_largura_estacoes";

export const ESTACOES_COLUNAS = [
  { id: "nome", get label() { return t("common.nome", "Nome"); }, default: true, sortable: true, width: 220 },
  { id: "tipo", get label() { return t("common.situacaoDoCapim", "Situação do capim"); }, default: true, sortable: true, width: 160 },
  // D-PROD-490: a marcação que vale hoje (a situação do capim que a conta usa).
  { id: "agora", get label() { return t("common.agora", "Agora"); }, default: true, sortable: false, width: 90, align: "center" },
  { id: "data_inicio", get label() { return t("activities.inicioDaTarefa", "Início"); }, default: true, sortable: true, width: 120 },
  { id: "data_fim", get label() { return t("common.fim", "Fim"); }, default: true, sortable: true, width: 120 },
  { id: "duracao_dias", get label() { return t("common.dias", "Dias"); }, default: true, sortable: true, width: 90, align: "right" },
  { id: "observacoes", get label() { return t("common.observacoes", "Observações"); }, default: false, sortable: true, width: 260 },
  {
    id: "ativo",
    get label() { return t("common.ativo", "Ativo"); },
    default: true,
    sortable: true,
    width: 100,
    align: "center",
    cellKind: CADASTRO_BASE1_CELL_KIND.ATIVO_BADGE,
  },
  { id: "created_date", get label() { return t("common.criadoEm", "Criado em"); }, default: false, sortable: true, width: 170 },
  { id: "updated_date", get label() { return t("common.atualizadoEm", "Atualizado em"); }, default: false, sortable: true, width: 170 },
];

/** @param {string | null | undefined} data */
const formatarDataHora = (data) => {
  if (!data) return "-";
  return dataHoraNaTela(new Date(data));
};

/**
 * Dias corridos da estação, contando o primeiro e o último (01/11 a 01/11 = 1).
 * @param {any} item
 * @returns {number | null}
 */
export const duracaoEstacaoEmDias = (item) => {
  const d = diasEntre(item?.data_inicio, item?.data_fim);
  return d === null || d < 0 ? null : d + 1;
};

/**
 * @param {any} item
 * @param {string} colunaId
 * @returns {string}
 */
export function getEstacaoFieldValue(item, colunaId) {
  if (colunaId === "nome") return item.nome || "";
  if (colunaId === "tipo") return rotuloTipoEstacao(item.tipo);
  if (colunaId === "agora") return item?.__atual ? "ATUAL" : "";
  if (colunaId === "data_inicio") return ehDiaValido(item.data_inicio) ? formatarDia(item.data_inicio) : "";
  if (colunaId === "data_fim") return ehDiaValido(item.data_fim) ? formatarDia(item.data_fim) : "";
  if (colunaId === "duracao_dias") {
    const d = duracaoEstacaoEmDias(item);
    return d === null ? "" : String(d);
  }
  if (colunaId === "observacoes") return item.observacoes || "";
  if (colunaId === "ativo") return getCadastroAtivoFieldValue(item, "ativo");
  if (colunaId === "created_date") return formatarDataHora(item.created_date);
  if (colunaId === "updated_date") return formatarDataHora(item.updated_date);
  return "";
}

/**
 * Datas, instantes e duração ordenam pelo valor canônico (AAAA-MM-DD, ISO e número), nunca
 * pelo texto formatado ("dd/mm/aaaa" ordenaria errado). Vazio por último.
 * Demais colunas: regra da grade.
 * @param {any} a @param {any} b @param {string} colId
 * @returns {number|null}
 */
export const compararEstacoesParaOrdenar = (a, b, colId) => {
  if (colId === "data_inicio" || colId === "data_fim") {
    const va = ehDiaValido(a?.[colId]) ? a[colId] : null;
    const vb = ehDiaValido(b?.[colId]) ? b[colId] : null;
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    return va < vb ? -1 : va > vb ? 1 : 0;
  }
  if (colId === "created_date" || colId === "updated_date") {
    // ISO 8601 do servidor: a ordem do texto é a ordem do tempo.
    const va = typeof a?.[colId] === "string" && a[colId] ? a[colId] : null;
    const vb = typeof b?.[colId] === "string" && b[colId] ? b[colId] : null;
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    return va < vb ? -1 : va > vb ? 1 : 0;
  }
  if (colId === "duracao_dias") {
    const va = duracaoEstacaoEmDias(a);
    const vb = duracaoEstacaoEmDias(b);
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    return va - vb;
  }
  return null;
};

/** @param {{ rows?: any[], emptyText?: string, [prop: string]: any }} props */
export default function TabelaEstacoes({ rows = [], emptyText = t("common.nenhumaEstacaoEncontrada", "Nenhuma estação encontrada"), ...props }) {
  /** @type {any} */
  const Grade = CadastroBase1Grade;

  return (
    <Grade
      rows={rows}
      columns={ESTACOES_COLUNAS}
      storageKey={ESTACOES_STORAGE_KEY}
      droppableId="colunas-estacoes"
      getFieldValue={getEstacaoFieldValue}
      compararParaOrdenar={compararEstacoesParaOrdenar}
      renderCell={(/** @type {any} */ item, /** @type {string} */ colId) => getEstacaoFieldValue(item, colId) || "–"}
      defaultSortKey="data_inicio"
      defaultSortDir="desc"
      emptyText={emptyText}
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
        ((/** @type {any} */ item, /** @type {string} */ q) => {
          const hay = [item.nome, rotuloTipoEstacao(item.tipo), item.observacoes].filter(Boolean).join(" ").toLowerCase();
          return hay.includes(q);
        })
      }
    />
  );
}
