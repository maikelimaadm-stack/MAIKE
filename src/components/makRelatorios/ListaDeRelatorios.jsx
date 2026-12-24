import React, { useCallback, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { MenuSuspensoNaPagina, useMenuSuspenso } from "@/components/common/MenuSuspenso";
import { useCelular } from "@/components/common/MobileSheet";
import JanelaDosArquivados from "@/components/makStudio/JanelaDosArquivados";
import { SeloDoRelatorio } from "./PecasDoRelatorio";
import { CHAVE_DOS_RELATORIOS, useMontadorDoRelatorio } from "./useMesaDoRelatorio";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import useChatDaTela from "@/hooks/useChatDaTela";
import { ROTULO_DA_SITUACAO, nomeDaComparacao, periodoNaTela } from "@/domain/makRelatorios/palavras";
import { fraseDaRecusa, listarArquivados, listarRelatorios, trazerDeVolta } from "@/services/makRelatoriosService";
import { sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";
import { semAcento } from "../../../compartilhado/makStudio/constantes.js";

/** @typedef {import("@/domain/makRelatorios/lista").LinhaDoRelatorio & { dados?: string }} LinhaDoRelatorio */
export const RELATORIOS_COLUNAS = [
  { id: "nome", get label() { return t("common.nome", "Nome"); }, default: true, sortable: true, width: 270 },
  { id: "dados", get label() { return t("reports.dados", "Dados"); }, default: true, sortable: true, width: 200 },
  { id: "periodo", get label() { return t("automation.periodo", "Período"); }, default: true, sortable: true, width: 160 },
  { id: "comparar", get label() { return t("reports.comparaCom", "Compara com"); }, default: true, sortable: true, width: 200 },
  { id: "situacao", get label() { return t("reports.quemAbre", "Quem abre"); }, default: true, sortable: true, width: 130 },
];
const FILTROS = ["dados", "situacao"];
const nada = () => {};
const botaoNovo = () => document.querySelector(".mg-act-novo, .mk-dial__fab, .mk-sheet__new");

/** @param {LinhaDoRelatorio} l @param {string} coluna */
export function valorDoRelatorio(l, coluna) {
  switch (coluna) {
    case "nome": return l.nome;
    case "dados": return l.dados ?? "";
    case "periodo": return periodoNaTela(l.periodo);
    case "comparar": return l.comparar ? nomeDaComparacao(l.comparar) : "";
    case "situacao": return ROTULO_DA_SITUACAO[l.situacao];
    default: return "";
  }
}
/** @param {LinhaDoRelatorio} l @param {string} coluna */
const celula = (l, coluna) => (coluna === "situacao" ? <SeloDoRelatorio situacao={l.situacao} /> : valorDoRelatorio(l, coluna) || "–");
/** @param {LinhaDoRelatorio} l */
const LinhaCelular = (l) => (
  <div className="ds-linha__conteudo" data-testid="studio-linha-celular">
    <span className="ds-linha__texto">
      <span className="ds-linha__titulo"><span className="ds-linha__nome">{l.nome}</span></span>
      <span className="ds-linha__detalhe">{[l.dados, periodoNaTela(l.periodo).toLowerCase()].filter(Boolean).join(" · ")}</span>
    </span>
    <span className="ds-linha__valor"><SeloDoRelatorio situacao={l.situacao} /></span>
  </div>
);

/** Os relatórios que ela abre nesta fazenda. @param {{ alto: React.ReactNode, empresaId: string, abrir: (chave: string) => void, comecar: (como: "conversa"|"pronto"|"branco") => void, duplicar: (chave: string) => void }} props */
export default function ListaDeRelatorios({ alto, empresaId, abrir, comecar, duplicar }) {
  const cliente = useQueryClient();
  const celular = useCelular();
  const chat = useChatDaTela();
  const montador = useMontadorDoRelatorio();
  const [menu, setMenu] = useState(false);
  const [arquivados, setArquivados] = useState(false);
  const buscar = t("reports.buscarRelatorios", "Buscar relatórios…");
  const novo = t("common.novo", "Novo");
  const fontes = montador.data?.existe.fontes;
  const fetchPage = useCallback(async (/** @type {{ limit: number, q?: string }} */ { limit, q }) => {
    const linhas = await cliente.fetchQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "linhas", empresaId], queryFn: () => listarRelatorios(empresaId) });
    const termo = semAcento(q ?? "");
    const items = linhas.filter((l) => semAcento(l.nome).includes(termo));
    return { items, next_cursor: null, has_more: false, total: items.length, limit };
  }, [cliente, empresaId]);
  const valor = useCallback((/** @type {LinhaDoRelatorio} */ l, /** @type {string} */ coluna) => valorDoRelatorio({ ...l, dados: fontes?.[l.fonte ?? ""]?.nome ?? "" }, coluna), [fontes]);
  const c = useCadastroBase1Controller({
    storageKey: "colunas_mak_relatorios", columnIds: RELATORIOS_COLUNAS.map((x) => x.id), queryKey: [CHAVE_DOS_RELATORIOS, "lista", empresaId], fetchPage,
    duplicateLabelField: "nome", searchPlaceholder: buscar, exportFileName: "relatorios.csv", exportColumns: RELATORIOS_COLUNAS, getExportFieldValue: valor,
    getRecordTitle: (l) => l?.nome ?? "", getRecordCode: () => undefined, getSearchHaystack: (l) => l.nome, mapSearchSuggestion: (l) => ({ id: l.id, label: l.nome }),
    matchRowId: (l, id) => l.id === id, getRowId: (l) => l.id, findRowById: (linhas, id) => linhas.find((l) => l.id === id),
    onSubmitRecord: nada, onRequestDeleteMutation: nada,
  });
  const { visibleRows } = c;
  const linhas = useMemo(() => visibleRows.map((/** @type {LinhaDoRelatorio} */ l) => ({ ...l, dados: fontes?.[l.fonte ?? ""]?.nome ?? "" })), [visibleRows, fontes]);
  const marcado = c.recordNavRows.find((/** @type {any} */ x) => x.id === c.chrome.selectedIds[0]);
  const abrirMarcado = () => { const l = marcado ?? c.recordNavRows[0]; if (l) abrir(l.id); return Boolean(l); };
  const itens = [
    ...(chat.existe ? [{ id: "conversa", titulo: t("automation.pedirAoMakIa", "Pedir ao MAK IA"), simbolo: sfDaAcao("criarPelaConversa") }] : []),
    { id: "pronto", titulo: t("reports.usarUmPronto", "Usar um pronto"), simbolo: sfDaAcao("usarModelo") },
    { id: "branco", titulo: t("automation.comecarEmBranco", "Começar em branco"), simbolo: sfDaAcao("novo") },
  ];
  const escolher = (/** @type {string} */ id) => comecar(/** @type {any} */ (id));
  const fechar = useCallback(() => setMenu(false), []);
  const naPagina = useMenuSuspenso({ aberto: menu, ancora: botaoNovo, itens, titulo: novo, aoEscolher: escolher, aoFechar: fechar });
  return (
    <>
      <CadastroBase1Screen
        workspaceTitle="MAK Studio" searchPlaceholder={buscar} formId="mak-relatorios" createLabel={novo} createText={novo} columnsForCardsToolbar={RELATORIOS_COLUNAS}
        controller={{ ...c, saving: false, handleEdit: (/** @type {any} */ l) => abrir(l.id), handleEditSelected: abrirMarcado, onViewModeChange: (/** @type {string} */ m) => (m === "record" ? void abrirMarcado() : c.onViewModeChange(m)) }}
        listErrorMessage={fraseDaRecusa(c.listaQueryError, t("reports.naoCarregou", "Não foi possível carregar os relatórios. Confira a internet e tente de novo."))}
        additionalMoreActions={[...(montador.data?.pode?.publicar ? [{ key: "arquivados", label: t("automation.avisosArquivados", "Arquivados"), simbolo: "archivebox", onSelect: () => setArquivados(true) }] : []), { key: "duplicar", label: t("common.duplicar", "Duplicar"), simbolo: sfDaAcao("duplicar"), hidden: !marcado, onSelect: () => { if (marcado) duplicar(marcado.id); } }]}
        recordForm={null} showDelete={false} showDuplicate={false} onCreate={() => setMenu(true)} deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
        contagemNomes={{ um: t("reports.relatorioMinusculo", "relatório"), varios: t("reports.relatoriosMinusculo", "relatórios") }} listBanner={alto}
        listSlot={(
          <CadastroBase1Grade
            rows={linhas} columns={RELATORIOS_COLUNAS} storageKey="colunas_mak_relatorios" droppableId="colunas-mak-relatorios" getFieldValue={valorDoRelatorio} renderCell={celula}
            defaultSortKey="nome" quickFilterIds={FILTROS} emptyText={t("reports.nenhum", "Nenhum relatório ainda")} cardsTitleColId="nome" cardsBody={celular ? LinhaCelular : undefined}
            onOpen={(/** @type {LinhaDoRelatorio} */ l) => abrir(l.id)} isLoading={c.isLoading} showConfigColunas={c.showConfigColunas} setShowConfigColunas={c.setShowConfigColunas} searchQuery="" matchesSearch={c.matchesSearch}
            resetFiltersKey={c.chrome.resetFiltersKey} onSelectionChange={c.chrome.onSelectionChange} onFiltersActiveChange={c.chrome.setFiltersActive} viewMode={c.chrome.viewMode === "cards" ? "cards" : "table"}
            cardFields={c.cardsPrefs.cardFields} cardsPerRow={c.cardsPrefs.cardsPerRow} configureColumnsAnchorRef={c.configureColumnsAnchorRef} {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
          />
        )}
      />
      <MenuSuspensoNaPagina aberto={naPagina} aoFechar={fechar} ancora={botaoNovo} rotulo={novo} itens={itens} aoEscolher={escolher} alinhar="start" testId="relatorio-menu-novo" />
      {arquivados ? <JanelaDosArquivados chave={CHAVE_DOS_RELATORIOS} empresaId={empresaId} listar={listarArquivados} voltar={trazerDeVolta} frase={fraseDaRecusa} vazio={t("reports.nenhumArquivado", "Nenhum relatório arquivado.")} aoFechar={() => setArquivados(false)} /> : null}
    </>
  );
}
