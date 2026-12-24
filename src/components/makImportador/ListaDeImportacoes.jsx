import React, { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { useCelular } from "@/components/common/MobileSheet";
import { Nota } from "@/components/makStudio/PecasDoStudio";
import JanelaDeModelos from "./JanelaDeModelos";
import { SeloDaImportacao } from "./PecasDaImportacao";
import { CHAVE_DO_IMPORTADOR } from "./useMesaDaImportacao";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { ROTULO_DA_SITUACAO } from "@/domain/makImportador/palavras";
import { fraseDaRecusa, listarImportacoes } from "@/services/makImportadorService";
import { dataHoraNaTela, numeroNaTela } from "@/lib/regional/formato";
import { sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";
import { semAcento } from "../../../compartilhado/makStudio/constantes.js";

/** @typedef {import("@/domain/makImportador/palavras").LinhaDaImportacao} LinhaDaImportacao */
export const IMPORTACOES_COLUNAS = [
  { id: "arquivo", get label() { return t("importer.arquivo", "Arquivo"); }, default: true, sortable: true, width: 300 },
  { id: "cadastro", get label() { return t("importer.cadastro", "Cadastro"); }, default: true, sortable: true, width: 190 },
  { id: "linhas", get label() { return t("importer.linhas", "Linhas"); }, default: true, sortable: true, align: "right", width: 110, filterKind: /** @type {const} */ ("num") },
  { id: "gravadas", get label() { return t("importer.gravadas", "Gravadas"); }, default: true, sortable: true, align: "right", width: 120, filterKind: /** @type {const} */ ("num") },
  { id: "situacao", get label() { return t("common.situacao", "Situação"); }, default: true, sortable: true, width: 150 },
  { id: "enviada", get label() { return t("importer.enviada", "Enviada"); }, default: true, sortable: true, width: 160 },
];
const FILTROS = ["cadastro", "situacao"];
const nada = () => {};

/** @param {LinhaDaImportacao} l @param {string} coluna */
export function valorDaImportacao(l, coluna) {
  switch (coluna) {
    case "arquivo": return l.arquivo;
    case "cadastro": return l.cadastro;
    case "linhas": return numeroNaTela(l.linhas);
    case "gravadas": return l.gravadas === null ? "" : numeroNaTela(l.gravadas);
    case "situacao": return ROTULO_DA_SITUACAO[l.situacao];
    case "enviada": return dataHoraNaTela(new Date(l.enviada), { dateStyle: "short", timeStyle: "short" });
    default: return "";
  }
}
/** @param {LinhaDaImportacao} l @param {string} coluna */
const celula = (l, coluna) => (coluna === "situacao" ? <SeloDaImportacao situacao={l.situacao} /> : valorDaImportacao(l, coluna) || "–");
/** @param {LinhaDaImportacao} a @param {LinhaDaImportacao} b @param {string} coluna */
const comparar = (a, b, coluna) => (coluna === "enviada" ? a.enviada.localeCompare(b.enviada) : coluna === "linhas" ? a.linhas - b.linhas : coluna === "gravadas" ? (a.gravadas ?? -1) - (b.gravadas ?? -1) : null);
/** @param {LinhaDaImportacao} l */
const LinhaCelular = (l) => (
  <div className="ds-linha__conteudo" data-testid="studio-linha-celular">
    <span className="ds-linha__texto">
      <span className="ds-linha__titulo"><span className="ds-linha__nome">{l.arquivo}</span></span>
      <span className="ds-linha__detalhe">{l.cadastro} · {t("importer.nLinhas", { one: "{{count}} linha", other: "{{count}} linhas" }, { count: l.linhas })}</span>
    </span>
    <span className="ds-linha__valor"><SeloDaImportacao situacao={l.situacao} /></span>
  </div>
);

/** As planilhas enviadas nesta fazenda. @param {{ alto: React.ReactNode, empresaId: string, abrir: (id: string) => void, comecar: () => void }} props */
export default function ListaDeImportacoes({ alto, empresaId, abrir, comecar }) {
  const cliente = useQueryClient();
  const celular = useCelular();
  const [modelos, setModelos] = useState(false);
  const buscar = t("importer.buscar", "Buscar importações…");
  const novo = t("importer.novaImportacao", "Nova importação");
  const chave = [CHAVE_DO_IMPORTADOR, "lista", "linhas", empresaId];
  // A lista já as pediu: aqui só se olha se há outras mais antigas.
  const vieram = useQuery({ queryKey: chave, queryFn: () => listarImportacoes(empresaId), enabled: false }).data;
  const fetchPage = useCallback(async (/** @type {{ limit: number, q?: string }} */ { limit, q }) => {
    const { linhas } = await cliente.fetchQuery({ queryKey: [CHAVE_DO_IMPORTADOR, "lista", "linhas", empresaId], queryFn: () => listarImportacoes(empresaId) });
    const termo = semAcento(q ?? "");
    const items = linhas.filter((l) => semAcento(l.arquivo).includes(termo));
    return { items, next_cursor: null, has_more: false, total: items.length, limit };
  }, [cliente, empresaId]);
  const c = useCadastroBase1Controller({
    storageKey: "colunas_mak_importacoes", columnIds: IMPORTACOES_COLUNAS.map((x) => x.id), queryKey: [CHAVE_DO_IMPORTADOR, "lista", empresaId], fetchPage,
    duplicateLabelField: "arquivo", searchPlaceholder: buscar, exportFileName: "importacoes.csv", exportColumns: IMPORTACOES_COLUNAS, getExportFieldValue: valorDaImportacao,
    getRecordTitle: (l) => l?.arquivo ?? "", getRecordCode: () => undefined, getSearchHaystack: (l) => l.arquivo, mapSearchSuggestion: (l) => ({ id: l.id, label: l.arquivo }),
    matchRowId: (l, id) => l.id === id, getRowId: (l) => l.id, findRowById: (linhas, id) => linhas.find((l) => l.id === id),
    onSubmitRecord: nada, onRequestDeleteMutation: nada,
  });
  const abrirMarcado = () => { const l = c.recordNavRows.find((/** @type {any} */ x) => x.id === c.chrome.selectedIds[0]) ?? c.recordNavRows[0]; if (l) abrir(l.id); return Boolean(l); };
  return (
    <>
    <CadastroBase1Screen
      workspaceTitle="MAK Studio" searchPlaceholder={buscar} formId="mak-importacoes" createLabel={novo} createText={novo} columnsForCardsToolbar={IMPORTACOES_COLUNAS}
      controller={{ ...c, saving: false, handleEdit: (/** @type {any} */ l) => abrir(l.id), handleEditSelected: abrirMarcado, onViewModeChange: (/** @type {string} */ m) => (m === "record" ? void abrirMarcado() : c.onViewModeChange(m)) }}
      listErrorMessage={fraseDaRecusa(c.listaQueryError, t("importer.naoCarregou", "Não foi possível carregar as importações. Confira a internet e tente de novo."))}
      recordForm={null} showDelete={false} showDuplicate={false} additionalMoreActions={[{ key: "modelos", label: t("importer.modelos", "Modelos de planilha"), simbolo: sfDaAcao("camposDaLista"), onSelect: () => setModelos(true) }]} onCreate={comecar} deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
      contagemNomes={{ um: t("importer.importacaoMinusculo", "importação"), varios: t("importer.importacoesMinusculo", "importações") }} listBanner={<>{alto}{vieram?.ha_mais ? <Nota>{t("importer.maisRecentes", "Aqui estão as {{quantas}} mais recentes. As mais antigas continuam guardadas.", { quantas: numeroNaTela(vieram.linhas.length) })}</Nota> : null}</>}
      listSlot={(
        <CadastroBase1Grade
          rows={c.visibleRows} columns={IMPORTACOES_COLUNAS} storageKey="colunas_mak_importacoes" droppableId="colunas-mak-importacoes" getFieldValue={valorDaImportacao} renderCell={celula}
          defaultSortKey="enviada" defaultSortDir="desc" compararParaOrdenar={comparar} quickFilterIds={FILTROS} emptyText={t("importer.nenhuma", "Nenhuma planilha enviada ainda")} cardsTitleColId="arquivo" cardsBody={celular ? LinhaCelular : undefined}
          onOpen={(/** @type {LinhaDaImportacao} */ l) => abrir(l.id)} isLoading={c.isLoading} showConfigColunas={c.showConfigColunas} setShowConfigColunas={c.setShowConfigColunas} searchQuery="" matchesSearch={c.matchesSearch}
          resetFiltersKey={c.chrome.resetFiltersKey} onSelectionChange={c.chrome.onSelectionChange} onFiltersActiveChange={c.chrome.setFiltersActive} viewMode={c.chrome.viewMode === "cards" ? "cards" : "table"}
          cardFields={c.cardsPrefs.cardFields} cardsPerRow={c.cardsPrefs.cardsPerRow} configureColumnsAnchorRef={c.configureColumnsAnchorRef} {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
        />
      )}
    />
    {modelos ? <JanelaDeModelos empresaId={empresaId} aoFechar={() => setModelos(false)} /> : null}
    </>
  );
}
