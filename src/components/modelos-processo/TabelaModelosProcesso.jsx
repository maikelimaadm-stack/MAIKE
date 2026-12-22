import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { CADASTRO_BASE1_CELL_KIND } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import { duracaoPrevista } from "@/domain/atividades/diasPrevistosModeloProcesso";
import { rotuloValePara, textoDosDias } from "@/components/modelos-processo/opcoesModeloProcesso";
import { dataHoraNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

export const MODELOS_PROCESSO_COLUNAS = [
  { id: "nome", get label() { return t("common.nome", "Nome"); }, default: true, sortable: true, width: 260 },
  { id: "vale_para", get label() { return t("activities.valePara", "Vale para"); }, default: true, sortable: true, width: 120 },
  { id: "quantidade_etapas", get label() { return t("activities.etapas", "Etapas"); }, default: true, sortable: true, width: 100, align: "right" },
  { id: "duracao_prevista", get label() { return t("activities.duracaoPrevista", "Duração prevista"); }, default: true, sortable: true, width: 150, align: "right" },
  {
    id: "ativo",
    get label() { return t("common.ativo", "Ativo"); },
    default: true,
    sortable: true,
    width: 100,
    align: "center",
    cellKind: CADASTRO_BASE1_CELL_KIND.ATIVO_BADGE,
  },
  { id: "descricao", get label() { return t("activities.descricao", "Descrição"); }, default: false, sortable: true, width: 260 },
  { id: "created_date", get label() { return t("common.criadoEm", "Criado em"); }, default: false, sortable: true, width: 170 },
  { id: "updated_date", get label() { return t("common.atualizadoEm", "Atualizado em"); }, default: false, sortable: true, width: 170 },
];

const formatarDataHora = (data) => {
  if (!data) return "-";
  return dataHoraNaTela(new Date(data));
};

/** Quantas etapas (a do servidor; sem ela, a lista). @param {any} item */
export const quantidadeDeEtapas = (item) =>
  Number.isFinite(item?.quantidade_etapas) ? item.quantidade_etapas : Array.isArray(item?.etapas) ? item.etapas.length : 0;

/** Dia previsto da última etapa (o do servidor; sem ele, a mesma conta). @param {any} item */
export const duracaoDoModelo = (item) =>
  Number.isFinite(item?.duracao_prevista) ? item.duracao_prevista : duracaoPrevista(item?.etapas);

export function getModeloProcessoFieldValue(item, colunaId) {
  if (colunaId === "nome") return item.nome || "";
  if (colunaId === "vale_para") return rotuloValePara(item.vale_para);
  if (colunaId === "quantidade_etapas") return String(quantidadeDeEtapas(item));
  if (colunaId === "duracao_prevista") return textoDosDias(duracaoDoModelo(item));
  if (colunaId === "ativo") return getCadastroAtivoFieldValue(item, "ativo");
  if (colunaId === "descricao") return item.descricao || "";
  if (colunaId === "created_date") return formatarDataHora(item.created_date);
  if (colunaId === "updated_date") return formatarDataHora(item.updated_date);
  return "";
}

export default function TabelaModelosProcesso({ modelosProcesso = [], ...props }) {
  return (
    <CadastroBase1Grade
      rows={modelosProcesso}
      columns={MODELOS_PROCESSO_COLUNAS}
      storageKey="colunas_largura_modelos_processo"
      droppableId="colunas-modelos-processo"
      getFieldValue={getModeloProcessoFieldValue}
      renderCell={(item, colId) => getModeloProcessoFieldValue(item, colId) || "–"}
      defaultSortKey="nome"
      emptyText={t("activities.nenhumModeloDeProcessoEncontrado", "Nenhum modelo de processo encontrado")}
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
        ((item, q) => [item.nome, item.descricao].filter(Boolean).join(" ").toLowerCase().includes(q))
      }
    />
  );
}
