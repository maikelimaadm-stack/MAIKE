import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { useGradeComMaisCampos } from "@/hooks/useMaisCampos";
import { CADASTRO_BASE1_CELL_KIND } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import { rotuloPapel } from "@/services/parceiroService";
import { t } from "@/lib/i18n";

export const PARCEIROS_STORAGE_KEY = "colunas_parceiros_v2";

export const PARCEIROS_COLUNAS = [
  { id: "numero", label: "Nº", default: true, sortable: true, width: 60 },
  { id: "nome", get label() { return t("common.nome", "Nome"); }, default: true, sortable: true, width: 220 },
  // D-PROD-568 (iPad): as colunas padrão cabem em 660 px; Tipo e Papéis ficam opcionais.
  { id: "tipo_pessoa", get label() { return t("finance.tipo", "Tipo"); }, default: false, sortable: true, width: 90 },
  { id: "documento", label: "CPF/CNPJ", default: true, sortable: true, width: 140 },
  { id: "papeis", get label() { return t("finance.papeis", "Papéis"); }, default: false, sortable: false, width: 220 },
  { id: "cidade", get label() { return t("finance.cidadeUf", "Cidade/UF"); }, default: true, sortable: true, width: 140 },
  { id: "telefone", get label() { return t("finance.telefone", "Telefone"); }, default: false, sortable: true, width: 130 },
  { id: "ativo", get label() { return t("common.ativo", "Ativo"); }, default: true, sortable: true, align: "center", width: 80, cellKind: CADASTRO_BASE1_CELL_KIND.ATIVO_BADGE },
];

/**
 * Campos padrão dos cards (Motor Base1). No celular aparecem os 3 primeiros além
 * de nome e número: documento, papéis e Ativo (Sim/Não) — a situação sempre à vista.
 */
export const PARCEIROS_CAMPOS_CARD = ["numero", "nome", "documento", "papeis", "ativo", "tipo_pessoa", "cidade", "telefone"];

/** @param {any} item */
const documentoDe = (item) => (item?.tipo_pessoa === "Física" ? item?.cpf : item?.cnpj) || item?.cnpj || item?.cpf || "";
/** @param {any} item */
const papeisTexto = (item) => (Array.isArray(item?.papeis) ? item.papeis.map(rotuloPapel).join(", ") : "");

export function getParceiroFieldValue(item, id) {
  if (id === "numero") return item.numero_cadastro || "";
  if (id === "nome") return item.nome || "";
  if (id === "tipo_pessoa") return item.tipo_pessoa || "";
  if (id === "documento") return documentoDe(item);
  if (id === "papeis") return papeisTexto(item);
  if (id === "cidade") return [item.cidade, item.estado].filter(Boolean).join("/");
  if (id === "telefone") return item.telefone || "";
  if (id === "ativo") return getCadastroAtivoFieldValue(item, "ativo");
  return "";
}

function renderCell(item, colId) {
  if (colId === "numero") return <span className="font-mono">{item.numero_cadastro || "–"}</span>;
  if (colId === "nome") return <span className="uppercase">{item.nome || "–"}</span>;
  if (colId === "papeis") return papeisTexto(item) || "–";
  const v = getParceiroFieldValue(item, colId);
  return v || "–";
}

export default function TabelaParceiros(props) {
  const grade = useGradeComMaisCampos({ colunas: PARCEIROS_COLUNAS, valor: getParceiroFieldValue, celula: renderCell, mais: props.mais });
  return (
    <CadastroBase1Grade
      key={grade.chave}
      rows={props.rows}
      columns={grade.colunas}
      storageKey={PARCEIROS_STORAGE_KEY}
      droppableId="colunas-parceiros"
      getFieldValue={grade.valor}
      renderCell={grade.celula}
      compararParaOrdenar={props.mais?.comparar}
      cardsSubtitle={grade.naLinha}
      defaultSortKey="nome"
      emptyText={props.emptyText || t("finance.nenhumParceiroEncontrado", "Nenhum parceiro encontrado")}
      isLoading={props.isLoading}
      onOpen={props.onEdit}
      showConfigColunas={props.showConfigColunas}
      setShowConfigColunas={props.setShowConfigColunas}
      searchQuery=""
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
