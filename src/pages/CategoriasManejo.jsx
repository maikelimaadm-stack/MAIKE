import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import {
  listarCategoriasManejoDaEmpresa,
  criarCategoriaManejo,
  atualizarCategoriaManejo,
  excluirCategoriaManejo,
} from "@/services/categoriaManejoService";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { aposEscritaNoRebanho } from "@/components/mapa/invalidarCachesMapa";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  notifyError,
  notifySuccess,
  notifyWarning,
} from "@/lib/maikeNotify";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import TabelaCategoriasManejo, {
  CATEGORIAS_MANEJO_COLUNAS,
  CATEGORIAS_MANEJO_STORAGE_KEY,
  getCategoriaManejoFieldValue,
} from "@/components/categorias-manejo/TabelaCategoriasManejo";
import FormularioCategoriaManejo, {
  FORMULARIO_CATEGORIA_MANEJO_ID,
  getInitialFormData,
  buildFormInitialFromRecord,
} from "@/components/categorias-manejo/FormularioCategoriaManejo";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";
import { useOpcoesCurvaGanhoCategoria } from "@/hooks/useOpcoesCurvaGanhoCategoria";
import { criarSemDuplicar } from "@/lib/offline/tentativaDeCriacao";
import { useTentativaDeCriacao } from "@/hooks/useTentativaDeCriacao";
import { t } from "@/lib/i18n";


