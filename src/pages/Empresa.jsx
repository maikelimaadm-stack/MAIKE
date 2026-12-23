import React, { useCallback, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ehAdministrador, getCurrentUser } from "@/services/sessionService";
import { toast } from "sonner";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import FormularioEmpresa, { FORMULARIO_EMPRESA_ID } from "@/components/empresa/FormularioEmpresa";
import TabelaEmpresas, { EMPRESAS_COLUNAS, getEmpresaFieldValue } from "@/components/empresa/TabelaEmpresas";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";
import * as empresaService from "@/services/empresaService";
import { getApiErrorMessage, hasApiErrorCode, API_ERROR_CODES } from "@/apis/_core/ApiError";
import {
  notifyError,
  notifyExclusoesEmpilhadas,
  notifySuccess,
  notifyWarning,
} from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

const STORAGE_KEY = "colunas_empresas_v2";

const toastPersistenciaEmpresa = (registro, mensagemOk) => {
  if (registro?._isOffline || String(registro?.id || "").startsWith("offline_")) {
    toast.message(t("settings.pendenteDeSincronizacaoSeraEnviadaQuandoA", "Pendente de sincronização — será enviada quando a conexão voltar."));
    return;
  }
  notifySuccess(t("common.sucesso", "Sucesso"), mensagemOk);
};

