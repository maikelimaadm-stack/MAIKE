import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { formatarData, formatarQuantidade, formatarReais } from "@/components/processos-area/opcoesProcessoArea";

/** Rótulo da origem na lista e no filtro da coluna. */
export const ROTULO_ORIGEM = Object.freeze({ planejamento: "Planejamento", avulsa: "Sem planejamento" });

export const ATIVIDADES_COLUNAS = [
  { id: "data", label: "Data", default: true, sortable: true, width: 110 },
  { id: "area_nome", label: "Pasto", default: true, sortable: true, width: 170 },
  { id: "tipo_nome", label: "Tipo de atividade", default: true, sortable: true, width: 200 },
  { id: "origem", label: "Origem", default: true, sortable: true, width: 160 },
  { id: "quantidade", label: "Quanto fez", default: true, sortable: true, width: 130 },
  { id: "funcionarios", label: "Funcionários", default: true, sortable: true, width: 220 },
  { id: "maquinas", label: "Máquinas", default: false, sortable: true, width: 200 },
  { id: "custo", label: "Custo", default: false, sortable: true, width: 120 },
];

/** As colunas desta tela: o custo só aparece quando o servidor mandou (permissão "ver custos"). @param {boolean} mostrarCusto */
export const colunasDaTabela = (mostrarCusto) =>
  mostrarCusto
    ? ATIVIDADES_COLUNAS.map((c) => (c.id === "custo" ? { ...c, default: true } : c))
    : ATIVIDADES_COLUNAS.filter((c) => c.id !== "custo");

/** Nomes da lista, separados por vírgula. @param {any[]} lista @param {string} campo */
const nomes = (lista, campo) => (Array.isArray(lista) ? lista : []).map((x) => String(x?.[campo] ?? "").trim()).filter(Boolean).join(", ");

/**
 * Texto de uma célula (e do filtro da coluna) de um lançamento da lista.
 * @param {any} item @param {string} colId
 */
export function getAtividadeFieldValue(item, colId) {
  if (colId === "data") return formatarData(item.data) || "";
  if (colId === "area_nome") return String(item.area_nome || "");
  if (colId === "tipo_nome") return String(item.tipo_nome || "");
  if (colId === "origem") return item.origem === "planejamento" ? ROTULO_ORIGEM.planejamento : ROTULO_ORIGEM.avulsa;
  if (colId === "quantidade") return formatarQuantidade(item.quantidade, item.medido_em) || "";
  if (colId === "funcionarios") return nomes(item.mao_de_obra, "parceiro_nome");
  if (colId === "maquinas") return nomes(item.maquinas, "bem_nome");
  if (colId === "custo") return item.custo && typeof item.custo.total !== "undefined" ? formatarReais(item.custo.total) : "";
  return "";
}

/**
 * ATIVIDADES-G1 (D-PROD-510) — a lista de Atividades no motor Base1 (como a de Lotes): planejados e sem planejamento
 * numa tabela, com o filtro por coluna (pasto, tipo, origem, data, funcionários, máquinas). Tocar numa linha abre a ação
 * (editar ou excluir) pela página.
 *
 * @param {{ itens: any[], mostrarCusto: boolean, onEdit: (item: any) => void, showConfigColunas?: boolean, setShowConfigColunas?: (v: boolean) => void,
 *   isLoading?: boolean, resetFiltersKey?: number, configureColumnsAnchorRef?: any, onSelectionChange?: (ids: string[]) => void,
 *   onFiltersActiveChange?: (v: boolean) => void, viewMode?: "table"|"cards", cardFields?: string[], cardsPerRow?: number,
 *   matchesSearch?: (item: any, q: string) => boolean }} props
 */
export default function TabelaAtividades({ itens = [], mostrarCusto = false, onEdit, ...props }) {
  return (
    <CadastroBase1Grade
      rows={itens}
      columns={colunasDaTabela(mostrarCusto)}
      storageKey="colunas_largura_atividades"
      droppableId="colunas-atividades"
      getFieldValue={getAtividadeFieldValue}
      renderCell={(item, colId) => getAtividadeFieldValue(item, colId) || "–"}
      rowKey={(item) => item.chave}
      defaultSortKey=""
      emptyText="Nenhuma atividade lançada ainda. Toque em Nova para lançar."
      onOpen={onEdit}
      showConfigColunas={props.showConfigColunas}
      setShowConfigColunas={props.setShowConfigColunas}
      resetFiltersKey={props.resetFiltersKey}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
      isLoading={props.isLoading}
      onSelectionChange={props.onSelectionChange}
      onFiltersActiveChange={props.onFiltersActiveChange}
      viewMode={props.viewMode}
      cardFields={props.cardFields}
      cardsPerRow={props.cardsPerRow}
      matchesSearch={
        props.matchesSearch ??
        ((item, q) =>
          [item.area_nome, item.tipo_nome, ROTULO_ORIGEM[item.origem === "planejamento" ? "planejamento" : "avulsa"], formatarData(item.data), nomes(item.mao_de_obra, "parceiro_nome"), nomes(item.maquinas, "bem_nome")]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(q))
      }
    />
  );
}
