import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { CADASTRO_BASE1_CELL_KIND } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import { dataHoraNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

export const TIPOS_TAREFA_COLUNAS = [
  { id: "nome_tipo", get label() { return t("activities.tipo", "Tipo"); }, default: true, sortable: true, width: 220 },
  { id: "grupo_atividade_nome", get label() { return t("activities.grupo", "Grupo"); }, default: true, sortable: true, width: 220 },
  {
    id: "ativo",
    get label() { return t("common.ativo", "Ativo"); },
    default: true,
    sortable: true,
    width: 100,
    align: "center",
    cellKind: CADASTRO_BASE1_CELL_KIND.ATIVO_BADGE,
  },
  { id: "descricao", get label() { return t("activities.descricao", "Descrição"); }, default: true, sortable: true, width: 260 },
  // ATIVIDADES-A: o tipo de atividade que a tarefa gera (opcional).
  { id: "tipo_atividade_nome", get label() { return t("activities.geraAtividade", "Gera atividade"); }, default: false, sortable: true, width: 200 },
  { id: "created_date", get label() { return t("common.criadoEm", "Criado em"); }, default: false, sortable: true, width: 170 },
  { id: "updated_date", get label() { return t("common.atualizadoEm", "Atualizado em"); }, default: true, sortable: true, width: 170 },
];

const formatarDataHora = (data) => {
  if (!data) return "-";
  return dataHoraNaTela(new Date(data));
};

/** @param {object[]} [grupos] */
export function getTipoTarefaFieldValue(item, colunaId, grupos = []) {
    if (colunaId === "nome_tipo") return item.nome_tipo || "";
    if (colunaId === "grupo_atividade_nome")
      return item.grupo_atividade_nome || grupos.find((g) => g.id === item.grupo_atividade_id)?.nome_grupo || "";
    if (colunaId === "ativo") return getCadastroAtivoFieldValue(item, "ativo");
    if (colunaId === "descricao") return item.descricao || "";
    if (colunaId === "tipo_atividade_nome") return item.tipo_atividade_nome || "";
    if (colunaId === "created_date") return formatarDataHora(item.created_date);
    if (colunaId === "updated_date") return formatarDataHora(item.updated_date);
  return "";
}

export default function TabelaTiposTarefa({ tipos = [], grupos = [], ...props }) {
  const getFieldValue = (item, colunaId) => getTipoTarefaFieldValue(item, colunaId, grupos);

  return (
    <CadastroBase1Grade
      rows={tipos}
      columns={TIPOS_TAREFA_COLUNAS}
      storageKey="colunas_largura_tipos_tarefa"
      droppableId="colunas-tipos-tarefa"
      getFieldValue={getFieldValue}
      renderCell={(item, colId) => getFieldValue(item, colId) || "–"}
      defaultSortKey="nome_tipo"
      emptyText={t("activities.nenhumTipoEncontrado", "Nenhum tipo encontrado")}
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
        ((item, q) => {
          const grupoNome =
            item.grupo_atividade_nome ||
            grupos.find((g) => g.id === item.grupo_atividade_id)?.nome_grupo ||
            "";
          const hay = [item.nome_tipo, grupoNome, item.descricao].filter(Boolean).join(" ").toLowerCase();
          return hay.includes(q);
        })
      }
    />
  );
}
