import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { CADASTRO_BASE1_CELL_KIND } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import {
  rotuloMedidoEm,
  rotuloValePara,
  textoDaCarencia,
  textoDoQuePede,
} from "@/components/tipos-atividade/opcoesTipoAtividade";
import { dataHoraNaTela } from "@/lib/regional/formato";

export const TIPOS_ATIVIDADE_COLUNAS = [
  { id: "nome", label: "Nome", default: true, sortable: true, width: 220 },
  { id: "grupo_atividade_nome", label: "Grupo", default: true, sortable: true, width: 200 },
  { id: "vale_para", label: "Vale para", default: true, sortable: true, width: 120 },
  { id: "medido_em", label: "Medido em", default: true, sortable: true, width: 130 },
  { id: "pede", label: "Pede", default: true, sortable: true, width: 220 },
  { id: "carencia", label: "Carência", default: true, sortable: true, width: 110 },
  {
    id: "ativo",
    label: "Ativo",
    default: true,
    sortable: true,
    width: 100,
    align: "center",
    cellKind: CADASTRO_BASE1_CELL_KIND.ATIVO_BADGE,
  },
  { id: "descricao", label: "Descrição", default: false, sortable: true, width: 260 },
  { id: "created_date", label: "Criado em", default: false, sortable: true, width: 170 },
  { id: "updated_date", label: "Atualizado em", default: false, sortable: true, width: 170 },
];

const formatarDataHora = (data) => {
  if (!data) return "-";
  return dataHoraNaTela(new Date(data));
};

/** @param {object[]} [grupos] */
export function getTipoAtividadeFieldValue(item, colunaId, grupos = []) {
  if (colunaId === "nome") return item.nome || "";
  if (colunaId === "grupo_atividade_nome")
    return item.grupo_atividade_nome || grupos.find((g) => g.id === item.grupo_atividade_id)?.nome_grupo || "";
  if (colunaId === "vale_para") return rotuloValePara(item.vale_para);
  if (colunaId === "medido_em") return rotuloMedidoEm(item.medido_em);
  if (colunaId === "pede") return textoDoQuePede(item);
  if (colunaId === "carencia") return textoDaCarencia(item);
  if (colunaId === "ativo") return getCadastroAtivoFieldValue(item, "ativo");
  if (colunaId === "descricao") return item.descricao || "";
  if (colunaId === "created_date") return formatarDataHora(item.created_date);
  if (colunaId === "updated_date") return formatarDataHora(item.updated_date);
  return "";
}

export default function TabelaTiposAtividade({ tiposAtividade = [], grupos = [], ...props }) {
  const getFieldValue = (item, colunaId) => getTipoAtividadeFieldValue(item, colunaId, grupos);

  return (
    <CadastroBase1Grade
      rows={tiposAtividade}
      columns={TIPOS_ATIVIDADE_COLUNAS}
      storageKey="colunas_largura_tipos_atividade"
      droppableId="colunas-tipos-atividade"
      getFieldValue={getFieldValue}
      renderCell={(item, colId) => getFieldValue(item, colId) || "–"}
      defaultSortKey="nome"
      emptyText="Nenhum tipo de atividade encontrado"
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
          const hay = [item.nome, grupoNome, item.descricao].filter(Boolean).join(" ").toLowerCase();
          return hay.includes(q);
        })
      }
    />
  );
}
