import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { useGradeComMaisCampos } from "@/hooks/useMaisCampos";
import { CADASTRO_BASE1_CELL_KIND } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

export const SETORES_COLUNAS = [
  { id: "sigla", get label() { return t("maps.sigla", "Sigla"); }, default: true, sortable: true, width: 100 },
  { id: "nome", get label() { return t("common.nome", "Nome"); }, default: true, sortable: true, width: 200 },
  { id: "tipo", get label() { return t("maps.tipo", "Tipo"); }, default: true, sortable: true, width: 140 },
  { id: "responsavel", get label() { return t("maps.responsavel", "Responsável"); }, default: true, sortable: true, width: 160 },
  { id: "cidade", get label() { return t("maps.cidadeUf", "Cidade/UF"); }, default: true, sortable: true, width: 160 },
  { id: "area_total", get label() { return t("maps.areaHa", "Área (ha)"); }, default: true, sortable: true, align: "right", width: 120, filterKind: /** @type {const} */ ("num") },
  { id: "capacidade_animais", get label() { return t("maps.capacidade", "Capacidade"); }, default: true, sortable: true, align: "right", width: 120, filterKind: /** @type {const} */ ("num") },
  { id: "telefone", get label() { return t("maps.telefone", "Telefone"); }, default: false, sortable: true, width: 140 },
  {
    id: "ativo",
    get label() { return t("maps.status", "Status"); },
    default: true,
    sortable: true,
    width: 100,
    cellKind: CADASTRO_BASE1_CELL_KIND.ATIVO_BADGE,
  },
];

export function getSetorFieldValue(item, colunaId) {
  if (colunaId === "sigla") return item.sigla || "";
  if (colunaId === "nome") return item.nome || "";
  if (colunaId === "tipo") return mostrarGravado(item.tipo) || "";
  if (colunaId === "responsavel") return item.responsavel || "";
  if (colunaId === "cidade")
    return item.cidade && item.estado ? `${item.cidade}/${item.estado}` : item.cidade || item.estado || "";
  if (colunaId === "area_total") return item.area_total ? String(numeroNaTela(Number(item.area_total))) : "";
  if (colunaId === "capacidade_animais")
    return item.capacidade_animais ? String(numeroNaTela(Number(item.capacidade_animais))) : "";
  if (colunaId === "telefone") return item.telefone || "";
  if (colunaId === "ativo") return getCadastroAtivoFieldValue(item, "ativo");
  return "";
}

function renderCell(item, colunaId) {
  const v = getSetorFieldValue(item, colunaId);
  if (colunaId === "nome") return <span className="uppercase">{v || "–"}</span>;
  if (colunaId === "sigla") return <span className="uppercase font-mono">{v || "–"}</span>;
  return v || "–";
}

export default function TabelaSetores(props) {
  const grade = useGradeComMaisCampos({ colunas: SETORES_COLUNAS, valor: getSetorFieldValue, celula: renderCell, mais: props.mais });
  return (
    <CadastroBase1Grade
      key={grade.chave}
      rows={props.setores}
      columns={grade.colunas}
      storageKey="colunas_largura_setores"
      droppableId="colunas-setores"
      getFieldValue={grade.valor}
      renderCell={grade.celula}
      compararParaOrdenar={props.mais?.comparar}
      cardsSubtitle={grade.naLinha}
      defaultSortKey="nome"
      emptyText={t("maps.nenhumSetorEncontrado", "Nenhum setor encontrado")}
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
      displayLimit={props.displayLimit}
      onListMetrics={props.onListMetrics}
      cardFields={props.cardFields}
      cardsPerRow={props.cardsPerRow}
      cardsTitleColId="nome"
      cardsCodeColId="sigla"
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}
