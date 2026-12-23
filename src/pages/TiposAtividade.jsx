import React, { useCallback, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  notifyError,
  notifyExclusoesEmpilhadas,
  notifySuccess,
  notifyWarning,
} from "@/lib/maikeNotify";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import FormularioTipoAtividade, {
  FORMULARIO_TIPO_ATIVIDADE_ID,
} from "@/components/tipos-atividade/FormularioTipoAtividade";
import TabelaTiposAtividade, {
  TIPOS_ATIVIDADE_COLUNAS,
  getTipoAtividadeFieldValue,
} from "@/components/tipos-atividade/TabelaTiposAtividade";
import {
  listarGruposSimples,
  listarTiposAtividade,
  criarTipoAtividade,
  atualizarTipoAtividade,
  excluirTiposAtividade,
} from "@/services/tarefaCadastroService";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";
import { t } from "@/lib/i18n";

/** ATIVIDADES-A — cadastro de Tipos de atividade (o "Gera atividade" do tipo de tarefa aponta para eles). */
export default function TiposAtividade() {
  const queryClient = useQueryClient();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));

  const consultaGrupos = useQuery({
    queryKey: ["grupos-atividades"],
    queryFn: () => listarGruposSimples(),
    initialData: [],
  });
  const grupos = consultaGrupos.data ?? [];

  const fetchAll = useCallback(() => listarTiposAtividade(), []);

  const controller = useCadastroBase1FullListController({
    storageKey: "colunas_largura_tipos_atividade",
    columnIds: TIPOS_ATIVIDADE_COLUNAS.map((c) => c.id),
    queryKey: ["tipos-atividade"],
    fetchAll,
    duplicateLabelField: "nome",
    exportFileName: "tipos-atividade.csv",
    exportColumns: TIPOS_ATIVIDADE_COLUNAS,
    getExportFieldValue: (item, colId) => getTipoAtividadeFieldValue(item, colId, grupos),
    getRecordTitle: (/** @type {any} */ item) =>
      item?.id ? item.nome || t("activities.tipoDeAtividade", "Tipo de atividade") : t("activities.novoTipoDeAtividade", "Novo tipo de atividade"),
    getRecordCode: () => undefined,
    getSearchHaystack: (/** @type {any} */ t) =>
      [t.nome, t.grupo_atividade_nome, t.descricao].filter(Boolean).join(" "),
    mapSearchSuggestion: (/** @type {any} */ tt) => ({
      id: String(tt.id),
      label: tt.nome || t("activities.tipoDeAtividade", "Tipo de atividade"),
      secondary: tt.grupo_atividade_nome || undefined,
    }),
    matchRowId: (/** @type {any} */ t, id) => String(t.id) === String(id),
    getRowId: (/** @type {any} */ t) => String(t.id),
    findRowById: (/** @type {any} */ rows, id) => rows.find((t) => String(t.id) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: (ids) => deleteRef.current(ids),
  });

  const createMutation = useMutation({
    /** @param {object} data */
    mutationFn: (data) => criarTipoAtividade(data),
    onSuccess: (/** @type {any} */ created) => {
      queryClient.invalidateQueries({ queryKey: ["tipos-atividade"] });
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
      notifySuccess(t("common.sucesso", "Sucesso"), t("activities.tipoDeAtividadeCadastrado", "Tipo de atividade cadastrado"));
    },
    onError: (err) =>
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("activities.naoFoiPossivelSalvarOTipoDe", "Não foi possível salvar o tipo de atividade."))),
  });

  const updateMutation = useMutation({
    /** @param {{ id: string, data: object }} vars */
    mutationFn: ({ id, data }) => atualizarTipoAtividade({ id, dados: data }),
    onSuccess: (updated, { id, data }) => {
      queryClient.invalidateQueries({ queryKey: ["tipos-atividade"] });
      // O servidor leva o nome novo aos tipos de tarefa que geram esta atividade.
      queryClient.invalidateQueries({ queryKey: ["tipos-tarefa"] });
      const merged = {
        ...(controller.editingItem?.id === id ? controller.editingItem : {}),
        id,
        ...data,
        ...(updated && typeof updated === "object" ? updated : {}),
      };
      controller.setEditingItem(merged);
      controller.setIsEditing(false);
      notifySuccess(t("common.sucesso", "Sucesso"), t("activities.tipoDeAtividadeAtualizado", "Tipo de atividade atualizado"));
    },
    onError: (err) =>
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("activities.naoFoiPossivelSalvarOTipoDe", "Não foi possível salvar o tipo de atividade."))),
  });

  const deleteMutation = useMutation({
    /** @param {string[]} ids */
    mutationFn: (ids) => excluirTiposAtividade(ids, { tiposAtividade: controller.allItems }),
    onSuccess: ({ excluidos, bloqueados }) => {
      queryClient.invalidateQueries({ queryKey: ["tipos-atividade"] });
      controller.chrome.setSelectedIds([]);
      if (
        controller.showForm &&
        controller.editingItem?.id &&
        excluidos.some((id) => String(id) === String(controller.editingItem.id))
      ) {
        controller.recordHelpers.closeForm();
      }
      if (excluidos.length) {
        notifyExclusoesEmpilhadas(excluidos.length, { singular: t("activities.tipoDeAtividadeExcluido", "Tipo de atividade excluído") });
      }
      if (bloqueados.length) {
        notifyError(
          t("common.atencao", "Atenção"),
          bloqueados.length === 1
            ? t("activities.n1TipoDeAtividadeNaoPodeSer", "1 tipo de atividade não pôde ser excluído: está em uso. Inative-o em vez de excluir.")
            : t("activities.tiposDeAtividadeNaoPuderamSerExcluidos", "{{nBloqueados}} tipos de atividade não puderam ser excluídos: estão em uso. Inative-os em vez de excluir.", { nBloqueados: bloqueados.length }),
        );
      }
    },
    onError: (err) =>
      notifyError(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("common.naoFoiPossivelExcluir", "Não foi possível excluir."))),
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
        t("activities.naoFoiPossivelCarregarOsTiposDe", "Não foi possível carregar os tipos de atividade. Verifique sua conexão e tente novamente."),
      ),
    [controller.listaQueryError],
  );

  const screenController = { ...controller, saving };

  return (
    <CadastroBase1Screen
      opcoesDoFormulario={[{ campo: t("activities.grupo", "Grupo"), consulta: consultaGrupos }]}
      vinculos="TipoAtividade"
      workspaceTitle={t("activities.tiposDeAtividade", "Tipos de atividade")}
      searchPlaceholder={t("activities.buscarTiposDeAtividade", "Buscar tipos de atividade…")}
      formId={FORMULARIO_TIPO_ATIVIDADE_ID}
      columnsForCardsToolbar={TIPOS_ATIVIDADE_COLUNAS}
      controller={screenController}
      listErrorMessage={listErrorMessage}
      deleteDialog={{
        title: t("common.confirmarExclusao", "Confirmar exclusão"),
        descriptionOne: t("activities.desejaRealmenteExcluirEsteTipoDeAtividade", "Deseja realmente excluir este tipo de atividade?"),
        descriptionMany: (n) => t("activities.desejaRealmenteExcluirTiposDeAtividadeSelecionados", "Deseja realmente excluir {{n}} tipos de atividade selecionados?", { n }),
      }}
      recordForm={
        <FormularioTipoAtividade
          key={`${controller.editingItem?.id ?? "tipo-atividade-novo"}-${controller.formEpoch}`}
          variant="embedded"
          toolbarActions
          readOnly={!controller.isEditing}
          isSubmitting={saving}
          initialData={controller.editingItem}
          grupos={grupos}
          isEditing={!!controller.editingItem?.id}
          onSubmit={controller.handleSubmit}
          onCancel={controller.cancelForm}
        />
      }
      listSlot={
        <TabelaTiposAtividade
          tiposAtividade={controller.visibleRows}
          grupos={grupos}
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
