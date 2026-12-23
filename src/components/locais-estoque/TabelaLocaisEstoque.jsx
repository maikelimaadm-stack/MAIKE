import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { useGradeComMaisCampos } from "@/hooks/useMaisCampos";
import { CADASTRO_BASE1_CELL_KIND } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import { t } from "@/lib/i18n";

export const LOCAIS_ESTOQUE_COLUNAS = [
  { id: "numero", label: "Nº", default: true, sortable: true, align: "left", width: 60 },
  { id: "nome", get label() { return t("common.nome", "Nome"); }, default: true, sortable: true, align: "left", width: 220 },
  { id: "capacidade", get label() { return t("inventory.capacidade", "Capacidade"); }, default: true, sortable: true, align: "left", width: 150 },
  { id: "descricao", get label() { return t("inventory.descricao", "Descrição"); }, default: true, sortable: false, align: "left", width: 250 },
  {
    id: "ativo",
    get label() { return t("common.ativo", "Ativo"); },
    default: true,
    sortable: true,
    align: "center",
    width: 80,
    cellKind: CADASTRO_BASE1_CELL_KIND.ATIVO_BADGE,
  },
];

export function getLocalEstoqueFieldValue(item, colId) {
  if (colId === "numero") return item.numero_local || "";
  if (colId === "nome") return item.nome || "";
  if (colId === "capacidade") return item.capacidade || "";
  if (colId === "descricao") return item.descricao || "";
  if (colId === "ativo") return getCadastroAtivoFieldValue(item, "ativo");
  return "";
}

function renderCell(item, colId) {
  if (colId === "numero") return item.numero_local || "–";
  if (colId === "nome") {
    return (
      <span className={`uppercase font-medium ${item.ativo === false ? "text-[var(--ds-texto-3)] line-through" : ""}`}>
        {item.nome || "–"}
      </span>
    );
  }
  if (colId === "capacidade") return item.capacidade || "–";
  if (colId === "descricao") return item.descricao || "–";
  return "–";
}

export default function TabelaLocaisEstoque(props) {
  const grade = useGradeComMaisCampos({ colunas: LOCAIS_ESTOQUE_COLUNAS, valor: getLocalEstoqueFieldValue, celula: renderCell, mais: props.mais });
  return (
    <CadastroBase1Grade
      key={grade.chave}
      rows={props.locais}
      columns={grade.colunas}
      storageKey="colunas_locais_estoque"
      droppableId="colunas-locais-estoque"
      getFieldValue={grade.valor}
      renderCell={grade.celula}
      compararParaOrdenar={props.mais?.comparar}
      cardsSubtitle={grade.naLinha}
      defaultSortKey="nome"
      emptyText={t("inventory.nenhumLocalEncontrado", "Nenhum local encontrado")}
      isLoading={props.isLoading}
      onOpen={props.onEdit}
      showConfigColunas={props.showConfigColunas}
      setShowConfigColunas={props.setShowConfigColunas}
      searchQuery={props.searchQuery}
      matchesSearch={props.matchesSearch}
      resetFiltersKey={props.resetFiltersKey}
      onSelectionChange={props.onSelectionChange}
      onFiltersActiveChange={props.onFiltersActiveChange}
      viewMode={props.viewMode}
      cardFields={props.cardFields}
      cardsPerRow={props.cardsPerRow}
      cardsTitleColId="nome"
      cardsCodeColId="numero"
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}
