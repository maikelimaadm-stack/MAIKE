import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { useCelular } from "@/components/common/MobileSheet";
import SeloDaSituacao from "./SeloDaSituacao";
import { ROTULO_DA_SITUACAO, ROTULO_DO_TIPO } from "@/domain/makStudio/textosDoStudio";
import { ROTULO_DA_CATEGORIA } from "@/domain/makStudio/identidade";
import { dataNaTela, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** @typedef {import("@/domain/makStudio/listaDoStudio").LinhaDoStudio} LinhaDoStudio */

export const STUDIO_COLUNAS = [
  { id: "nome", get label() { return t("common.nome", "Nome"); }, default: true, sortable: true, width: 280 },
  { id: "tipo", get label() { return t("studio.tipo", "Tipo"); }, default: true, sortable: true, width: 190 },
  { id: "categoria", get label() { return t("studio.categoria", "Categoria"); }, default: false, sortable: true, width: 150 },
  { id: "situacao", get label() { return t("common.situacao", "Situação"); }, default: true, sortable: true, width: 150 },
  { id: "versao", get label() { return t("studio.versao", "Versão"); }, default: true, sortable: true, align: "right", width: 100, filterKind: /** @type {const} */ ("num") },
  { id: "sem_internet", get label() { return t("studio.semInternet", "Sem internet"); }, default: true, sortable: true, width: 140 },
  { id: "registros", get label() { return t("studio.registros", "Registros"); }, default: true, sortable: true, align: "right", width: 110, filterKind: /** @type {const} */ ("num") },
  { id: "alterado_em", get label() { return t("studio.alteradoEm", "Alterado em"); }, default: true, sortable: true, width: 130, filterKind: /** @type {const} */ ("data") },
];
const FILTROS = ["situacao", "tipo", "sem_internet"];

/** @param {LinhaDoStudio} l @param {string} coluna */
export function valorDoStudio(l, coluna) {
  switch (coluna) {
    case "nome": return l.nome;
    case "tipo": return ROTULO_DO_TIPO[l.tipo];
    case "categoria": return ROTULO_DA_CATEGORIA[l.categoria ?? ""] ?? "";
    case "situacao": return ROTULO_DA_SITUACAO[l.situacao];
    case "versao": return l.versao === null ? "" : String(l.versao);
    case "sem_internet": return l.sem_internet ? t("common.sim", "Sim") : t("common.nao", "Não");
    case "registros": return l.registros ? numeroNaTela(l.registros) : "";
    case "alterado_em": return l.alterado_em ? dataNaTela(new Date(l.alterado_em)) : "";
    default: return "";
  }
}

/** @param {LinhaDoStudio} l @param {string} coluna */
const celula = (l, coluna) => (coluna === "situacao" ? <SeloDaSituacao situacao={l.situacao} /> : valorDoStudio(l, coluna) || "–");

/** A linha do celular: o nome, o que é embaixo e a situação à direita. @param {LinhaDoStudio} l */
function LinhaCelular(l) {
  return (
    <div className="ds-linha__conteudo" data-testid="studio-linha-celular">
      <span className="ds-linha__texto">
        <span className="ds-linha__titulo"><span className="ds-linha__nome">{l.nome}</span></span>
        <span className="ds-linha__detalhe">{[ROTULO_DO_TIPO[l.tipo], l.sem_internet ? t("studio.semInternetMinusculo", "sem internet") : ""].filter(Boolean).join(" · ")}</span>
      </span>
      <span className="ds-linha__valor"><SeloDaSituacao situacao={l.situacao} /></span>
    </div>
  );
}

/** Data e número se ordenam pelo valor, não pelo texto. @param {LinhaDoStudio} a @param {LinhaDoStudio} b @param {string} coluna */
const comparar = (a, b, coluna) => {
  if (coluna === "alterado_em") return String(a.alterado_em ?? "").localeCompare(String(b.alterado_em ?? ""));
  if (coluna === "versao" || coluna === "registros") return Number(a[coluna] ?? 0) - Number(b[coluna] ?? 0);
  return null;
};

/** @param {any} props */
export default function TabelaStudio({ linhas, ...props }) {
  const celular = useCelular();
  return (
    <CadastroBase1Grade
      rows={linhas}
      columns={STUDIO_COLUNAS}
      storageKey="colunas_mak_studio"
      droppableId="colunas-mak-studio"
      getFieldValue={valorDoStudio}
      renderCell={celula}
      defaultSortKey="nome"
      quickFilterIds={FILTROS}
      compararParaOrdenar={comparar}
      emptyText={t("studio.nenhumModulo", "Nenhum módulo criado ainda")}
      cardsTitleColId="nome"
      cardsBody={celular ? LinhaCelular : undefined}
      {...props}
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
    />
  );
}
