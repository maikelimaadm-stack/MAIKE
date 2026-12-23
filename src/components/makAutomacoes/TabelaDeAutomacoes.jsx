import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { useCelular } from "@/components/common/MobileSheet";
import { SeloDaAutomacao } from "./PecasDaAutomacao";
import { ROTULO_DA_SITUACAO, fazEmPalavras, quandoEmPalavras } from "@/domain/makAutomacoes/palavras";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** @typedef {import("@/domain/makAutomacoes/lista").LinhaDaAutomacao} LinhaDaAutomacao */

export const AUTOMACOES_COLUNAS = [
  { id: "nome", get label() { return t("common.nome", "Nome"); }, default: true, sortable: true, width: 250 },
  { id: "quando", get label() { return t("automation.quando", "Quando"); }, default: true, sortable: true, width: 170 },
  { id: "faz", get label() { return t("automation.oQueFaz", "O que faz"); }, default: true, sortable: true, width: 120 },
  { id: "situacao", get label() { return t("common.situacao", "Situação"); }, default: true, sortable: true, width: 120 },
  { id: "ultima", get label() { return t("automation.ultimaVez", "Última vez"); }, default: true, sortable: true, width: 140 },
  { id: "proxima", get label() { return t("automation.proximaVez", "Próxima vez"); }, default: true, sortable: true, width: 140 },
  { id: "casos", get label() { return t("automation.casosAgora", "Casos agora"); }, default: true, sortable: true, align: "right", width: 120, filterKind: /** @type {const} */ ("num") },
];
const FILTROS = ["situacao", "quando", "faz"];

/** @param {(v: string|null) => string} hora como a fazenda escreve a hora dela @returns {(l: LinhaDaAutomacao, coluna: string) => string} */
export const valorDaAutomacao = (hora) => (l, coluna) => {
  switch (coluna) {
    case "nome": return l.nome;
    case "quando": return quandoEmPalavras(l.quando);
    case "faz": return fazEmPalavras(l.faz);
    case "situacao": return ROTULO_DA_SITUACAO[l.situacao];
    case "ultima": return hora(l.ultima_em);
    // Por fato, ela roda a cada passada: a próxima vez é a do próximo fato.
    case "proxima": return l.quando?.tipo === "fato" ? "" : hora(l.proxima_em);
    case "casos": return l.casos === null ? "" : numeroNaTela(l.casos);
    default: return "";
  }
};
/** @param {(l: LinhaDaAutomacao, coluna: string) => string} valor @returns {(l: LinhaDaAutomacao, coluna: string) => React.ReactNode} */
const celula = (valor) => (l, coluna) => (coluna === "situacao" ? <span title={l.erro ?? undefined}><SeloDaAutomacao situacao={l.situacao} /></span> : valor(l, coluna) || "–");

/** @param {LinhaDaAutomacao} l */
function LinhaCelular(l) {
  return (
    <div className="ds-linha__conteudo" data-testid="studio-linha-celular">
      <span className="ds-linha__texto">
        <span className="ds-linha__titulo"><span className="ds-linha__nome">{l.nome}</span></span>
        <span className="ds-linha__detalhe">{[quandoEmPalavras(l.quando), fazEmPalavras(l.faz).toLowerCase()].filter(Boolean).join(" · ")}</span>
      </span>
      <span className="ds-linha__valor"><SeloDaAutomacao situacao={l.situacao} /></span>
    </div>
  );
}
/** @param {LinhaDaAutomacao} a @param {LinhaDaAutomacao} b @param {string} coluna */
const comparar = (a, b, coluna) => {
  if (coluna === "ultima") return String(a.ultima_em ?? "").localeCompare(String(b.ultima_em ?? ""));
  if (coluna === "proxima") return String(a.proxima_em ?? "").localeCompare(String(b.proxima_em ?? ""));
  if (coluna === "casos") return Number(a.casos ?? -1) - Number(b.casos ?? -1);
  return null;
};

/** @param {any} props `valor`: o de cada coluna, em texto */
export default function TabelaDeAutomacoes({ linhas, valor, ...props }) {
  const celular = useCelular();
  return (
    <CadastroBase1Grade
      rows={linhas} columns={AUTOMACOES_COLUNAS} storageKey="colunas_mak_automacoes" droppableId="colunas-mak-automacoes" getFieldValue={valor} renderCell={celula(valor)}
      defaultSortKey="nome" quickFilterIds={FILTROS} compararParaOrdenar={comparar} emptyText={t("automation.nenhuma", "Nenhuma automação ainda")} cardsTitleColId="nome" cardsBody={celular ? LinhaCelular : undefined}
      {...props}
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
    />
  );
}
