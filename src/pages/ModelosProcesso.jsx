import React, { useCallback, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  notifyError,
  notifyExclusoesEmpilhadas,
  notifySuccess,
  notifyWarning,
} from "@/lib/maikeNotify";
import { API_ERROR_CODES, getApiErrorMessage } from "@/apis/_core/ApiError";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import FormularioModeloProcesso, {
  FORMULARIO_MODELO_PROCESSO_ID,
} from "@/components/modelos-processo/FormularioModeloProcesso";
import TabelaModelosProcesso, {
  MODELOS_PROCESSO_COLUNAS,
  getModeloProcessoFieldValue,
} from "@/components/modelos-processo/TabelaModelosProcesso";
import {
  listarTiposAtividade,
  listarModelosProcesso,
  criarModeloProcesso,
  atualizarModeloProcesso,
  excluirModelosProcesso,
  listarProdutosParaProcesso,
} from "@/services/tarefaCadastroService";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";

/** ATIVIDADES-B — cadastro de Modelos de processo (a receita de um serviço em etapas de tipos de atividade). */
export default function ModelosProcesso() {
  const queryClient = useQueryClient();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));

  // As etapas escolhem entre os tipos de atividade.
  const { data: tiposAtividade = [] } = useQuery({
    queryKey: ["tipos-atividade"],
    queryFn: () => listarTiposAtividade(),
    initialData: [],
  });

  // ATIVIDADES-E1: os produtos previstos são escolhidos entre os produtos ativos da fazenda selecionada.
  const empresaId = useEmpresaRealSelecionadaId();
  const { data: produtosDaFazenda = [] } = useQuery({
    queryKey: ["processos-area-opcoes-produtos", empresaId],
    queryFn: () => listarProdutosParaProcesso(String(empresaId)),
    enabled: Boolean(empresaId),
    initialData: [],
  });

  const fetchAll = useCallback(() => listarModelosProcesso(), []);

  const controller = useCadastroBase1FullListController({
    storageKey: "colunas_largura_modelos_processo",
    columnIds: MODELOS_PROCESSO_COLUNAS.map((c) => c.id),
    queryKey: ["modelos-processo"],
    fetchAll,
    duplicateLabelField: "nome",
    exportFileName: "modelos-processo.csv",
    exportColumns: MODELOS_PROCESSO_COLUNAS,
    getExportFieldValue: (item, colId) => getModeloProcessoFieldValue(item, colId),
    getRecordTitle: (/** @type {any} */ item) =>
      item?.id ? item.nome || "Modelo de processo" : "Novo modelo de processo",
    getRecordCode: () => undefined,
    getSearchHaystack: (/** @type {any} */ t) =>
      [t.nome, t.descricao].filter(Boolean).join(" "),
    mapSearchSuggestion: (/** @type {any} */ t) => ({
      id: String(t.id),
      label: t.nome || "Modelo de processo",
      secondary: undefined,
    }),
    matchRowId: (/** @type {any} */ t, id) => String(t.id) === String(id),
    getRowId: (/** @type {any} */ t) => String(t.id),
    findRowById: (/** @type {any} */ rows, id) => rows.find((t) => String(t.id) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: (ids) => deleteRef.current(ids),
  });

  const createMutation = useMutation({
    /** @param {object} data */
    mutationFn: (data) => criarModeloProcesso(data),
    onSuccess: (/** @type {any} */ created) => {
      queryClient.invalidateQueries({ queryKey: ["modelos-processo"] });
      controller.recordHelpers.recordBeforeNewRef.current = null;
      if (created?.id) {
        controller.recordHelpers.setEditingItem(created);
        controller.recordHelpers.setIsEditing(false);
        controller.recordHelpers.setShowForm(true);
        controller.recordHelpers.chrome.setViewMode("record");
        controller.recordHelpers.chrome.onSelectionChange([String(created.id)]);
      } else {
        controller.recordHelpers.closeForm();
      }
      notifySuccess("Sucesso", "Modelo de processo cadastrado");
    },
    onError: (err) =>
      notifyWarning("Atenção", getApiErrorMessage(err, "Não foi possível salvar o modelo de processo.")),
  });

  const updateMutation = useMutation({
    /** @param {{ id: string, data: object }} vars */
    mutationFn: ({ id, data }) => atualizarModeloProcesso({ id, dados: data }),
    onSuccess: (updated, { id, data }) => {
      queryClient.invalidateQueries({ queryKey: ["modelos-processo"] });
      const merged = {
        ...(controller.editingItem?.id === id ? controller.editingItem : {}),
        id,
        ...data,
        ...(updated && typeof updated === "object" ? updated : {}),
      };
      controller.setEditingItem(merged);
      controller.setIsEditing(false);
      notifySuccess("Sucesso", "Modelo de processo atualizado");
    },
    onError: (err) =>
      notifyWarning("Atenção", getApiErrorMessage(err, "Não foi possível salvar o modelo de processo.")),
  });

  const deleteMutation = useMutation({
    /** @param {string[]} ids */
    mutationFn: (ids) => excluirModelosProcesso(ids, { modelosProcesso: controller.allItems }),
    onSuccess: ({ excluidos, bloqueados }) => {
      queryClient.invalidateQueries({ queryKey: ["modelos-processo"] });
      controller.chrome.setSelectedIds([]);
      if (
        controller.showForm &&
        controller.editingItem?.id &&
        excluidos.some((id) => String(id) === String(controller.editingItem.id))
      ) {
        controller.recordHelpers.closeForm();
      }
      if (excluidos.length) {
        notifyExclusoesEmpilhadas(excluidos.length, { singular: "Modelo de processo excluído" });
      }
      // ATIVIDADES-C: o modelo já aplicado em área não sai (inative); o resto, atualize a lista.
      const aplicados = bloqueados.filter((b) => b.code === API_ERROR_CODES.MODELO_PROCESSO_DELETE_BLOCKED).length;
      const outros = bloqueados.length - aplicados;
      if (aplicados) {
        notifyError(
          "Atenção",
          aplicados === 1
            ? "1 modelo de processo não pôde ser excluído: já foi aplicado em área. Inative-o em vez de excluir."
            : `${aplicados} modelos de processo não puderam ser excluídos: já foram aplicados em área. Inative-os em vez de excluir.`,
        );
      }
      if (outros) {
        notifyError(
          "Atenção",
          outros === 1
            ? "1 modelo de processo não pôde ser excluído. Atualize a lista e tente de novo."
            : `${outros} modelos de processo não puderam ser excluídos. Atualize a lista e tente de novo.`,
        );
      }
    },
    onError: (err) =>
      notifyError("Atenção", getApiErrorMessage(err, "Não foi possível excluir.")),
  });

  submitRef.current = (data) => {
    if (controller.editingItem?.id) {
      updateMutation.mutate({ id: controller.editingItem.id, data });
    } else {
      createMutation.mutate(data);
    }
  };
  deleteRef.current = (ids) => deleteMutation.mutate(ids);

  const saving = createMutation.isPending || updateMutation.isPending;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        "Não foi possível carregar os modelos de processo. Verifique sua conexão e tente novamente.",
      ),
    [controller.listaQueryError],
  );

  const screenController = { ...controller, saving };

  return (
    <CadastroBase1Screen
      workspaceTitle="Modelos de processo"
      searchPlaceholder="Buscar modelos de processo…"
      formId={FORMULARIO_MODELO_PROCESSO_ID}
      columnsForCardsToolbar={MODELOS_PROCESSO_COLUNAS}
      controller={screenController}
      listErrorMessage={listErrorMessage}
      deleteDialog={{
        title: "Confirmar exclusão",
        descriptionOne: "Deseja realmente excluir este modelo de processo? As etapas saem junto.",
        descriptionMany: (n) => `Deseja realmente excluir ${n} modelos de processo selecionados? As etapas saem junto.`,
      }}
      recordForm={
        <FormularioModeloProcesso
          key={`${controller.editingItem?.id ?? "modelo-processo-novo"}-${controller.formEpoch}`}
          variant="embedded"
          toolbarActions
          readOnly={!controller.isEditing}
          isSubmitting={saving}
          initialData={controller.editingItem}
          tiposAtividade={tiposAtividade}
          produtosDaFazenda={produtosDaFazenda}
          isEditing={!!controller.editingItem?.id}
          onSubmit={controller.handleSubmit}
          onCancel={controller.cancelForm}
        />
      }
      listSlot={
        <TabelaModelosProcesso
          modelosProcesso={controller.visibleRows}
          onEdit={controller.handleEdit}
          onDelete={controller.handleRequestDelete}
          isLoading={controller.isLoading}
          showConfigColunas={controller.showConfigColunas}
          setShowConfigColunas={controller.setShowConfigColunas}
          searchQuery=""
          matchesSearch={controller.matchesSearch}
          resetFiltersKey={controller.chrome.resetFiltersKey}
          onSelectionChange={controller.chrome.onSelectionChange}
          onFiltersActiveChange={controller.chrome.setFiltersActive}
          viewMode={controller.chrome.viewMode === "cards" ? "cards" : "table"}
          cardFields={controller.cardsPrefs.cardFields}
          cardsPerRow={controller.cardsPrefs.cardsPerRow}
          configureColumnsAnchorRef={controller.configureColumnsAnchorRef}
        />
      }
    />
  );
}