export default function CategoriasManejo() {
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const queryClient = useQueryClient();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));
  const prevEmpresaRef = useRef(empresaSelecionadaId);
  // D-PROD-195: curvas da fazenda para o campo obrigatório "Curva de ganho".
  const opcoesCurva = useOpcoesCurvaGanhoCategoria();

  const fetchAll = useCallback(
    () => listarCategoriasManejoDaEmpresa(empresaSelecionadaId),
    [empresaSelecionadaId],
  );

  // D-PROD-199: a mesma lista da grade (mesma chave: o react-query não busca de novo),
  // para o formulário avisar de categoria com sexo e faixa repetidos.
  const { data: categoriasDaFazenda = [] } = useQuery({
    queryKey: ["categorias-manejo", empresaSelecionadaId],
    queryFn: fetchAll,
    enabled: Boolean(empresaSelecionadaId),
  });

  const controller = useCadastroBase1FullListController({
    storageKey: CATEGORIAS_MANEJO_STORAGE_KEY,
    columnIds: CATEGORIAS_MANEJO_COLUNAS.map((c) => c.id),
    listEnabled: Boolean(empresaSelecionadaId),
    queryKey: ["categorias-manejo", empresaSelecionadaId],
    fetchAll,
    duplicateLabelField: "nome",
    exportFileName: "categorias-manejo.csv",
    exportColumns: CATEGORIAS_MANEJO_COLUNAS,
    getExportFieldValue: getCategoriaManejoFieldValue,
    getRecordTitle: (/** @type {any} */ item) =>
      item?.id ? item.nome || t("common.categoria", "Categoria") : t("livestock.novaCategoriaDeManejo", "Nova categoria de manejo"),
    getRecordCode: (/** @type {any} */ item) => (item?.sigla ? String(item.sigla) : undefined),
    getSearchHaystack: (/** @type {any} */ c) =>
      [c.nome, c.sigla, c.especie, c.sexo, c.curva_ganho_nome].filter(Boolean).join(" "),
    mapSearchSuggestion: (/** @type {any} */ c) => ({
      id: String(c.id),
      label: c.nome || t("common.categoria", "Categoria"),
      secondary: c.sigla ? String(c.sigla) : undefined,
    }),
    matchRowId: (/** @type {any} */ c, id) => String(c.id) === String(id),
    getRowId: (/** @type {any} */ c) => String(c.id),
    findRowById: (/** @type {any} */ rows, id) => rows.find((c) => String(c.id) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: (ids) => deleteRef.current(ids),
  });

  useEffect(() => {
    if (prevEmpresaRef.current === empresaSelecionadaId) return;
    prevEmpresaRef.current = empresaSelecionadaId;
    controller.recordHelpers.closeForm();
    controller.chrome.setSelectedIds([]);
    controller.handleClearFilters();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- troca de empresa
  }, [empresaSelecionadaId]);

  const tentativa = useTentativaDeCriacao(controller.formEpoch);
  const createMutation = useMutation({
    /** @param {{ data: any, tentativa: import("@/lib/offline/tentativaDeCriacao").TentativaDeCriacao }} v */
    mutationFn: ({ data, tentativa: aberta }) =>
      criarSemDuplicar(
        aberta,
        data,
        (id) => criarCategoriaManejo(data, { empresaId: empresaSelecionadaId, id }),
        (criada) => atualizarCategoriaManejo(criada.id, { ...data, faixa_idade_alterada: true }, { empresaId: empresaSelecionadaId }),
      ),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["categorias-manejo"] });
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
      notifySuccess(t("common.sucesso", "Sucesso"), t("livestock.categoriaCadastrada", "Categoria cadastrada"));
    },
    onError: (error) =>
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(error, t("livestock.naoFoiPossivelCadastrarACategoria", "Não foi possível cadastrar a categoria."))),
  });

  const updateMutation = useMutation({
    /** @param {{ id: string, data: object }} vars */
    mutationFn: ({ id, data }) =>
      atualizarCategoriaManejo(id, data, { empresaId: empresaSelecionadaId }),
    onSuccess: (updated, { id, data }) => {
      queryClient.invalidateQueries({ queryKey: ["categorias-manejo"] });
      // O nome vai para os animais do pasto: o mapa e os resumos releem.
      if (data?.nome !== undefined) aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
      const merged = {
        ...(controller.editingItem?.id === id ? controller.editingItem : {}),
        id,
        ...data,
        ...(updated && typeof updated === "object" ? updated : {}),
      };
      controller.setEditingItem(merged);
      controller.setIsEditing(false);
      notifySuccess(t("common.sucesso", "Sucesso"), t("livestock.categoriaAtualizada", "Categoria atualizada"));
    },
    onError: (error) =>
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(error, t("livestock.naoFoiPossivelAtualizarACategoria", "Não foi possível atualizar a categoria."))),
  });

  const deleteMutation = useMutation({
    /** @param {string[]} ids */
    mutationFn: async (ids) => {
      const [firstId] = ids;
      if (!firstId) return { excluidos: [], bloqueados: ids };
      if (ids.length > 1) {
        return { excluidos: [], bloqueados: ids.slice(1) };
      }
      await excluirCategoriaManejo(firstId);
      return { excluidos: [firstId], bloqueados: [] };
    },
    onSuccess: ({ excluidos, bloqueados }) => {
      queryClient.invalidateQueries({ queryKey: ["categorias-manejo"] });
      controller.chrome.setSelectedIds([]);
      if (
        controller.showForm &&
        controller.editingItem?.id &&
        excluidos.some((id) => String(id) === String(controller.editingItem.id))
      ) {
        controller.recordHelpers.closeForm();
      }
      if (excluidos.length) {
        notifySuccess(t("common.sucesso", "Sucesso"), t("common.categoriaExcluida", "Categoria excluída"));
      }
      if (bloqueados.length) {
        notifyError(
          t("common.atencao", "Atenção"),
          t("livestock.exclusaoEmLoteNaoDisponivelExcluaUm", "Exclusão em lote não disponível — exclua um registro por vez. Registros vinculados são bloqueados automaticamente."),
        );
      }
    },
    onError: (error) => {
      notifyError(t("common.atencao", "Atenção"), getApiErrorMessage(error, t("livestock.erroAoExcluir", "Erro ao excluir.")));
    },
  });

  submitRef.current = (data) => {
    if (controller.editingItem?.id) {
      updateMutation.mutate({
        id: controller.editingItem.id,
        data,
      });
    } else {
      createMutation.mutate({ data, tentativa });
    }
  };
  deleteRef.current = (ids) => deleteMutation.mutate(ids);

  const saving = createMutation.isPending || updateMutation.isPending;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        t("common.naoFoiPossivelCarregarAsCategoriasVerifique", "Não foi possível carregar as categorias. Verifique sua conexão e tente novamente."),
      ),
    [controller.listaQueryError],
  );

  // O rascunho do Duplicar não tem id, mas tem os dados.
  const formInitialData = controller.editingItem
    ? buildFormInitialFromRecord(controller.editingItem)
    : getInitialFormData();

  const editingRecord = /** @type {any} */ (controller.editingItem);
  const recordCode = editingRecord?.sigla ? String(editingRecord.sigla) : undefined;

  const screenController = { ...controller, saving };

  return (
    <CadastroBase1Screen
      vinculos="CategoriaManejo"
      workspaceTitle={t("livestock.categoriasDeManejo", "Categorias de manejo")}
      searchPlaceholder={t("common.buscarCategorias", "Buscar categorias…")}
      formId={FORMULARIO_CATEGORIA_MANEJO_ID}
      columnsForCardsToolbar={CATEGORIAS_MANEJO_COLUNAS}
      controller={screenController}
      listErrorMessage={listErrorMessage}
      recordCode={recordCode}
      deleteDialog={{
        title: t("livestock.excluirCategoriaDeManejo", "Excluir categoria de manejo"),
        descriptionOne:
          t("livestock.seEstaCategoriaPossuirRegistrosLancadosA", "Se esta categoria possuir registros lançados, a exclusão será bloqueada automaticamente."),
        descriptionMany: () =>
          t("livestock.exclusaoEmLoteNaoEstaDisponivelNesta", "Exclusão em lote não está disponível nesta tela — selecione um registro por vez."),
      }}
      recordForm={
        <FormularioCategoriaManejo
          key={`${controller.editingItem?.id ?? "cat-manejo-nova"}-${controller.formEpoch}`}
          variant="embedded"
          toolbarActions
          readOnly={!controller.isEditing}
          isSubmitting={saving}
          initialData={formInitialData}
          isEditing={!!controller.editingItem?.id}
          onSubmit={controller.handleSubmit}
          onCancel={controller.cancelForm}
          curvasGanho={opcoesCurva.curvas}
          carregandoCurvas={opcoesCurva.carregando}
          erroCurvas={opcoesCurva.erro}
          semFazenda={!opcoesCurva.empresaId}
          categoriasDaFazenda={categoriasDaFazenda}
        />
      }
      listSlot={
        <TabelaCategoriasManejo
          categorias={controller.visibleRows}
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
