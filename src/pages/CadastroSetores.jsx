import React, { useCallback, useEffect, useMemo, useRef } from "react";
import {
  listarSetoresPagina,
  criarSetor,
  atualizarSetor,
  excluirSetor,
} from "@/services/setorService";
import { listarAreasAtivas } from "@/services/mapaService";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import TabelaSetores, { SETORES_COLUNAS, getSetorFieldValue } from "@/components/setores/TabelaSetores";
import FormularioSetor, { FORMULARIO_SETOR_ID } from "@/components/setores/FormularioSetor";
import { invalidarSetores } from "@/components/setores/invalidarSetores";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { useCadastroComMaisCampos } from "@/hooks/useMaisCampos";
import { somarEdicao } from "@/lib/offline/somarEdicao";
import { alteradoPorOutraPessoa, versaoVista } from "@/lib/offline/versaoVista";
import { t } from "@/lib/i18n";

const SETORES_STORAGE_KEY = "colunas_largura_setores";

const normalizeSetorForForm = (setor) => {
  if (!setor) return setor;
  return {
    ...setor,
    area_total: setor.area_total != null && setor.area_total !== "" ? setor.area_total : "",
    capacidade_animais:
      setor.capacidade_animais != null && setor.capacidade_animais !== "" ? setor.capacidade_animais : "",
  };
};

