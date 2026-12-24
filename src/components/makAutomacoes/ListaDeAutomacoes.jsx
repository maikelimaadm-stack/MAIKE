import React, { useCallback, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { MenuSuspensoNaPagina, useMenuSuspenso } from "@/components/common/MenuSuspenso";
import JanelaDosArquivados from "@/components/makStudio/JanelaDosArquivados";
import JanelaDeAvisos, { AvisosEsperando, useAvisosNovos } from "./JanelaDeAvisos";
import JanelaDePropostas, { LancamentosEsperando, usePropostas } from "./JanelaDePropostas";
import TabelaDeAutomacoes, { AUTOMACOES_COLUNAS, valorDaAutomacao } from "./TabelaDeAutomacoes";
import { CHAVE_DAS_AUTOMACOES } from "./useMesaDaAutomacao";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { useHoraDaFazenda } from "@/hooks/useFusoDaFazenda";
import useChatDaTela from "@/hooks/useChatDaTela";
import { fraseDaRecusa, ligarAutomacao, listarArquivadas, listarAutomacoes, trazerDeVolta } from "@/services/makAutomacoesService";
import { ICONE_DA_ACAO, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";
import { semAcento } from "../../../compartilhado/makStudio/constantes.js";

/** @typedef {import("@/domain/makAutomacoes/lista").LinhaDaAutomacao} LinhaDaAutomacao */
const nada = () => {};
/** O botão que abriu: o "+ Nova" do computador ou o "+" do celular. */
const botaoNovo = () => document.querySelector(".mg-act-novo, .mk-dial__fab, .mk-sheet__new");

/** As automações desta fazenda. @param {{ barra: React.ReactNode, empresaId: string, abrir: (id: string) => void, comecar: (como: "conversa"|"pronta"|"branco") => void, duplicar: (id: string) => void }} props */
export default function ListaDeAutomacoes({ barra, empresaId, abrir, comecar, duplicar }) {
  const cliente = useQueryClient();
  const chat = useChatDaTela();
  const [menu, setMenu] = useState(false);
  const [propostas, setPropostas] = useState(false);
  const [avisos, setAvisos] = useState(false);
  const [arquivadas, setArquivadas] = useState(false);
  const prontas = usePropostas(empresaId);
  const novos = useAvisosNovos(empresaId).data;
  const hora = useHoraDaFazenda(empresaId);
  const valor = useMemo(() => valorDaAutomacao(hora), [hora]);
  const buscar = t("automation.buscar", "Buscar automações…");
  const nova = t("automation.nova", "Nova");
  const fetchPage = useCallback(async (/** @type {{ limit: number, q?: string }} */ { limit, q }) => {
    const linhas = await cliente.fetchQuery({ queryKey: [CHAVE_DAS_AUTOMACOES, "linhas", empresaId], queryFn: () => listarAutomacoes(empresaId) });
    const termo = semAcento(q ?? "");
    const items = linhas.filter((l) => semAcento(l.nome).includes(termo));
    return { items, next_cursor: null, has_more: false, total: items.length, limit };
  }, [cliente, empresaId]);
  const c = useCadastroBase1Controller({
    storageKey: "colunas_mak_automacoes", columnIds: AUTOMACOES_COLUNAS.map((x) => x.id), queryKey: [CHAVE_DAS_AUTOMACOES, "lista", empresaId], fetchPage,
    duplicateLabelField: "nome", searchPlaceholder: buscar, exportFileName: "automacoes.csv", exportColumns: AUTOMACOES_COLUNAS, getExportFieldValue: valor,
    getRecordTitle: (l) => l?.nome ?? "", getRecordCode: () => undefined, getSearchHaystack: (l) => l.nome, mapSearchSuggestion: (l) => ({ id: l.id, label: l.nome }),
    matchRowId: (l, id) => l.id === id, getRowId: (l) => l.id, findRowById: (linhas, id) => linhas.find((l) => l.id === id),
    onSubmitRecord: nada, onRequestDeleteMutation: nada,
  });
  const marcada = /** @type {LinhaDaAutomacao|undefined} */ (c.recordNavRows.find((/** @type {any} */ l) => l.id === c.chrome.selectedIds[0]));
  const abrirMarcada = () => { const l = marcada ?? c.recordNavRows[0]; if (l) abrir(l.id); return Boolean(l); };
  const trocar = async (/** @type {LinhaDaAutomacao} */ l) => {
    const ativo = l.situacao !== "ligada";
    try {
      await ligarAutomacao({ id: l.id, empresaId, ativo });
      notifySuccess(ativo ? t("automation.ligouNome", "{{nome}} está ligada", { nome: l.nome }) : t("automation.desligouNome", "{{nome}} está desligada", { nome: l.nome }));
    } catch (e) {
      notifyWarning(t("automation.naoDeu", "Não deu para mudar"), fraseDaRecusa(e, t("automation.confiraAInternet", "Confira a internet e tente de novo.")));
    } finally {
      await cliente.invalidateQueries({ queryKey: [CHAVE_DAS_AUTOMACOES] });
    }
  };
  const itens = [
    ...(chat.existe ? [{ id: "conversa", titulo: t("automation.pedirAoMakIa", "Pedir ao MAK IA"), simbolo: sfDaAcao("criarPelaConversa") }] : []),
    { id: "pronta", titulo: t("automation.usarUmaPronta", "Usar uma pronta"), simbolo: sfDaAcao("usarModelo") },
    { id: "branco", titulo: t("automation.comecarEmBranco", "Começar em branco"), simbolo: sfDaAcao("novo") },
  ];
  const escolher = (/** @type {string} */ id) => comecar(/** @type {any} */ (id));
  const fechar = useCallback(() => setMenu(false), []);
  const naPagina = useMenuSuspenso({ aberto: menu, ancora: botaoNovo, itens, titulo: nova, aoEscolher: escolher, aoFechar: fechar });
  return (
    <>
      <CadastroBase1Screen
        workspaceTitle="MAK Studio"
        searchPlaceholder={buscar}
        formId="mak-automacoes"
        createLabel={nova}
        createText={nova}
        columnsForCardsToolbar={AUTOMACOES_COLUNAS}
        controller={{ ...c, saving: false, handleEdit: (/** @type {any} */ l) => abrir(l.id), handleEditSelected: abrirMarcada, onViewModeChange: (/** @type {string} */ m) => (m === "record" ? void abrirMarcada() : c.onViewModeChange(m)) }}
        listErrorMessage={fraseDaRecusa(c.listaQueryError, t("automation.naoCarregou", "Não foi possível carregar as automações. Confira a internet e tente de novo."))}
        recordForm={null}
        showDelete={false}
        showDuplicate={false}
        onCreate={() => setMenu(true)}
        additionalMoreActions={[{ key: "avisos", label: t("automation.avisos", "Avisos"), simbolo: sfDaAcao("camposDaLista"), onSelect: () => setAvisos(true) }, { key: "prontos", label: t("automation.lancamentosProntos", "Lançamentos prontos"), simbolo: sfDaAcao("historico"), onSelect: () => setPropostas(true) }, { key: "arquivados", label: t("automation.avisosArquivados", "Arquivados"), simbolo: "archivebox", onSelect: () => setArquivadas(true) }, { key: "duplicar", label: t("common.duplicar", "Duplicar"), simbolo: sfDaAcao("duplicar"), hidden: !marcada, onSelect: () => { if (marcada) duplicar(marcada.id); } }, { key: "ligar", label: marcada?.situacao === "ligada" ? t("automation.desligar", "Desligar") : t("automation.ligar", "Ligar"), simbolo: "power", hidden: !marcada?.publicada, onSelect: () => { if (marcada) void trocar(marcada); } }]}
        deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
        contagemNomes={{ um: t("automation.automacao", "automação"), varios: t("automation.automacoesMinusculo", "automações") }}
        listBanner={(
          <>
            {barra}
            {novos?.novos ? <AvisosEsperando quantos={novos.novos} criticos={novos.criticos} aoVer={() => setAvisos(true)} /> : null}
            {prontas.data?.length ? <LancamentosEsperando quantos={prontas.data.length} mais={prontas.hasNextPage} aoVer={() => setPropostas(true)} /> : null}
          </>
        )}
        listSlot={(
          <TabelaDeAutomacoes
            linhas={c.visibleRows}
            valor={valor}
            onOpen={(/** @type {LinhaDaAutomacao} */ l) => abrir(l.id)}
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
      <MenuSuspensoNaPagina aberto={naPagina} aoFechar={fechar} ancora={botaoNovo} rotulo={nova} itens={itens} aoEscolher={escolher} alinhar="start" testId="automacao-menu-novo" />
      {avisos ? <JanelaDeAvisos empresaId={empresaId} aoVerPropostas={() => setPropostas(true)} aoFechar={() => setAvisos(false)} /> : null}
      {arquivadas ? <JanelaDosArquivados chave={CHAVE_DAS_AUTOMACOES} empresaId={empresaId} listar={listarArquivadas} voltar={trazerDeVolta} frase={fraseDaRecusa} vazio={t("automation.nenhumaArquivada", "Nenhuma automação arquivada.")} aoFechar={() => setArquivadas(false)} /> : null}
      {propostas ? <JanelaDePropostas empresaId={empresaId} aoFechar={() => setPropostas(false)} /> : null}
    </>
  );
}
