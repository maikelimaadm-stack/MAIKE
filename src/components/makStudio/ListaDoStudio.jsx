import React, { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { MenuSuspensoNaPagina, useMenuSuspenso } from "@/components/common/MenuSuspenso";
import TabelaStudio, { STUDIO_COLUNAS, valorDoStudio } from "./TabelaStudio";
import { CHAVE_DO_STUDIO } from "./useMesaDoStudio";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import useChatDaTela from "@/hooks/useChatDaTela";
import { fraseDaRecusa, listarDoStudio } from "@/services/makStudioService";
import { sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { useCelular } from "@/components/common/MobileSheet";
import { t } from "@/lib/i18n";
import { semAcento } from "../../../compartilhado/makStudio/constantes.js";

/** @typedef {import("@/domain/makStudio/listaDoStudio").LinhaDoStudio} LinhaDoStudio */
const nada = () => {};
/** O botão que abriu: o "+ Novo" do computador ou o "+" do celular. */
const botaoNovo = () => document.querySelector(".mg-act-novo, .mk-dial__fab, .mk-sheet__new");

/** Os módulos e aplicativos criados. @param {{ abrir: (linha: LinhaDoStudio) => void, comecar: (como: "conversa"|"modelo"|"branco"|"cadastro") => void, barra?: React.ReactNode }} props */
export default function ListaDoStudio({ abrir, comecar, barra = null }) {
  const cliente = useQueryClient();
  const chat = useChatDaTela();
  const [menu, setMenu] = useState(false);
  const buscar = t("studio.buscarModulos", "Buscar módulos…");
  const fetchPage = useCallback(async (/** @type {{ limit: number, q?: string }} */ { limit, q }) => {
    const { linhas } = await cliente.fetchQuery({ queryKey: [CHAVE_DO_STUDIO, "definicoes"], queryFn: listarDoStudio });
    const termo = semAcento(q ?? "");
    const items = linhas.filter((l) => semAcento(l.nome).includes(termo));
    return { items, next_cursor: null, has_more: false, total: items.length, limit };
  }, [cliente]);
  const c = useCadastroBase1Controller({
    storageKey: "colunas_mak_studio", columnIds: STUDIO_COLUNAS.map((x) => x.id), queryKey: [CHAVE_DO_STUDIO, "lista"], fetchPage,
    duplicateLabelField: "nome", searchPlaceholder: buscar, exportFileName: "mak-studio.csv", exportColumns: STUDIO_COLUNAS, getExportFieldValue: valorDoStudio,
    getRecordTitle: (l) => l?.nome ?? "", getRecordCode: () => undefined, getSearchHaystack: (l) => l.nome, mapSearchSuggestion: (l) => ({ id: l.id, label: l.nome }),
    matchRowId: (l, id) => l.id === id, getRowId: (l) => l.id, findRowById: (linhas, id) => linhas.find((l) => l.id === id),
    onSubmitRecord: nada, onRequestDeleteMutation: nada,
  });
  /** Abrir vai para o endereço do módulo, não para o registro da lista. */
  const abrirMarcado = () => {
    const linha = c.recordNavRows.find((/** @type {any} */ l) => l.id === c.chrome.selectedIds[0]) ?? c.recordNavRows[0];
    if (!linha) return false;
    abrir(/** @type {LinhaDoStudio} */ (linha));
    return true;
  };
  const celular = useCelular();
  const itens = [
    ...(chat.existe ? [{ id: "conversa", titulo: t("studio.criarPelaConversa", "Criar pela conversa"), simbolo: sfDaAcao("criarPelaConversa") }] : []),
    { id: "modelo", titulo: t("studio.usarUmModeloPronto", "Usar um modelo pronto"), simbolo: sfDaAcao("usarModelo") },
    { id: "branco", titulo: t("studio.comecarEmBranco", "Começar em branco"), simbolo: sfDaAcao("novo") },
    { id: "cadastro", titulo: t("studio.camposNumCadastro", "Campos num cadastro"), simbolo: sfDaAcao("camposNumCadastro") },
  ];
  const escolher = (/** @type {string} */ id) => comecar(/** @type {any} */ (id));
  const fechar = useCallback(() => setMenu(false), []);
  const naPagina = useMenuSuspenso({ aberto: menu, ancora: botaoNovo, itens, titulo: t("common.novo", "Novo"), aoEscolher: escolher, aoFechar: fechar });
  return (
    <>
      <CadastroBase1Screen
        workspaceTitle="MAK Studio"
        searchPlaceholder={buscar}
        formId="mak-studio"
        listBanner={barra}
        columnsForCardsToolbar={STUDIO_COLUNAS}
        controller={{ ...c, saving: false, handleEdit: abrir, handleEditSelected: abrirMarcado, onViewModeChange: (/** @type {string} */ m) => (m === "record" ? void abrirMarcado() : c.onViewModeChange(m)) }}
        listErrorMessage={fraseDaRecusa(c.listaQueryError, t("studio.naoDeuParaCarregar", "Não foi possível carregar os módulos. Confira a internet e tente de novo."))}
        recordForm={null}
        showDelete={false}
        showDuplicate={false}
        onCreate={() => setMenu(true)}
        deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
        listSlot={(
          <TabelaStudio
            linhas={c.visibleRows}
            onOpen={abrir}
            isLoading={c.isLoading}
            showConfigColunas={c.showConfigColunas}
            setShowConfigColunas={c.setShowConfigColunas}
            searchQuery=""
            matchesSearch={c.matchesSearch}
            resetFiltersKey={c.chrome.resetFiltersKey}
            onSelectionChange={c.chrome.onSelectionChange}
            onFiltersActiveChange={c.chrome.setFiltersActive}
            viewMode={c.chrome.viewMode === "cards" ? "cards" : "table"}
            cardFields={c.cardsPrefs.cardFields}
            cardsPerRow={c.cardsPrefs.cardsPerRow}
            configureColumnsAnchorRef={c.configureColumnsAnchorRef}
          />
        )}
      />
      <MenuSuspensoNaPagina aberto={naPagina} aoFechar={fechar} ancora={botaoNovo} rotulo={t("common.novo", "Novo")} itens={itens} aoEscolher={escolher} alinhar={celular ? "end" : "start"} testId="studio-menu-novo" />
    </>
  );
}
