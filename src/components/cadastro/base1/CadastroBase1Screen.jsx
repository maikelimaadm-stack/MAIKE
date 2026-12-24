import React, { useCallback, useEffect, useRef, useState } from "react";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import AvisoDeLeitura from "@/components/cadastro/base1/AvisoDeLeitura";
import CadastroListaChrome from "@/components/cadastro/base1/CadastroListaChrome";
import CadastroRecordHeader from "@/components/cadastro/base1/CadastroRecordHeader";
import { Base1CardsToolbar } from "@/components/cadastro/base1/Base1Cards";
import { PillBtn } from "@/components/cadastro/base1/Base1Ui";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { ConjuntoInteiroContext, MemoriaDaGradeContext, OrdemDaListaContext } from "@/components/cadastro/base1/ordemDaListaBase1";
import ImpressaoCadastroBase1, { textoFiltrosImpressaoCadastro } from "@/components/cadastro/base1/ImpressaoCadastroBase1";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { caixaDoSistemaNoIphone, confirmarNoIphone } from "@/lib/nativo/dialogoNativo";
import { useAcaoVinculos, useRegistroPedido } from "@/hooks/useVinculosDaTela";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Check = ICONE_DA_ACAO.salvar.web;
const X = ICONE_DA_ACAO.fechar.web;
const SEM_OPCOES = Object.freeze(/** @type {OpcoesDoFormulario[]} */ ([]));
const SEM_TIPOS = Object.freeze(/** @type {string[]} */ ([]));

/** @typedef {{ campo: string, consulta: { data?: any[], isError: boolean, isFetching: boolean, refetch: () => unknown } }} OpcoesDoFormulario */

/**
 * Composição compartilhada Motor Base1 — workspace + chrome + registro.
 * Lista (grade) e formulário vêm por slot do adapter de domínio.
 *
 * @param {{
 *   workspaceTitle: string,
 *   searchPlaceholder: string,
 *   createLabel?: string,
 *   attachDisabledReason?: string,
 *   formId?: string,
 *   columnsForCardsToolbar: object[],
 *   controller: import('@/hooks/useCadastroBase1Controller').CadastroBase1ControllerSurface,
 *   listErrorMessage?: string,
 *   recordForm: React.ReactNode,
 *   listSlot: React.ReactNode,
 *   deleteDialog: { title: string, descriptionOne: string, descriptionMany: (n: number) => string, confirmText?: string },
 *   recordCode?: string,
 *   extraToolbar?: React.ReactNode,
 *   extraToolbarNoMenu?: Array<{ key: string, label: string, simbolo?: string, icon?: React.ReactNode, disabled?: boolean, title?: string, onSelect: () => void }>,
 *   extraToolbarNoFlutuante?: Array<{ key: string, label: string, icon: React.ReactNode, tone?: string, onSelect: () => void }>,
 *   createText?: string,
 *   additionalMoreActions?: Array<{ key: string, label: string, icon?: React.ReactNode, simbolo?: string, disabled?: boolean, hidden?: boolean, whileEditing?: boolean, onSelect: () => void }>,
 *   exportCsvLabel?: string,
 *   onExportCsv?: () => void,
 *   onPrint?: () => void,
 *   showDelete?: boolean,
 *   showCreate?: boolean,
 *   showEdit?: boolean,
 *   showDuplicate?: boolean,
 *   listBanner?: React.ReactNode,
 *   permissaoExplicita?: boolean,
 *   onCreate?: () => void,
 *   contagemNomes?: { um: string, varios: string },
 *   resumoExtra?: React.ReactNode,
 *   recordMigalha?: boolean,
 *   recordSubtitulo?: { texto: string, semInternet?: boolean },
 *   vinculos?: string | ((linha: any) => { entidade: string, id: string, nome?: string | null } | null),
 *   registroPorTipo?: readonly string[],
 *   opcoesDoFormulario?: readonly OpcoesDoFormulario[],
 * }} props `onCreate` (opt-in, D-PROD-267): o que o botão de criar faz; padrão, o formulário do registro novo
 *   (`controller.openNew`). `contagemNomes`, `resumoExtra`, `recordMigalha` e `recordSubtitulo` (opt-in, D-PROD-744) vão
 *   para o `CadastroListaChrome`.
 *   `vinculos` (D-PROD-771): o tipo do registro no servidor, e a ação Vínculos aparece com um marcado; onde a linha não é
 *   o próprio registro (movimentos), a função que diz qual é. `registroPorTipo`: os tipos que a janela Vínculos abre aqui
 *   (padrão, o próprio `vinculos`).
 *   `opcoesDoFormulario`: as consultas que enchem os campos de lista do formulário; na edição, a que falhou vira um
 *   aviso com o nome do campo, em vez de a lista abrir vazia sem motivo.
 */
