import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import {
  notifyError,
  notifyExclusoesEmpilhadas,
  notifyInfo,
  notifySuccess,
  notifyWarning,
} from "@/lib/maikeNotify";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { AvisoGestao } from "@/components/gestao/GestaoFormParts";
import FormularioProcessoArea, {
  FORMULARIO_PROCESSO_AREA_ID,
} from "@/components/processos-area/FormularioProcessoArea";
import TabelaProcessosArea, {
  PROCESSOS_AREA_COLUNAS,
  PROCESSOS_AREA_STORAGE_KEY,
  getProcessoAreaFieldValue,
} from "@/components/processos-area/TabelaProcessosArea";
import DialogoCancelarProcesso from "@/components/processos-area/DialogoCancelarProcesso";
import {
  FILTRO_TODOS,
  SITUACAO_ABERTO,
  SITUACAO_FILTRO_OPCOES,
  SITUACAO_FILTRO_PADRAO,
  filtrarProcessos,
  opcoesDoFiltro,
} from "@/components/processos-area/opcoesProcessoArea";
import {
  listarModelosProcesso,
  listarProcessosArea,
  listarAreasDaFazenda,
  criarProcessosArea,
  atualizarProcessoArea,
  cancelarProcesso,
  excluirProcessosArea,
} from "@/services/tarefaCadastroService";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";

const QUERY_RAIZ = "processos-area";
/** A lista inteira da fazenda serve à lista filtrada, aos filtros e às áreas com processo aberto: lida uma vez. */
const FRESCOR_DA_LISTA_MS = 15000;

/**
 * ATIVIDADES-C — Processos: um Modelo de processo aplicado nas áreas da fazenda selecionada no topo, com a data de
 * início. É o planejamento: as datas previstas são calculadas; nada é lançado, marcado feito ou baixado do estoque.
 * Só com internet. A lista abre nos processos abertos; filtros de Situação, Modelo e Setor.
 */