export default function Empresa() {
  const queryClient = useQueryClient();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));

  const fetchAll = useCallback(() => empresaService.listEmpresas(), []);

  const mesclarEmpresaNaLista = useCallback(
    (criada) => {
      if (!criada?.id || criada._isOffline) return;
      queryClient.setQueryData(["empresas"], (prev) => {
        const base = Array.isArray(prev) ? prev : [];
        const idx = base.findIndex((e) => e.id === criada.id);
        if (idx >= 0) {
          const next = base.slice();
          next[idx] = { ...base[idx], ...criada };
          return next;
        }
        return [...base, criada];
      });
    },
    [queryClient],
  );

  const controller = useCadastroBase1FullListController({
    storageKey: STORAGE_KEY,
    columnIds: EMPRESAS_COLUNAS.map((c) => c.id),
    queryKey: ["empresas"],
    fetchAll,
    duplicateLabelField: "nome",
    exportFileName: "empresas.csv",
    exportColumns: EMPRESAS_COLUNAS,
    getExportFieldValue: getEmpresaFieldValue,
    getRecordTitle: (/** @type {any} */ item) =>
      item?.id ? item.nome || item.apelido || t("settings.empresa", "Empresa") : t("settings.novaEmpresa", "Nova empresa"),
    getRecordCode: (/** @type {any} */ item) => {
      const n = item?.numero_empresa;
      return n != null && Number(n) > 0 ? String(n) : undefined;
    },
    getSearchHaystack: (/** @type {any} */ e) =>
      [
        e.numero_empresa,
        e.nome,
        e.apelido,
        e.cidade,
        e.cpf,
        e.cnpj,
        e.email,
        e.telefone,
      ]
        .filter((v) => v != null && v !== "")
        .join(" "),
    mapSearchSuggestion: (/** @type {any} */ e) => ({
      id: String(e.id),
      label: e.apelido || e.nome || t("settings.empresa", "Empresa"),
      secondary:
        e.numero_empresa != null && Number(e.numero_empresa) > 0
          ? `Nº ${e.numero_empresa}`
          : e.nome || undefined,
    }),
    matchRowId: (/** @type {any} */ e, id) => String(e.id) === String(id),
    getRowId: (/** @type {any} */ e) => String(e.id),
    findRowById: (/** @type {any} */ rows, id) => rows.find((e) => String(e.id) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: (ids) => deleteRef.current(ids),
  });

  const createMutation = useMutation({
    /** @param {object} data */
    mutationFn: (data) => empresaService.createEmpresa(data),
    onSuccess: (criada) => {
      if (!criada?._isOffline && (!criada?.id || !(Number(criada.numero_empresa) > 0))) {
        notifyError(t("common.atencao", "Atenção"), t("settings.respostaIncompletaAoSalvarRecarregueALista", "Resposta incompleta ao salvar. Recarregue a lista."));
        return;
      }
      mesclarEmpresaNaLista(criada);
      void queryClient.invalidateQueries({ queryKey: ["empresas"] }).finally(() => {
        mesclarEmpresaNaLista(criada);
      });
      controller.recordHelpers.recordBeforeNewRef.current = null;
      if (criada?.id) {
        controller.recordHelpers.setEditingItem(criada);
        controller.recordHelpers.setIsEditing(false);
        controller.recordHelpers.setShowForm(true);
        controller.recordHelpers.chrome.setViewMode("record");
        controller.recordHelpers.chrome.onSelectionChange([String(criada.id)]);
      } else {
        controller.recordHelpers.closeForm();
      }
      toastPersistenciaEmpresa(criada, t("settings.empresaCadastrada", "Empresa cadastrada!"));
    },
    onError: (error) => {
      if (hasApiErrorCode(error, API_ERROR_CODES.EMPRESA_NAME_CONFLICT)) {
        notifyWarning(
          t("common.atencao", "Atenção"),
          getApiErrorMessage(error, t("settings.jaExisteUmaEmpresaComEsteNome", "Já existe uma empresa com este nome neste tenant.")),
        );
        return;
      }
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(error, t("settings.naoFoiPossivelCadastrarAEmpresa", "Não foi possível cadastrar a empresa.")));
    },
  });

  const updateMutation = useMutation({
    /** @param {{ id: string, data: object }} vars */
    mutationFn: ({ id, data }) => empresaService.updateEmpresa(id, data),
    /** @param {object} atualizada @param {{ id: string, data: object }} vars */
    onSuccess: (atualizada, { id, data }) => {
      mesclarEmpresaNaLista(atualizada);
      void queryClient.invalidateQueries({ queryKey: ["empresas"] }).finally(() => {
        mesclarEmpresaNaLista(atualizada);
      });
      const merged = {
        ...(controller.editingItem?.id === id ? controller.editingItem : {}),
        id,
        ...data,
        ...(atualizada && typeof atualizada === "object" ? atualizada : {}),
      };
      controller.setEditingItem(merged);
      controller.setIsEditing(false);
      if (atualizada?.id) controller.chrome.onSelectionChange([String(atualizada.id)]);
      toastPersistenciaEmpresa(atualizada, t("settings.empresaAtualizada", "Empresa atualizada!"));
    },
    onError: (error) => {
      if (hasApiErrorCode(error, API_ERROR_CODES.EMPRESA_NAME_CONFLICT)) {
        notifyWarning(
          t("common.atencao", "Atenção"),
          getApiErrorMessage(error, t("settings.jaExisteUmaEmpresaComEsteNome", "Já existe uma empresa com este nome neste tenant.")),
        );
        return;
      }
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(error, t("settings.naoFoiPossivelAtualizarAEmpresa", "Não foi possível atualizar a empresa.")));
    },
  });

  // D-PROD-652: só o administrador da fazenda troca o fuso (o servidor responde 403 aos demais); para quem não é,
  // o botão fica desligado em vez de responder com erro.
  const { data: usuarioAtual = null } = useQuery({
    queryKey: ["empresa-usuario-atual"],
    queryFn: () => getCurrentUser(),
    staleTime: 5 * 60 * 1000,
  });
  const podeTrocarFuso = ehAdministrador(usuarioAtual);

  // D-PROD-122: fuso da fazenda por rota própria (administrador, auditada, online).
  const salvarFuso = useCallback(
    async (/** @type {{fuso_horario: string, motivo?: string}} */ dados) => {
      const id = controller.editingItem?.id;
      if (!id) return false;
      try {
        const atualizada = await empresaService.configurarFusoHorarioEmpresa(String(id), dados);
        mesclarEmpresaNaLista(atualizada);
        controller.setEditingItem({ ...(controller.editingItem ?? {}), ...(atualizada ?? {}) });
        void queryClient.invalidateQueries({ queryKey: ["empresas"] });
        notifySuccess(t("common.sucesso", "Sucesso"), t("settings.fusoHorarioDaFazendaSalvo", "Fuso horário da fazenda salvo."));
        return true;
      } catch (error) {
        notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(error, t("settings.naoFoiPossivelSalvarOFusoHorario", "Não foi possível salvar o fuso horário.")));
        return false;
      }
    },
    [controller, mesclarEmpresaNaLista, queryClient],
  );

  const deleteMutation = useMutation({
    /** @param {string[]} ids */
    mutationFn: (ids) => empresaService.excluirEmpresas(ids),
    /** @param {{ excluidos: string[], bloqueados: { id: string, erro: unknown }[] }} result */
    onSuccess: ({ excluidos, bloqueados }) => {
      queryClient.invalidateQueries({ queryKey: ["empresas"] });
      const blockedIds = new Set(bloqueados.map((b) => String(b.id)));
      const remainingSelection = (controller.chrome.selectedIds || []).filter((id) =>
        blockedIds.has(String(id)),
      );
      controller.chrome.setSelectedIds(remainingSelection);
      if (
        controller.showForm &&
        controller.editingItem?.id &&
        excluidos.some((id) => String(id) === String(controller.editingItem.id))
      ) {
        controller.recordHelpers.closeForm();
      }
      if (excluidos.length) {
        notifyExclusoesEmpilhadas(excluidos.length, { singular: t("settings.empresaExcluida", "Empresa excluída") });
      }
      if (bloqueados.length) {
        notifyError(
          t("common.atencao", "Atenção"),
          bloqueados.length === 1
            ? empresaService.descreverVinculosEmpresa(bloqueados[0].erro) ??
              getApiErrorMessage(
                bloqueados[0].erro,
                t("settings.estaEmpresaNaoPodeSerExcluidaPode", "Esta empresa não pôde ser excluída — pode haver registros vinculados."),
              )
            : t("settings.empresasNaoPuderamSerExcluidas", "{{nBloqueados}} empresas não puderam ser excluídas.", { nBloqueados: bloqueados.length }),
        );
      }
    },
    onError: (err) => {
      controller.setDeleteState({ open: false, ids: [] });
      notifyError(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("common.naoFoiPossivelExcluir", "Não foi possível excluir.")));
    },
  });

  submitRef.current = (data) => {
    const editing = /** @type {any} */ (controller.editingItem);
    if (editing?.id) {
      updateMutation.mutate({ id: editing.id, data });
      return;
    }
    createMutation.mutate(data);
  };
  deleteRef.current = (ids) => deleteMutation.mutate(ids);

  const saving = createMutation.isPending || updateMutation.isPending;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        t("settings.naoFoiPossivelCarregarAsEmpresasVerifique", "Não foi possível carregar as empresas. Verifique sua conexão e tente novamente."),
      ),
    [controller.listaQueryError],
  );

  const editingRecord = /** @type {any} */ (controller.editingItem);
  const recordCode =
    editingRecord?.numero_empresa != null && Number(editingRecord.numero_empresa) > 0
      ? String(editingRecord.numero_empresa)
      : undefined;

  const screenController = { ...controller, saving };

  return (
    <CadastroBase1Screen
      vinculos="Empresa"
      workspaceTitle={t("settings.empresas", "Empresas")}
      searchPlaceholder={t("settings.buscarEmpresas", "Buscar empresas…")}
      formId={FORMULARIO_EMPRESA_ID}
      columnsForCardsToolbar={EMPRESAS_COLUNAS}
      controller={screenController}
      listErrorMessage={listErrorMessage}
      recordCode={recordCode}
      deleteDialog={{
        title: t("common.confirmarExclusao", "Confirmar exclusão"),
        descriptionOne: t("settings.desejaExcluirEstaEmpresaAAcaoPode", "Deseja excluir esta empresa? A ação pode falhar se houver registros vinculados."),
        descriptionMany: (n) => t("settings.desejaExcluirEmpresasSelecionadas", "Deseja excluir {{n}} empresas selecionadas?", { n }),
      }}
      recordForm={
        <FormularioEmpresa
          key={`${controller.editingItem?.id ?? "empresa-nova"}-${controller.formEpoch}`}
          variant="embedded"
          toolbarActions
          readOnly={!controller.isEditing}
          isSubmitting={saving}
          initialData={controller.editingItem}
          isEditing={!!editingRecord?.id}
          onSubmit={controller.handleSubmit}
          onCancel={controller.cancelForm}
          onSalvarFuso={podeTrocarFuso ? salvarFuso : undefined}
        />
      }
      listSlot={
        <TabelaEmpresas
          empresas={controller.visibleRows}
          onEdit={controller.handleEdit}
          isLoading={controller.isLoading}
          showConfigColunas={controller.showConfigColunas}
          setShowConfigColunas={controller.setShowConfigColunas}
          searchQuery={controller.chrome.appliedSearch}
          resetFiltersKey={controller.chrome.resetFiltersKey}
          onSelectionChange={controller.chrome.onSelectionChange}
          onFiltersActiveChange={controller.chrome.setFiltersActive}
          viewMode={controller.chrome.viewMode === "cards" ? "cards" : "table"}
          cardFields={controller.cardsPrefs.cardFields}
          cardsPerRow={controller.cardsPrefs.cardsPerRow}
          configureColumnsAnchorRef={controller.configureColumnsAnchorRef}
          matchesSearch={controller.matchesSearch}
        />
      }
    />
  );
}