export default function CadastroSetores() {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaSelecionadaId();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));
  const prevEmpresaRef = useRef(empresaId);

  // D-PROD-774: os campos que a pessoa criou no MAK Studio entram na ficha, na tabela, nos filtros e na exportação.
  const { pronto: colunasProntas, mais, colunas, valor: valorDaColuna } = useCadastroComMaisCampos("setor", SETORES_COLUNAS, getSetorFieldValue);

  const fetchSetoresPage = useCallback(
    ({ limit, cursor, q }) =>
      listarSetoresPagina(empresaId, {
        limit,
        cursor,
        q: q || undefined,
      }),
    [empresaId],
  );

  const controller = useCadastroBase1Controller({
    storageKey: SETORES_STORAGE_KEY,
    columnIds: colunas.map((c) => c.id),
    listEnabled: Boolean(empresaId),
    queryKey: ["setores", "page", empresaId],
    offlineEntity: "Setor",
    offlineEmpresaId: empresaId,
    fetchPage: fetchSetoresPage,
    duplicateLabelField: "nome",
    searchPlaceholder: t("maps.buscarSetores", "Buscar setores…"),
    exportFileName: "setores.csv",
    exportColumns: colunas,
    getExportFieldValue: valorDaColuna,
    getRecordTitle: (item) =>
      item?.id ? item.nome || "Setor / fazenda" : t("maps.novoSetorFazenda", "Novo setor / fazenda"),
    getRecordCode: (item) => (item?.sigla ? String(item.sigla) : undefined),
    getSearchHaystack: (s) =>
      [s.nome, s.sigla, s.cidade, s.responsavel, s.numero_setor].filter(Boolean).join(" "),
    mapSearchSuggestion: (s) => ({
      id: String(s.id),
      label: s.nome || t("maps.setor", "Setor"),
      secondary: s.sigla ? s.sigla : s.numero_setor ? `Nº ${s.numero_setor}` : undefined,
    }),
    matchRowId: (s, id) => String(s.id) === String(id),
    getRowId: (s) => String(s.id),
    findRowById: (rows, id) => rows.find((s) => String(s.id) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: (ids) => deleteRef.current(ids),
  });

  useEffect(() => {
    if (prevEmpresaRef.current === empresaId) return;
    prevEmpresaRef.current = empresaId;
    controller.recordHelpers.closeForm();
    controller.chrome.setSelectedIds([]);
    controller.handleClearFilters();
  }, [empresaId]);

  const createMutation = useMutation({
    /** @param {object} data */
    mutationFn: (data) => criarSetor(data, { empresaId }),
    onSuccess: (created) => {
      void invalidarSetores(queryClient);
      controller.recordHelpers.recordBeforeNewRef.current = null;
      if (created && typeof created === "object" && created.id) {
        controller.recordHelpers.setEditingItem(normalizeSetorForForm(created));
        controller.recordHelpers.setIsEditing(false);
        controller.recordHelpers.setShowForm(true);
        controller.recordHelpers.chrome.setViewMode("record");
        controller.recordHelpers.chrome.onSelectionChange([String(created.id)]);
      } else {
        controller.recordHelpers.closeForm();
      }
      notifySuccess(t("common.sucesso", "Sucesso"), t("maps.setorCadastrado", "Setor cadastrado"));
    },
    onError: (err) =>
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("maps.naoFoiPossivelSalvarOSetor", "Não foi possível salvar o setor."))),
  });

  /** O setor inativado sai dos filtros do mapa: diz quantas áreas ativas ficaram nele. */
  const avisarAtualizado = async (/** @type {any} */ setor, /** @type {boolean} */ inativou) => {
    const areas = inativou ? await listarAreasAtivas(empresaId).catch(() => []) : [];
    const count = areas.filter((area) => String(area?.setor_id) === String(setor.id)).length;
    if (count) {
      notifyWarning(t("common.atencao", "Atenção"), t("maps.setorInativadoComAreas", {
        one: "Setor inativado com {{count}} área ativa. Ela continua no mapa, mas o setor sai dos filtros: troque a área de setor se precisar filtrar.",
        other: "Setor inativado com {{count}} áreas ativas. Elas continuam no mapa, mas o setor sai dos filtros: troque as áreas de setor se precisar filtrar.",
      }, { count }));
      return;
    }
    notifySuccess(t("common.sucesso", "Sucesso"), t("maps.setorAtualizado", "Setor atualizado"));
  };

  const updateMutation = useMutation({
    /** @param {{ id: string, data: object, oldData?: object }} vars */
    mutationFn: ({ id, data, oldData }) => atualizarSetor(id, { ...data, ...versaoVista(oldData) }, { registroAnterior: oldData }),
    onSuccess: (updated, { id, data, oldData }) => {
      void invalidarSetores(queryClient);
      const antes = { ...somarEdicao(controller.editingItem?.id === id ? controller.editingItem : {}, data), id };
      // O que o servidor devolve vem inteiro; o que ficou no aparelho pode trazer só o que mudou.
      const merged = normalizeSetorForForm(updated && typeof updated === "object" ? (updated._isOffline ? somarEdicao(antes, updated) : { ...antes, ...updated }) : antes);
      controller.setEditingItem(merged);
      controller.setIsEditing(false);
      void avisarAtualizado(merged, /** @type {any} */ (oldData)?.ativo !== false && merged.ativo === false);
    },
    onError: (err) => {
      // Relê a lista: abrir de novo já traz o que a outra pessoa gravou.
      if (alteradoPorOutraPessoa(err)) queryClient.invalidateQueries({ queryKey: ["setores"] });
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("maps.naoFoiPossivelSalvarOSetor", "Não foi possível salvar o setor.")));
    },
  });

  const deleteMutation = useMutation({
    /** @param {string[]} ids */
    mutationFn: async (ids) => {
      for (const id of ids) {
        await excluirSetor(id);
      }
    },
    onError: (err) => {
      controller.setDeleteState({ open: false, ids: [] });
      notifyError(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("maps.exclusaoIndisponivel2", "Exclusão indisponível.")));
    },
  });

  submitRef.current = (data) => {
    if (controller.editingItem?.id) {
      updateMutation.mutate({
        id: controller.editingItem.id,
        data,
        oldData: controller.editingItem,
      });
    } else {
      createMutation.mutate(data);
    }
  };
  deleteRef.current = (ids) => deleteMutation.mutate(ids);

  const saving = createMutation.isPending || updateMutation.isPending;

  const recordCode = controller.editingItem?.sigla ? String(controller.editingItem.sigla) : undefined;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        t("maps.naoFoiPossivelCarregarOsSetoresVerifique", "Não foi possível carregar os setores. Verifique sua conexão e tente novamente."),
      ),
    [controller.listaQueryError],
  );

  const screenController = { ...controller, saving };

  const editingForForm = normalizeSetorForForm(controller.editingItem);

  return (
    <CadastroBase1Screen
      vinculos="Setor"
      workspaceTitle={t("maps.setoresFazendas", "Setores / fazendas")}
      searchPlaceholder={t("maps.buscarSetores", "Buscar setores…")}
      formId={FORMULARIO_SETOR_ID}
      columnsForCardsToolbar={colunas}
      controller={screenController}
      listErrorMessage={listErrorMessage}
      recordCode={recordCode}
      deleteDialog={{
        title: t("maps.exclusaoIndisponivel", "Exclusão indisponível"),
        descriptionOne:
          t("maps.aExclusaoDeSetoresEstaIndisponivelEnquanto2", "A exclusão de setores está indisponível enquanto o cadastro é migrado para o sistema próprio. As áreas, tarefas e movimentações que apontam para o setor ainda vivem na plataforma antiga, e apagá-lo agora deixaria esses vínculos apontando para o vazio."),
        descriptionMany: (n) =>
          t("maps.aExclusaoDeSetoresEstaIndisponivelEnquanto", "A exclusão de {{n}} setores está indisponível enquanto o cadastro é migrado para o sistema próprio.", { n }),
      }}
      recordForm={
        <FormularioSetor
          key={`${controller.editingItem?.id ?? "setor-nova"}-${controller.formEpoch}`}
          variant="embedded"
          toolbarActions
          readOnly={!controller.isEditing}
          isSubmitting={saving}
          initialData={editingForForm}
          onSubmit={controller.handleSubmit}
          onCancel={controller.cancelForm}
          mais={mais}
        />
      }
      listSlot={colunasProntas ? (
        <TabelaSetores
          mais={mais}
          setores={controller.visibleRows}
          onEdit={(setor) => controller.handleEdit(normalizeSetorForForm(setor))}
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