export default function ProcessosArea() {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaRealSelecionadaId();
  const podeGravar = Boolean(empresaId);
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));
  const [situacao, setSituacao] = useState(SITUACAO_FILTRO_PADRAO);
  const [modeloFiltro, setModeloFiltro] = useState(FILTRO_TODOS);
  const [setorFiltro, setSetorFiltro] = useState(FILTRO_TODOS);
  const [cancelando, setCancelando] = useState(/** @type {any} */ (null));

  const chaveTodos = useMemo(() => [QUERY_RAIZ, empresaId, "todos"], [empresaId]);
  const lerTodos = useCallback(
    () =>
      queryClient.fetchQuery({
        queryKey: chaveTodos,
        queryFn: () => listarProcessosArea(/** @type {string} */ (empresaId)),
        staleTime: FRESCOR_DA_LISTA_MS,
      }),
    [queryClient, chaveTodos, empresaId],
  );

  // Todos os processos da fazenda (as opções dos filtros e as áreas que já têm processo aberto).
  const { data: todos = [] } = useQuery({
    queryKey: chaveTodos,
    queryFn: () => listarProcessosArea(/** @type {string} */ (empresaId)),
    enabled: Boolean(empresaId),
    staleTime: FRESCOR_DA_LISTA_MS,
  });

  // O "Novo" escolhe entre os modelos de processo ativos e as áreas da fazenda.
  const { data: modelos = [] } = useQuery({
    queryKey: ["modelos-processo"],
    queryFn: () => listarModelosProcesso(),
    initialData: [],
  });
  const { data: areas = [] } = useQuery({
    queryKey: [QUERY_RAIZ, "areas", empresaId],
    queryFn: () => listarAreasDaFazenda(/** @type {string} */ (empresaId)),
    enabled: Boolean(empresaId),
  });

  const fetchAll = useCallback(
    async () => filtrarProcessos(await lerTodos(), { situacao, modelo: modeloFiltro, setor: setorFiltro }),
    [lerTodos, situacao, modeloFiltro, setorFiltro],
  );

  const controller = useCadastroBase1FullListController({
    storageKey: PROCESSOS_AREA_STORAGE_KEY,
    columnIds: PROCESSOS_AREA_COLUNAS.map((c) => c.id),
    listEnabled: Boolean(empresaId),
    queryKey: [QUERY_RAIZ, empresaId, "lista", situacao, modeloFiltro, setorFiltro],
    fetchAll,
    duplicateLabelField: "area_nome",
    exportFileName: "processos.csv",
    exportColumns: PROCESSOS_AREA_COLUNAS,
    getExportFieldValue: (/** @type {any} */ item, /** @type {string} */ colId) => getProcessoAreaFieldValue(item, colId),
    getRecordTitle: (/** @type {any} */ item) =>
      item?.id ? [item.area_nome, item.modelo_processo_nome].filter(Boolean).join(" · ") || "Processo" : "Novo processo",
    getRecordCode: () => undefined,
    getSearchHaystack: (/** @type {any} */ p) =>
      [p.area_nome, p.setor_nome, p.modelo_processo_nome, p.observacao].filter(Boolean).join(" "),
    mapSearchSuggestion: (/** @type {any} */ p) => ({
      id: String(p.id),
      label: p.area_nome || "Processo",
      secondary: p.modelo_processo_nome || undefined,
    }),
    matchRowId: (/** @type {any} */ p, /** @type {string} */ id) => String(p.id) === String(id),
    getRowId: (/** @type {any} */ p) => String(p.id),
    findRowById: (/** @type {any} */ rows, /** @type {string} */ id) =>
      rows.find((/** @type {any} */ p) => String(p.id) === String(id)),
    onSubmitRecord: (/** @type {object} */ data) => submitRef.current(data),
    onRequestDeleteMutation: (/** @type {string[]} */ ids) => deleteRef.current(ids),
  });

  // Trocar de fazenda: o processo aberto, a seleção, a busca e os filtros de Modelo e Setor são da fazenda anterior.
  const empresaAnterior = useRef(empresaId);
  const controllerAtual = useRef(controller);
  controllerAtual.current = controller;
  useEffect(() => {
    if (empresaAnterior.current === empresaId) return;
    empresaAnterior.current = empresaId;
    const c = controllerAtual.current;
    if (c.showForm) c.recordHelpers.closeForm();
    c.chrome.setSelectedIds([]);
    c.handleClearFilters();
    setModeloFiltro(FILTRO_TODOS);
    setSetorFiltro(FILTRO_TODOS);
    setCancelando(null);
  }, [empresaId]);

  // Resposta que chega depois de trocar a fazenda não mexe no registro aberto da fazenda nova: só relê as listas.
  const empresaAtual = useRef(empresaId);
  empresaAtual.current = empresaId;
  /** @param {string|null|undefined} id */
  const daEmpresaAtual = (id) => Boolean(id) && id === empresaAtual.current;
  const avisarEmpresaAnterior = () =>
    notifyInfo("Gravação concluída", "A gravação feita na fazenda anterior foi concluída.");
  const invalidar = () => queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ] });

  /** Mostra o processo gravado no registro (só leitura). @param {any} processo */
  const abrirGravado = (processo) => {
    controller.recordHelpers.setEditingItem(processo);
    controller.recordHelpers.setIsEditing(false);
    controller.recordHelpers.setShowForm(true);
    controller.recordHelpers.chrome.setViewMode("record");
    controller.recordHelpers.chrome.onSelectionChange([String(processo.id)]);
  };

  const createMutation = useMutation({
    /** @param {{ data: Record<string, unknown>, empresaId: string }} vars */
    mutationFn: ({ data }) => criarProcessosArea(data),
    onSuccess: (/** @type {any[]} */ criados, vars) => {
      invalidar();
      if (!daEmpresaAtual(vars.empresaId)) {
        avisarEmpresaAnterior();
        return;
      }
      controller.recordHelpers.recordBeforeNewRef.current = null;
      const lista = Array.isArray(criados) ? criados : [];
      if (lista.length === 1 && lista[0]?.id) abrirGravado(lista[0]);
      else controller.recordHelpers.closeForm();
      notifySuccess("Sucesso", lista.length > 1 ? `${lista.length} processos criados` : "Processo criado");
    },
    onError: (err) => notifyWarning("Atenção", getApiErrorMessage(err, "Não foi possível salvar o processo.")),
  });

  const updateMutation = useMutation({
    /** @param {{ id: string, data: Record<string, unknown>, empresaId: string }} vars */
    mutationFn: ({ id, data }) => atualizarProcessoArea({ id, dados: data }),
    onSuccess: (/** @type {any} */ updated, vars) => {
      invalidar();
      if (!daEmpresaAtual(vars.empresaId)) {
        avisarEmpresaAnterior();
        return;
      }
      const merged = {
        ...(controller.editingItem?.id === vars.id ? controller.editingItem : {}),
        id: vars.id,
        ...vars.data,
        ...(updated && typeof updated === "object" ? updated : {}),
      };
      controller.setEditingItem(merged);
      controller.setIsEditing(false);
      notifySuccess("Sucesso", "Processo atualizado");
    },
    onError: (err) => notifyWarning("Atenção", getApiErrorMessage(err, "Não foi possível salvar o processo.")),
  });

  const cancelMutation = useMutation({
    /** @param {{ id: string, motivo: string, empresaId: string }} vars */
    mutationFn: ({ id, motivo }) => cancelarProcesso({ id, motivo }),
    onSuccess: (/** @type {any} */ atualizado, vars) => {
      invalidar();
      setCancelando(null);
      if (!daEmpresaAtual(vars.empresaId)) {
        avisarEmpresaAnterior();
        return;
      }
      if (controller.showForm && String(controller.editingItem?.id) === String(vars.id)) {
        controller.setEditingItem({
          ...controller.editingItem,
          ...(atualizado && typeof atualizado === "object" ? atualizado : { situacao: "CANCELADO", motivo_cancelamento: vars.motivo }),
        });
        controller.recordHelpers.bumpFormEpoch?.();
      }
      notifySuccess("Sucesso", "Processo cancelado");
    },
    onError: (err) => notifyWarning("Atenção", getApiErrorMessage(err, "Não foi possível cancelar o processo.")),
  });

  const deleteMutation = useMutation({
    /** @param {{ ids: string[], empresaId: string }} vars */
    mutationFn: ({ ids }) => excluirProcessosArea(ids, { processos: todos }),
    onSuccess: ({ excluidos, bloqueados }, vars) => {
      invalidar();
      if (daEmpresaAtual(vars.empresaId)) {
        controller.chrome.setSelectedIds([]);
        if (
          controller.showForm &&
          controller.editingItem?.id &&
          excluidos.some((id) => String(id) === String(controller.editingItem.id))
        ) {
          controller.recordHelpers.closeForm();
        }
      }
      if (excluidos.length) {
        notifyExclusoesEmpilhadas(excluidos.length, { singular: "Processo excluído" });
      }
      if (bloqueados.length) {
        notifyError(
          "Atenção",
          bloqueados.length === 1
            ? "1 processo não pôde ser excluído. Atualize a lista e tente de novo."
            : `${bloqueados.length} processos não puderam ser excluídos. Atualize a lista e tente de novo.`,
        );
      }
    },
    onError: (err) => notifyError("Atenção", getApiErrorMessage(err, "Não foi possível excluir.")),
  });

  submitRef.current = (/** @type {any} */ data) => {
    if (!empresaId) {
      notifyWarning("Atenção", "Selecione uma fazenda antes de gravar.");
      return;
    }
    if (controller.editingItem?.id) {
      if (/** @type {any} */ (controller.editingItem).situacao !== SITUACAO_ABERTO) {
        notifyWarning("Atenção", "Processo cancelado não pode ser editado.");
        return;
      }
      updateMutation.mutate({ id: controller.editingItem.id, data, empresaId });
    } else {
      createMutation.mutate({ data, empresaId });
    }
  };
  deleteRef.current = (ids) => {
    if (!empresaId) return;
    deleteMutation.mutate({ ids, empresaId });
  };

  // O processo em foco: o registro aberto (gravado) ou a única linha marcada.
  const alvo = /** @type {any} */ (useMemo(() => {
    if (controller.showForm) return controller.editingItem?.id ? controller.editingItem : null;
    const ids = controller.chrome.selectedIds;
    if (ids.length !== 1) return null;
    return controller.visibleRows.find((/** @type {any} */ p) => String(p.id) === String(ids[0])) ?? null;
  }, [controller.showForm, controller.editingItem, controller.chrome.selectedIds, controller.visibleRows]));
  const alvoAberto = Boolean(alvo) && alvo.situacao === SITUACAO_ABERTO;

  /** Editar só o processo ABERTO (o cancelado não volta nem é editado). */
  const editarSelecionado = () => {
    if (alvo && !alvoAberto) {
      notifyWarning("Atenção", "Processo cancelado não pode ser editado.");
      return false;
    }
    return controller.handleEditSelected();
  };

  /** @type {Array<{ key: string, label: string, disabled?: boolean, onSelect: () => void }>} */
  const acoesDoMenu = [];
  if (podeGravar && alvoAberto && !controller.isEditing) {
    acoesDoMenu.push({
      key: "cancelar-processo",
      label: "Cancelar processo",
      disabled: cancelMutation.isPending,
      onSelect: () => setCancelando(alvo),
    });
  }

  const saving = createMutation.isPending || updateMutation.isPending;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        "Não foi possível carregar os processos. Verifique sua conexão e tente novamente.",
      ),
    [controller.listaQueryError],
  );

  const aviso = empresaId ? null : (
    <AvisoGestao testId="processos-area-sem-fazenda">
      Selecione uma fazenda no topo da tela para ver e criar processos.
    </AvisoGestao>
  );

  // Filtros da consulta como pílulas na faixa do motor (Situação abre em "Aberto").
  const filtrosDaTela = [
    {
      id: "situacao",
      rotulo: "Situação",
      nome: "Filtrar por situação",
      opcoes: [...SITUACAO_FILTRO_OPCOES],
      valor: situacao,
      padrao: SITUACAO_FILTRO_PADRAO,
      onChange: setSituacao,
      coluna: "situacao",
    },
    {
      id: "modelo",
      rotulo: "Modelo",
      nome: "Filtrar por modelo",
      opcoes: opcoesDoFiltro(todos, "modelo_processo_id", "modelo_processo_nome", "Todos os modelos"),
      valor: modeloFiltro,
      padrao: FILTRO_TODOS,
      onChange: setModeloFiltro,
      coluna: "modelo_processo_nome",
    },
    {
      id: "setor",
      rotulo: "Setor",
      nome: "Filtrar por setor",
      opcoes: opcoesDoFiltro(todos, "setor_id", "setor_nome", "Todos os setores"),
      valor: setorFiltro,
      padrao: FILTRO_TODOS,
      onChange: setSetorFiltro,
      coluna: "setor_nome",
    },
  ];

  const screenController = { ...controller, saving, handleEditSelected: editarSelecionado };

  return (
    <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        workspaceTitle="Processos"
        searchPlaceholder="Buscar processos…"
        formId={FORMULARIO_PROCESSO_AREA_ID}
        columnsForCardsToolbar={PROCESSOS_AREA_COLUNAS}
        controller={screenController}
        listErrorMessage={listErrorMessage}
        listBanner={aviso}
        showCreate={podeGravar}
        showDuplicate={false}
        showEdit={podeGravar && (!alvo || alvoAberto)}
        showDelete={podeGravar}
        additionalMoreActions={acoesDoMenu.length ? acoesDoMenu : null}
        deleteDialog={{
          title: "Confirmar exclusão",
          descriptionOne: "Deseja realmente excluir este processo? As etapas saem junto.",
          descriptionMany: (/** @type {number} */ n) =>
            `Deseja realmente excluir ${n} processos selecionados? As etapas saem junto.`,
        }}
        recordForm={
          <FormularioProcessoArea
            key={`${controller.editingItem?.id ?? "processo-novo"}-${/** @type {any} */ (controller.editingItem)?.situacao ?? ""}-${controller.formEpoch}`}
            variant="embedded"
            toolbarActions
            readOnly={!controller.isEditing}
            isSubmitting={saving}
            initialData={controller.editingItem}
            modelos={modelos}
            areas={areas}
            processos={todos}
            isEditing={controller.isEditing}
            onSubmit={controller.handleSubmit}
            onCancel={controller.cancelForm}
          />
        }
        listSlot={
          <TabelaProcessosArea
            processos={controller.visibleRows}
            emptyText={empresaId ? "Nenhum processo encontrado" : "Selecione uma fazenda"}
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
      {cancelando ? (
        <DialogoCancelarProcesso
          aberto
          processo={cancelando}
          enviando={cancelMutation.isPending}
          onFechar={() => {
            if (!cancelMutation.isPending) setCancelando(null);
          }}
          onConfirmar={(motivo) => {
            if (!empresaId) return;
            cancelMutation.mutate({ id: String(cancelando.id), motivo, empresaId });
          }}
        />
      ) : null}
    </FiltrosDaTelaContext.Provider>
  );
}
