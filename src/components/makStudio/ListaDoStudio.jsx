import React, { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { MenuSuspensoNaPagina, useMenuSuspenso } from "@/components/common/MenuSuspenso";
import { JanelaDaIdentidade, guardarEmArquivo } from "./JanelasDaCopia";
import TabelaStudio, { STUDIO_COLUNAS, valorDoStudio } from "./TabelaStudio";
import { CHAVE_DO_STUDIO } from "./useMesaDoStudio";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import useChatDaTela from "@/hooks/useChatDaTela";
import { fraseDaRecusa, listarDoStudio } from "@/services/makStudioService";
import { ICONE_DA_ACAO, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { useCelular } from "@/components/common/MobileSheet";
import { t } from "@/lib/i18n";
import { semAcento } from "../../../compartilhado/makStudio/constantes.js";

/** @typedef {import("@/domain/makStudio/listaDoStudio").LinhaDoStudio} LinhaDoStudio */
const [Editar, Exportar] = [ICONE_DA_ACAO.editar.web, ICONE_DA_ACAO.exportar.web];
const nada = () => {};
/** O botão que abriu: o "+ Novo" do computador ou o "+" do celular. */
const botaoNovo = () => document.querySelector(".mg-act-novo, .mk-dial__fab, .mk-sheet__new");

/** Os módulos e aplicativos criados. @param {{ abrir: (linha: LinhaDoStudio) => void, comecar: (como: "conversa"|"modelo"|"branco"|"cadastro") => void, barra?: React.ReactNode }} props */
export default function ListaDoStudio({ abrir, comecar, barra = null }) {
  const cliente = useQueryClient();
  const chat = useChatDaTela();
  const [menu, setMenu] = useState(false);
  const [identidade, setIdentidade] = useState(/** @type {LinhaDoStudio|null} */ (null));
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
  /** O módulo marcado: aplicativo de vários módulos e campos de um cadastro não se copiam nem têm categoria. */
  const marcada = /** @type {LinhaDoStudio|undefined} */ (c.chrome.selectedIds.length === 1 ? c.recordNavRows.find((/** @type {any} */ l) => l.id === c.chrome.selectedIds[0] && l.modulo_id) : undefined);
  const celular = useCelular();
  const itens = [
    ...(chat.existe ? [{ id: "conversa", titulo: t("studio.criarPelaConversa", "Criar pela conversa"), simbolo: sfDaAcao("criarPelaConversa") }] : []),
    { id: "modelo", titulo: t("studio.usarUmModeloPronto", "Usar um modelo pronto"), simbolo: sfDaAcao("usarModelo") },
    { id: "branco", titulo: t("studio.comecarEmBranco", "Começar em branco"), simbolo: sfDaAcao("novo") },
    { id: "arquivo", titulo: t("studio.trazerDeArquivo", "Trazer de um arquivo"), simbolo: sfDaAcao("importar") },
    { id: "cadastro", titulo: t("studio.camposNumCadastro", "Campos num cadastro"), simbolo: sfDaAcao("camposNumCadastro") },
  ];
  const escolher = (/** @type {string|{ copiar: LinhaDoStudio }} */ como) => comecar(/** @type {any} */ (como));
  const guardar = async (/** @type {LinhaDoStudio} */ l) => guardarEmArquivo(l, (await cliente.fetchQuery({ queryKey: [CHAVE_DO_STUDIO, "definicoes"], queryFn: listarDoStudio, staleTime: 60_000 })).modulos);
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
        controller={{ ...c, saving: false, handleEdit: abrir, handleEditSelected: abrirMarcado, handleDuplicateSelected: () => { if (marcada) escolher({ copiar: marcada }); }, onViewModeChange: (/** @type {string} */ m) => (m === "record" ? void abrirMarcado() : c.onViewModeChange(m)) }}
        listErrorMessage={fraseDaRecusa(c.listaQueryError, t("studio.naoDeuParaCarregar", "Não foi possível carregar os módulos. Confira a internet e tente de novo."))}
        recordForm={null}
        showDelete={false}
        showDuplicate={Boolean(marcada)}
        additionalMoreActions={[
          { key: "identidade", label: t("studio.nomeCategoriaIcone", "Nome, categoria e ícone"), icon: <Editar className="h-4 w-4" />, simbolo: sfDaAcao("editar"), disabled: !marcada, onSelect: () => setIdentidade(marcada ?? null) },
          { key: "arquivo", label: t("studio.guardarEmArquivo", "Guardar em arquivo"), icon: <Exportar className="h-4 w-4" />, simbolo: sfDaAcao("exportar"), disabled: !marcada, hidden: !podeImprimirEExportar(), onSelect: () => { if (marcada) void guardar(marcada); } },
        ]}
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
      {identidade ? <JanelaDaIdentidade linha={identidade} aoFechar={() => setIdentidade(null)} /> : null}
      <MenuSuspensoNaPagina aberto={naPagina} aoFechar={fechar} ancora={botaoNovo} rotulo={t("common.novo", "Novo")} itens={itens} aoEscolher={escolher} alinhar={celular ? "end" : "start"} testId="studio-menu-novo" />
    </>
  );
}
