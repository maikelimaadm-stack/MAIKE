import React, { useCallback, useEffect, useMemo, useRef } from "react";
import {
  listarLocaisPagina,
  criarLocal,
  atualizarLocal,
  numerarLocaisSemNumero,
  excluirLocais,
} from "@/services/localEstoqueService";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  notifyError,
  notifyExclusoesEmpilhadas,
  notifySuccess,
  notifyWarning,
} from "@/lib/maikeNotify";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import TabelaLocaisEstoque, {
  LOCAIS_ESTOQUE_COLUNAS,
  getLocalEstoqueFieldValue,
} from "@/components/locais-estoque/TabelaLocaisEstoque";
import FormularioLocalEstoque, {
  FORMULARIO_LOCAL_ESTOQUE_ID,
} from "@/components/locais-estoque/FormularioLocalEstoque";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { useCadastroComMaisCampos } from "@/hooks/useMaisCampos";
import { somarEdicao } from "@/lib/offline/somarEdicao";
import { alteradoPorOutraPessoa, versaoVista } from "@/lib/offline/versaoVista";
import { t } from "@/lib/i18n";

const LOCAIS_STORAGE_KEY = "colunas_locais_estoque";

export default function LocaisEstoque() {
  const queryClient = useQueryClient();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));

  // D-PROD-774: os campos que a pessoa criou no MAK Studio entram na ficha, na tabela, nos filtros e na exportação.
  const { pronto: colunasProntas, mais, colunas, valor: valorDaColuna } = useCadastroComMaisCampos("local_estoque", LOCAIS_ESTOQUE_COLUNAS, getLocalEstoqueFieldValue);

  const fetchLocaisPage = useCallback(
    ({ limit, cursor, q }) =>
      listarLocaisPagina({
        limit,
        cursor,
        q: q || undefined,
      }),
    [],
  );

  const controller = useCadastroBase1Controller({
    storageKey: LOCAIS_STORAGE_KEY,
    columnIds: colunas.map((c) => c.id),
    queryKey: ["locais_estoque", "page"],
    offlineEntity: "LocalEstoque",
    fetchPage: fetchLocaisPage,
    duplicateLabelField: "nome",
    searchPlaceholder: t("inventory.buscarLocais", "Buscar locais…"),
    exportFileName: "locais-estoque.csv",
    exportColumns: colunas,
    getExportFieldValue: valorDaColuna,
    getRecordTitle: (item) =>
      item?.id ? item.nome || t("inventory.local", "Local") : t("inventory.novoLocalDeEstoque", "Novo local de estoque"),
    getRecordCode: (item) =>
      item?.numero_local != null ? String(item.numero_local) : undefined,
    getSearchHaystack: (l) =>
      [l.nome, l.descricao, l.capacidade, l.numero_local].filter(Boolean).join(" "),
    mapSearchSuggestion: (l) => ({
      id: String(l.id),
      label: l.nome || t("inventory.local", "Local"),
      secondary: l.numero_local ? `Nº ${l.numero_local}` : undefined,
    }),
    matchRowId: (l, id) => String(l.id) === String(id),
    getRowId: (l) => String(l.id),
    findRowById: (rows, id) => rows.find((l) => String(l.id) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: (ids) => deleteRef.current(ids),
  });

  useEffect(() => {
    const numerar = async () => {
      const { numerados } = await numerarLocaisSemNumero(controller.visibleRows);
      if (numerados?.length) queryClient.invalidateQueries({ queryKey: ["locais_estoque"] });
    };
    if (!controller.isLoading && controller.visibleRows.length > 0) numerar();
  }, [controller.visibleRows, controller.isLoading, queryClient]);

  const invalidateMapa = () => {
    queryClient.invalidateQueries({
      predicate: (q) =>
        Array.isArray(q.queryKey) &&
        [
          "pontos",
          "pontos-suplementacao-form",
          "mapa-pontos",
          "mapa-pontos-supl",
          "pontos-suplementacao",
        ].includes(q.queryKey[0]),
    });
    window.dispatchEvent(new CustomEvent("atualizar-mapa"));
  };

  const createMutation = useMutation({
    /** @param {object} data */
    mutationFn: (data) => criarLocal(data),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["locais_estoque"] });
      controller.recordHelpers.recordBeforeNewRef.current = null;
      if (created && typeof created === "object" && created.id) {
        controller.recordHelpers.setEditingItem(created);
        controller.recordHelpers.setIsEditing(false);
        controller.recordHelpers.setShowForm(true);
        controller.recordHelpers.chrome.setViewMode("record");
        controller.recordHelpers.chrome.onSelectionChange([String(created.id)]);
      } else {
        controller.recordHelpers.closeForm();
      }
      notifySuccess(t("common.sucesso", "Sucesso"), t("inventory.localCadastrado", "Local cadastrado"));
    },
    onError: (err) =>
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("inventory.naoFoiPossivelSalvarOLocal", "Não foi possível salvar o local."))),
  });

  /** O registro aberto também conta: ele pode não estar na lista (outro filtro ou página), e sem o nome de antes o mapa não é renomeado. */
  const locaisConhecidos = controller.editingItem?.id ? [controller.editingItem, ...controller.visibleRows] : controller.visibleRows;

  const updateMutation = useMutation({
    /** @param {{ id: string, data: object, oldData?: object }} vars */
    mutationFn: ({ id, data, oldData }) =>
      atualizarLocal({ id, dados: { ...data, ...versaoVista(oldData) }, locais: locaisConhecidos }),
    onSuccess: ({ atualizado }, { id, data }) => {
      queryClient.invalidateQueries({ queryKey: ["locais_estoque"] });
      invalidateMapa();
      // A ficha aberta passa a mostrar o que foi gravado: do servidor vem inteiro; do aparelho pode vir só o que mudou.
      if (controller.editingItem?.id === id) {
        const antes = { ...somarEdicao(controller.editingItem, data), id };
        controller.setEditingItem(!atualizado ? antes : atualizado._isOffline ? somarEdicao(antes, atualizado) : { ...antes, ...atualizado });
      }
      controller.setIsEditing(false);
      notifySuccess(t("common.sucesso", "Sucesso"), t("inventory.localAtualizado", "Local atualizado"));
    },
    onError: (err) => {
      // Relê a lista: abrir de novo já traz o que a outra pessoa gravou.
      if (alteradoPorOutraPessoa(err)) queryClient.invalidateQueries({ queryKey: ["locais_estoque"] });
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("inventory.naoFoiPossivelSalvarOLocal", "Não foi possível salvar o local.")));
    },
  });

  const deleteMutation = useMutation({
    /** @param {string[]} ids */
    mutationFn: (ids) => excluirLocais(ids, { locais: locaisConhecidos }),
    onSuccess: ({ excluidos, bloqueados }) => {
      queryClient.invalidateQueries({ queryKey: ["locais_estoque"] });
      controller.chrome.setSelectedIds([]);
      if (
        controller.showForm &&
        controller.editingItem?.id &&
        excluidos.some((id) => String(id) === String(controller.editingItem.id))
      ) {
        controller.recordHelpers.closeForm();
      }
      if (excluidos.length) {
        notifyExclusoesEmpilhadas(excluidos.length, { singular: t("inventory.localExcluido", "Local excluído") });
      }
      if (bloqueados.length) {
        notifyError(
          t("common.atencao", "Atenção"),
          bloqueados.length === 1
            ? t("inventory.n1LocalNaoPodeSerExcluidoExistem", "1 local não pôde ser excluído: existem registros vinculados.")
            : t("inventory.locaisNaoPuderamSerExcluidosExistemRegistros", "{{nBloqueados}} locais não puderam ser excluídos: existem registros vinculados.", { nBloqueados: bloqueados.length }),
        );
      }
    },
    onError: (err) =>
      notifyError(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("common.naoFoiPossivelExcluir", "Não foi possível excluir."))),
  });

  submitRef.current = (data) => {
    if (controller.editingItem?.id) {
      updateMutation.mutate({ id: controller.editingItem.id, data, oldData: controller.editingItem });
    } else {
      createMutation.mutate(data);
    }
  };
  deleteRef.current = (ids) => deleteMutation.mutate(ids);

  const saving = createMutation.isPending || updateMutation.isPending;

  const recordCode =
    controller.editingItem?.numero_local != null
      ? String(controller.editingItem.numero_local)
      : undefined;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        t("inventory.naoFoiPossivelCarregarOsLocaisVerifique", "Não foi possível carregar os locais. Verifique sua conexão e tente novamente."),
      ),
    [controller.listaQueryError],
  );

  return (
    <CadastroBase1Screen
      vinculos="LocalEstoque"
      workspaceTitle={t("inventory.locaisDeEstoque", "Locais de estoque")}
      searchPlaceholder={t("inventory.buscarLocais", "Buscar locais…")}
      formId={FORMULARIO_LOCAL_ESTOQUE_ID}
      columnsForCardsToolbar={colunas}
      controller={{ ...controller, saving }}
      listErrorMessage={listErrorMessage}
      recordCode={recordCode}
      deleteDialog={{
        title: t("common.confirmarExclusao", "Confirmar exclusão"),
        descriptionOne: t("inventory.desejaExcluirEsteLocal", "Deseja excluir este local?"),
        descriptionMany: (n) => t("inventory.desejaExcluirLocaisSelecionados", "Deseja excluir {{n}} locais selecionados?", { n }),
      }}
      recordForm={
        <FormularioLocalEstoque
          key={`${controller.editingItem?.id ?? "local-novo"}-${controller.formEpoch}`}
          variant="embedded"
          toolbarActions
          readOnly={!controller.isEditing}
          isSubmitting={saving}
          initialData={controller.editingItem}
          onSubmit={controller.handleSubmit}
          onCancel={controller.cancelForm}
          mais={mais}
        />
      }
      listSlot={colunasProntas ? (
        <TabelaLocaisEstoque
          mais={mais}
          locais={controller.visibleRows}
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
      ) : null}
    />
  );
}
