import React, { useMemo } from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { useCelular } from "@/components/common/MobileSheet";
import { comMaisColunas, comMaisValores } from "@/hooks/useMaisCampos";

/**
 * @typedef {{
 *   colunas: Array<{ id: string, label: string, default: boolean, sortable: boolean, width: number, align?: string, cellKind?: string }>,
 *   storageKey: string,
 *   droppableId: string,
 *   getFieldValue: (item: any, colId: string) => string,
 *   testIdPrefix: string,
 *   defaultSortKey?: string,
 * }} DefinicaoGradePatrimonio
 */

/**
 * Grade Motor Base1 dos cadastros de Patrimônio e Frota (D-PROD-157): mesma
 * composição de `TabelaNaturezas`, com as colunas da definição de cada tela.
 * Código em fonte mono e nome com `data-testid` estável (`<prefixo>-nome-<id>`).
 *
 * D-PROD-773: `mais` são os campos criados no MAK Studio (só em Bens); viram colunas no fim e, no celular, abrem o detalhe
 * da linha, porque no fim ela corta antes deles.
 *
 * @param {{ definicao: DefinicaoGradePatrimonio, mais?: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null } & Record<string, any>} props
 */
export default function GradePatrimonio({ definicao, mais = null, ...props }) {
  const celular = useCelular();
  const colunas = useMemo(() => comMaisColunas(/** @type {any[]} */ (definicao.colunas), mais), [definicao, mais]);
  const valor = useMemo(() => comMaisValores(definicao.getFieldValue, mais), [definicao, mais]);
  const renderCell = (item, colId) => {
    if (colId === "codigo" || colId === "numero") {
      return (
        <span className="font-mono" data-testid={`${definicao.testIdPrefix}-${colId}-${item.id}`}>
          {definicao.getFieldValue(item, colId) || "–"}
        </span>
      );
    }
    if (colId === "nome") {
      return (
        <span data-testid={`${definicao.testIdPrefix}-nome-${item.id}`} className="uppercase" title={item.nome || undefined}>
          {item.nome || "–"}
        </span>
      );
    }
    return valor(item, colId) || "–";
  };

  return (
    <CadastroBase1Grade
      key={mais ? `v${mais.extensao.versao}` : ""}
      rows={props.rows}
      columns={colunas}
      storageKey={definicao.storageKey}
      droppableId={definicao.droppableId}
      getFieldValue={valor}
      renderCell={renderCell}
      compararParaOrdenar={mais?.comparar}
      cardsSubtitle={celular && mais ? (item) => mais.naLinha(item).join(" · ") : undefined}
      defaultSortKey={definicao.defaultSortKey ?? "nome"}
      emptyText={props.emptyText}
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
      cardsCodeColId={definicao.colunas.some((c) => c.id === "numero") ? "numero" : "codigo"}
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}
