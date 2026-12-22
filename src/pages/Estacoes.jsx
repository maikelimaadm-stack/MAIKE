import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import FormularioEstacao, { FORMULARIO_ESTACAO_ID } from "@/components/estacoes/FormularioEstacao";
import TabelaEstacoes, {
  ESTACOES_COLUNAS,
  ESTACOES_STORAGE_KEY,
  getEstacaoFieldValue,
} from "@/components/estacoes/TabelaEstacoes";
import {
  listarEstacoes,
  criarEstacao,
  atualizarEstacao,
  excluirEstacoes,
  rotuloTipoEstacao,
} from "@/services/estacaoCadastroService";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { useAcoesDaTela } from "@/components/processos-area/useAcoesDaTela";
import { invalidarCachesDoMapa } from "@/components/mapa/invalidarCachesMapa";
import { useCacheDoMapa } from "@/hooks/useForragemDaFazenda";
import { useDiaCivil } from "@/hooks/useDiaCivil";
import { listEmpresas } from "@/services/empresaService";
import { marcacaoAtual, marcacoesDasEstacoes } from "@/domain/pastagem/situacaoDoCapim";
import { t } from "@/lib/i18n";

const QUERY_RAIZ = "estacoes";

/**
 * Cadastro de Estações da fazenda (D-PROD-188), tabela CADESTACOES.
 *
 * D-PROD-490: as estações são o HISTÓRICO da situação do capim da fazenda selecionada no topo (verde, mais ou menos
 * ou seco), marcada no mapa ou aqui. Cada uma vale do início até a próxima começar; a coluna "Agora" mostra a que vale
 * hoje (a que a conta da capacidade usa). O fim é até quando a fazenda confirmou a situação.
 */