export default function CadastroBase1Screen({
  workspaceTitle,
  searchPlaceholder,
  createLabel = t("common.novo", "Novo"),
  attachDisabledReason = "Anexos disponíveis quando o cadastro tiver auditoria nativa.",
  formId,
  columnsForCardsToolbar,
  controller: c,
  listErrorMessage,
  recordForm,
  listSlot,
  deleteDialog,
  recordCode,
  extraToolbar = null,
  extraToolbarNoMenu = undefined,
  extraToolbarNoFlutuante = undefined,
  createText = undefined,
  additionalMoreActions = null,
  exportCsvLabel,
  onExportCsv,
  onPrint,
  showDelete = true,
  showCreate = true,
  showEdit = true,
  showDuplicate = true,
  listBanner = null,
  permissaoExplicita = false,
  onCreate = undefined,
  contagemNomes = undefined,
  resumoExtra = null,
  recordMigalha = false,
  recordSubtitulo = undefined,
  vinculos = undefined,
  registroPorTipo = undefined,
  opcoesDoFormulario = SEM_OPCOES,
}) {
  const opcoesQueFalharam = c.showForm && c.isEditing ? opcoesDoFormulario.filter(({ consulta }) => consulta.isError && !consulta.isFetching && !consulta.data?.length) : SEM_OPCOES;
  const memoriaDaGrade = useRef(/** @type {Record<string, any>} */ ({}));
  const [impressao, setImpressao] = useState(/** @type {any} */ (null));
  const fimDaImpressao = useCallback(() => setImpressao(null), []);
  const handlePrintPadrao = useCallback(() => {
    const pd = c?.printData;
    if (!pd || !Array.isArray(pd.columns) || typeof pd.getFieldValue !== "function") {
      window.print();
      return;
    }
    const modo = c.showForm && pd.record ? "registro" : "lista";
    setImpressao({
      titulo: modo === "registro" && c.detailTitle ? c.detailTitle : workspaceTitle,
      filtrosTexto: textoFiltrosImpressaoCadastro({
        busca: c.chrome?.appliedSearch,
        filtersActive: c.chrome?.filtersActive || Boolean(c.searchPickId),
        codigo: recordCode,
        modo,
      }),
      modo,
      colunas: pd.columns,
      linhas: pd.rows ?? [],
      registro: pd.record ?? null,
      getFieldValue: pd.getFieldValue,
      geradoEm: new Date().toISOString(),
    });
  }, [c, workspaceTitle, recordCode]);
  // Em páginas, a folha da lista sai com o conjunto inteiro (D-PROD-874); a do registro aberto, na hora.
  const imprimirRef = useRef(handlePrintPadrao);
  imprimirRef.current = handlePrintPadrao;
  const { comTodas = null, showForm: registroAberto } = c;
  const imprimirTodas = useCallback(() => {
    if (comTodas && !registroAberto) comTodas(() => imprimirRef.current());
    else imprimirRef.current();
  }, [comTodas, registroAberto]);

  // D-PROD-568 (R16): no app do iPhone a exclusão confirma na caixa do sistema (botão vermelho), com o mesmo texto da
  // janela da página; na web e no Android fica a janela da página.
  const noIphone = caixaDoSistemaNoIphone();
  const textoDaExclusao = {
    titulo: deleteDialog.title,
    descricao:
      c.deleteState.ids.length > 1 ? deleteDialog.descriptionMany(c.deleteState.ids.length) : deleteDialog.descriptionOne,
    textoConfirmar: deleteDialog.confirmText ?? t("common.excluir", "Excluir"),
    textoCancelar: t("common.cancelar", "Cancelar"),
    perigo: true,
  };
  const exclusaoAtual = useRef({ pedido: textoDaExclusao, confirmar: c.handleConfirmDelete, fechar: c.setDeleteState });
  exclusaoAtual.current = { pedido: textoDaExclusao, confirmar: c.handleConfirmDelete, fechar: c.setDeleteState };
  useEffect(() => {
    if (!c.deleteState.open || !noIphone) return undefined;
    const { pedido, confirmar, fechar } = exclusaoAtual.current;
    const resposta = confirmarNoIphone(pedido);
    if (!resposta) return undefined;
    let viva = true;
    resposta.then((ok) => {
      if (!viva) return;
      if (ok) confirmar();
      else fechar({ open: false, ids: [] });
    });
    return () => {
      viva = false;
    };
  }, [c.deleteState.open, noIphone]);

  const acaoVinculos = useAcaoVinculos(c, vinculos);
  useRegistroPedido(c, registroPorTipo ?? (typeof vinculos === "string" ? [vinculos] : SEM_TIPOS), vinculos);

  return (
    <>
      <CadastroWorkspace mode="list" title={workspaceTitle} {...BASE1_LISTA_INTEGRADA_VISUAL.workspace}>
        {c.listaErro && !c.listaFetching && listErrorMessage ? (
          <AvisoDeLeitura aoTentar={() => c.recarregarLista()}>{listErrorMessage}</AvisoDeLeitura>
        ) : null}
        {opcoesQueFalharam.length ? (
          <AvisoDeLeitura aoTentar={() => opcoesQueFalharam.forEach((o) => o.consulta.refetch())}>
            {t("common.naoFoiPossivelCarregarAsOpcoesDe", "Não foi possível carregar as opções de {{campos}}. Verifique sua conexão e tente novamente.", { campos: opcoesQueFalharam.map((o) => o.campo).join(", ") })}
          </AvisoDeLeitura>
        ) : null}
        {listBanner}
        <CadastroListaChrome
          {...BASE1_LISTA_INTEGRADA_VISUAL.chrome}
          recordMode={c.showForm}
          recordEditing={c.isEditing}
          secondaryToolsLocked={c.showForm && c.isEditing}
          recordToolbar={
            c.showForm && c.isEditing && formId ? (
              <>
                {/* Descartar à esquerda, Salvar à direita (como ✕ e ✓ das folhas — D-PROD-95). */}
                <PillBtn
                  type="button"
                  tone="gray"
                  onClick={c.cancelForm}
                  disabled={c.saving}
                  className="mg-act-ic mg-act-cancelar"
                  aria-label={t("common.cancelar", "Cancelar")}
                  title={t("common.cancelar", "Cancelar")}
                >
                  <X className="h-4 w-4" aria-hidden />
                </PillBtn>
                <PillBtn
                  type="submit"
                  form={formId}
                  disabled={c.saving}
                  className="mg-act-ic mg-act-novo mg-act-salvar"
                  aria-label={c.saving ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
                  title={c.saving ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
                >
                  <Check className="h-4 w-4" aria-hidden />
                </PillBtn>
              </>
            ) : null
          }
          recordHeader={
            c.showForm ? (
              <CadastroRecordHeader
                title={c.detailTitle}
                code={recordCode}
                index={c.recordIndex}
                total={c.recordTotal ?? c.recordNavRows.length}
                onGo={
                  c.editingItem && typeof c.editingItem === "object" && "id" in c.editingItem && c.editingItem.id
                    ? c.goRecord
                    : undefined
                }
                navDisabled={c.showForm && c.isEditing}
              />
            ) : null
          }
          recordBody={c.showForm ? recordForm : null}
          recordFormId={formId}
          recordSaving={c.saving}
          recordPermissaoExplicita={permissaoExplicita}
          recordPerguntaAoCancelar={Boolean(c.perguntaAoCancelar)}
          onRecordBack={c.isEditing ? c.cancelForm : () => c.onViewModeChange("list")}
          attachDisabledReason={attachDisabledReason}
          selectedCount={c.chrome.selectedIds.length}
          contagemNomes={contagemNomes}
          resumoExtra={resumoExtra}
          recordMigalha={recordMigalha}
          recordSubtitulo={recordSubtitulo}
          {...c.chromeFooter}
          createLabel={createLabel}
          onNew={showCreate ? onCreate ?? c.openNew : undefined}
          onEdit={showEdit ? c.handleEditSelected : undefined}
          onDuplicate={showDuplicate ? c.handleDuplicateSelected : undefined}
          onVinculos={acaoVinculos}
          onDelete={showDelete ? c.handleDeleteSelected : undefined}
          onExportCsv={podeImprimirEExportar() ? onExportCsv ?? c.exportCsv : undefined}
          onPrint={podeImprimirEExportar() ? onPrint ?? imprimirTodas : undefined}
          extraToolbar={extraToolbar}
          extraToolbarNoMenu={extraToolbarNoMenu}
          extraToolbarNoFlutuante={extraToolbarNoFlutuante}
          createText={createText}
          additionalMoreActions={additionalMoreActions}
          exportCsvLabel={exportCsvLabel}
          cardsModeAvailable
          cardsToolbar={
            <Base1CardsToolbar columns={columnsForCardsToolbar} cardsPrefs={c.cardsPrefs} />
          }
          searchValue={c.chrome.searchInput}
          onSearchChange={c.handleSearchInputChange}
          onSearchApply={c.handleSearchApply}
          searchCommittedValue={c.chrome.appliedSearch}
          searchActive={c.chrome.searchActive || Boolean(c.searchPickId)}
          searchPlaceholder={searchPlaceholder}
          searchSuggestions={c.searchSuggestions}
          onSearchSuggestionPick={c.handleSearchSuggestionPick}
          configureColumnsAnchorRef={c.configureColumnsAnchorRef}
          onConfigureColumns={() => c.setShowConfigColunas(true)}
          onClearFilters={c.handleClearFilters}
          filtersActive={c.chrome.filtersActive || c.chrome.searchActive || Boolean(c.searchPickId)}
          viewMode={c.showForm ? "record" : c.chrome.viewMode}
          onViewModeChange={c.onViewModeChange}
        >
          {!c.showForm ? (
            <MemoriaDaGradeContext.Provider value={memoriaDaGrade}>
              <ConjuntoInteiroContext.Provider value={comTodas}>
                <OrdemDaListaContext.Provider value={c.definirOrdemDaLista ?? null}>{listSlot}</OrdemDaListaContext.Provider>
              </ConjuntoInteiroContext.Provider>
            </MemoriaDaGradeContext.Provider>
          ) : null}
        </CadastroListaChrome>
      </CadastroWorkspace>

      <ConfirmDialog
        open={c.deleteState.open && !noIphone}
        onOpenChange={(open) => c.setDeleteState((prev) => ({ ...prev, open }))}
        title={textoDaExclusao.titulo}
        description={textoDaExclusao.descricao}
        confirmText={textoDaExclusao.textoConfirmar}
        cancelText={t("common.cancelar", "Cancelar")}
        variant="destructive"
        onConfirm={c.handleConfirmDelete}
      />
      {impressao ? <ImpressaoCadastroBase1 {...impressao} onFim={fimDaImpressao} /> : null}
    </>
  );
}