export default function Estacoes() {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaRealSelecionadaId();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));
  // D-PROD-567: os botões de gravar seguem a permissão da tela (`pec-estacoes`, a mesma guarda do servidor).
  const acoesDaConta = useAcoesDaTela("pec-estacoes");
  const podeGravar = Boolean(empresaId);
  const podeCriar = podeGravar && acoesDaConta.criar;
  const podeEditar = podeGravar && acoesDaConta.editar;
  const podeExcluir = podeGravar && acoesDaConta.excluir;

  // D-PROD-490: a marcação que vale hoje, pela mesma lista e o mesmo dia da fazenda que o mapa usa.
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas"],
    queryFn: () => listEmpresas(),
    enabled: Boolean(empresaId),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const fusoDaFazenda = useMemo(() => {
    const empresa = (Array.isArray(empresas) ? empresas : []).find((e) => String(e?.id) === String(empresaId));
    return typeof empresa?.fuso_horario === "string" && empresa.fuso_horario ? empresa.fuso_horario : null;
  }, [empresas, empresaId]);
  const hoje = useDiaCivil(fusoDaFazenda);
  const { data: estacoesDoMapa = [] } = useCacheDoMapa("estacoes", empresaId ?? null, Boolean(empresaId));

  const fetchAll = useCallback(() => listarEstacoes(/** @type {string} */ (empresaId)), [empresaId]);

  const controller = useCadastroBase1FullListController({
    storageKey: ESTACOES_STORAGE_KEY,
    columnIds: ESTACOES_COLUNAS.map((c) => c.id),
    listEnabled: Boolean(empresaId),
    queryKey: [QUERY_RAIZ, empresaId],
    fetchAll,
    duplicateLabelField: "nome",
    exportFileName: "estacoes.csv",
    exportColumns: ESTACOES_COLUNAS,
    getExportFieldValue: (/** @type {any} */ item, /** @type {string} */ colId) => getEstacaoFieldValue(item, colId),
    getRecordTitle: (/** @type {any} */ item) => (item?.id ? item.nome || t("common.estacao", "Estação") : t("common.novaEstacao", "Nova estação")),
    getRecordCode: () => undefined,
    getSearchHaystack: (/** @type {any} */ e) =>
      [e.nome, rotuloTipoEstacao(e.tipo), e.observacoes].filter(Boolean).join(" "),
    mapSearchSuggestion: (/** @type {any} */ e) => ({
      id: String(e.id),
      label: e.nome || t("common.estacao", "Estação"),
      secondary: rotuloTipoEstacao(e.tipo) || undefined,
    }),
    matchRowId: (/** @type {any} */ e, /** @type {string} */ id) => String(e.id) === String(id),
    getRowId: (/** @type {any} */ e) => String(e.id),
    findRowById: (/** @type {any} */ rows, /** @type {string} */ id) =>
      rows.find((/** @type {any} */ e) => String(e.id) === String(id)),
    onSubmitRecord: (/** @type {object} */ data) => submitRef.current(data),
    onRequestDeleteMutation: (/** @type {string[]} */ ids) => deleteRef.current(ids),
  });

  // Trocar de fazenda: a estação aberta, a seleção e a busca (inclusive a
  // sugestão escolhida, que filtra por id) são da fazenda anterior. Fecha o
  // registro só se havia um aberto, para não tirar a lista do modo cartões.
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
  }, [empresaId]);

  // Resposta de gravação que chega depois de trocar a fazenda não mexe no
  // registro aberto da fazenda nova: só relê as listas.
  const empresaAtual = useRef(empresaId);
  empresaAtual.current = empresaId;
  /** @param {string|null|undefined} id */
  const daEmpresaAtual = (id) => Boolean(id) && id === empresaAtual.current;
  const avisarEmpresaAnterior = () =>
    notifyInfo(t("common.gravacaoConcluida", "Gravação concluída"), t("common.aGravacaoFeitaNaFazendaAnteriorFoi", "A gravação feita na fazenda anterior foi concluída."));
  // D-PROD-490: as estações são a situação do capim do mapa: a cópia do mapa também volta ao servidor.
  const invalidar = () => invalidarCachesDoMapa(queryClient, [QUERY_RAIZ]);

  const createMutation = useMutation({
    /** @param {{ data: Record<string, unknown>, empresaId: string }} vars */
    mutationFn: ({ data, empresaId: empresa }) => criarEstacao(data, { empresaId: empresa }),
    onSuccess: (/** @type {any} */ created, vars) => {
      invalidar();
      if (!daEmpresaAtual(vars.empresaId)) {
        avisarEmpresaAnterior();
        return;
      }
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
      notifySuccess(t("common.sucesso", "Sucesso"), t("common.estacaoCadastrada", "Estação cadastrada"));
    },
    onError: (err) => notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("common.naoFoiPossivelSalvarAEstacao", "Não foi possível salvar a estação."))),
  });

  const updateMutation = useMutation({
    /** @param {{ id: string, data: Record<string, unknown>, empresaId: string }} vars */
    mutationFn: ({ id, data, empresaId: empresa }) => atualizarEstacao({ id, dados: data, empresaId: empresa }),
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
      notifySuccess(t("common.sucesso", "Sucesso"), t("common.estacaoAtualizada", "Estação atualizada"));
    },
    onError: (err) => notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("common.naoFoiPossivelSalvarAEstacao", "Não foi possível salvar a estação."))),
  });

  const deleteMutation = useMutation({
    /** @param {{ ids: string[], empresaId: string }} vars */
    mutationFn: ({ ids, empresaId: empresa }) => excluirEstacoes(ids, { empresaId: empresa }),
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
        notifyExclusoesEmpilhadas(excluidos.length, { singular: t("common.estacaoExcluida", "Estação excluída") });
      }
      if (bloqueados.length) {
        notifyError(
          t("common.atencao", "Atenção"),
          bloqueados.length === 1
            ? t("common.n1EstacaoNaoPodeSerExcluida", "1 estação não pôde ser excluída.")
            : t("common.estacoesNaoPuderamSerExcluidas", "{{nBloqueados}} estações não puderam ser excluídas.", { nBloqueados: bloqueados.length }),
        );
      }
    },
    onError: (err) => notifyError(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("common.naoFoiPossivelExcluir", "Não foi possível excluir."))),
  });

  submitRef.current = (/** @type {any} */ data) => {
    if (!empresaId) {
      notifyWarning(t("common.atencao", "Atenção"), t("common.selecioneUmaFazendaAntesDeGravar", "Selecione uma fazenda antes de gravar."));
      return;
    }
    if (controller.editingItem?.id) {
      updateMutation.mutate({ id: controller.editingItem.id, data, empresaId });
    } else {
      createMutation.mutate({ data, empresaId });
    }
  };
  deleteRef.current = (ids) => {
    if (!empresaId) return;
    deleteMutation.mutate({ ids, empresaId });
  };

  const saving = createMutation.isPending || updateMutation.isPending;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        t("common.naoFoiPossivelCarregarAsEstacoesVerifique", "Não foi possível carregar as estações. Verifique sua conexão e tente novamente."),
      ),
    [controller.listaQueryError],
  );

  const aviso = empresaId ? null : (
    <AvisoGestao testId="estacoes-sem-fazenda">
      {t("common.selecioneUmaFazendaNoTopoDaTela", "Selecione uma fazenda no topo da tela para ver e cadastrar estações.")}
    </AvisoGestao>
  );

  const screenController = { ...controller, saving };
  const idAtual = useMemo(() => {
    const atual = hoje ? marcacaoAtual(marcacoesDasEstacoes(Array.isArray(estacoesDoMapa) ? estacoesDoMapa : []), hoje) : null;
    return atual?.id ? String(atual.id) : null;
  }, [estacoesDoMapa, hoje]);
  const linhas = useMemo(
    () => (controller.visibleRows ?? []).map((/** @type {any} */ e) => (idAtual && String(e?.id) === idAtual ? { ...e, __atual: true } : e)),
    [controller.visibleRows, idAtual],
  );

  return (
    <CadastroBase1Screen
      workspaceTitle={t("common.estacoes", "Estações")}
      searchPlaceholder={t("common.buscarEstacoes", "Buscar estações…")}
      formId={FORMULARIO_ESTACAO_ID}
      columnsForCardsToolbar={ESTACOES_COLUNAS}
      controller={screenController}
      listErrorMessage={listErrorMessage}
      listBanner={aviso}
      permissaoExplicita
      showCreate={podeCriar}
      showDuplicate={podeCriar}
      showEdit={podeEditar}
      showDelete={podeExcluir}
      deleteDialog={{
        title: t("common.confirmarExclusao", "Confirmar exclusão"),
        descriptionOne: t("common.desejaRealmenteExcluirEstaEstacao", "Deseja realmente excluir esta estação?"),
        descriptionMany: (/** @type {number} */ n) => t("common.desejaRealmenteExcluirEstacoesSelecionadas", "Deseja realmente excluir {{n}} estações selecionadas?", { n }),
      }}
      recordForm={
        <FormularioEstacao
          key={`${controller.editingItem?.id ?? "estacao-nova"}-${controller.formEpoch}`}
          variant="embedded"
          toolbarActions
          readOnly={!controller.isEditing}
          isSubmitting={saving}
          initialData={controller.editingItem}
          isEditing={!!controller.editingItem?.id}
          onSubmit={controller.handleSubmit}
          onCancel={controller.cancelForm}
        />
      }
      listSlot={
        <TabelaEstacoes
          rows={linhas}
          emptyText={empresaId ? t("common.nenhumaEstacaoEncontrada", "Nenhuma estação encontrada") : t("common.selecioneUmaFazenda", "Selecione uma fazenda")}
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
