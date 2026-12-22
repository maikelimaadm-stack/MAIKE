import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  notifyError,
  notifyExclusoesEmpilhadas,
  notifyInfo,
  notifySuccess,
  notifyWarning,
} from "@/lib/maikeNotify";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { confirmar } from "@/lib/maikeConfirmar";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { AvisoGestao } from "@/components/gestao/GestaoFormParts";
import FormularioCultura, { FORMULARIO_CULTURA_ID } from "@/components/culturas/FormularioCultura";
import TabelaCulturas, {
  CULTURAS_COLUNAS,
  CULTURAS_STORAGE_KEY,
  getCulturaFieldValue,
  textoBuscaCultura,
} from "@/components/culturas/TabelaCulturas";
import {
  listarCulturas,
  criarCultura,
  atualizarCultura,
  excluirCulturas,
  incluirListaReferencia,
  rotuloTipoCultura,
} from "@/services/culturaCadastroService";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { useAcoesDaTela } from "@/components/processos-area/useAcoesDaTela";
import { t } from "@/lib/i18n";

const QUERY_RAIZ = "culturas";

/**
 * Cadastro de Culturas (D-PROD-215), tabela CADCULTURAS.
 *
 * Forrageiras e lavouras da fazenda selecionada no topo, com código numerado
 * ("001", "002"…, sugerido pelo servidor) e as alturas de referência de entrada
 * e de saída do pasto. "Incluir lista de referência" chama um comando
 * idempotente do servidor que cria as 11 forrageiras de referência que ainda
 * não existem na fazenda (pelo nome). Nesta fatia nada mais lê as culturas: a
 * ligação com a Área e a altura no pasto e no lote ficam para depois.
 */
export default function Culturas() {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaRealSelecionadaId();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));
  // D-PROD-567: os botões de gravar seguem a permissão da tela (`pec-culturas`, a mesma guarda do servidor).
  const acoesDaConta = useAcoesDaTela("pec-culturas");
  const podeGravar = Boolean(empresaId);
  const podeCriar = podeGravar && acoesDaConta.criar;
  const podeEditar = podeGravar && acoesDaConta.editar;
  const podeExcluir = podeGravar && acoesDaConta.excluir;

  const fetchAll = useCallback(() => listarCulturas(/** @type {string} */ (empresaId)), [empresaId]);

  const controller = useCadastroBase1FullListController({
    storageKey: CULTURAS_STORAGE_KEY,
    columnIds: CULTURAS_COLUNAS.map((c) => c.id),
    listEnabled: Boolean(empresaId),
    queryKey: [QUERY_RAIZ, empresaId],
    fetchAll,
    duplicateLabelField: "nome",
    exportFileName: "culturas.csv",
    exportColumns: CULTURAS_COLUNAS,
    getExportFieldValue: (/** @type {any} */ item, /** @type {string} */ colId) => getCulturaFieldValue(item, colId),
    getRecordTitle: (/** @type {any} */ item) => (item?.id ? item.nome || t("activities.cultura", "Cultura") : t("activities.novaCultura", "Nova cultura")),
    getRecordCode: (/** @type {any} */ item) => (item?.codigo ? String(item.codigo) : undefined),
    getSearchHaystack: (/** @type {any} */ e) => textoBuscaCultura(e),
    mapSearchSuggestion: (/** @type {any} */ e) => ({
      id: String(e.id),
      label: e.codigo ? `${e.codigo} — ${e.nome || t("activities.cultura", "Cultura")}` : e.nome || t("activities.cultura", "Cultura"),
      secondary: rotuloTipoCultura(e.tipo) || undefined,
    }),
    matchRowId: (/** @type {any} */ e, /** @type {string} */ id) => String(e.id) === String(id),
    getRowId: (/** @type {any} */ e) => String(e.id),
    findRowById: (/** @type {any} */ rows, /** @type {string} */ id) =>
      rows.find((/** @type {any} */ e) => String(e.id) === String(id)),
    onSubmitRecord: (/** @type {object} */ data) => submitRef.current(data),
    onRequestDeleteMutation: (/** @type {string[]} */ ids) => deleteRef.current(ids),
  });

  // Trocar de fazenda: a cultura aberta, a seleção e a busca (inclusive a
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
  const invalidar = () => queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ] });

  const createMutation = useMutation({
    /** @param {{ data: Record<string, unknown>, empresaId: string }} vars */
    mutationFn: ({ data, empresaId: empresa }) => criarCultura(data, { empresaId: empresa }),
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
      notifySuccess(t("common.sucesso", "Sucesso"), t("activities.culturaCadastrada", "Cultura cadastrada"));
    },
    onError: (err) => notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("activities.naoFoiPossivelSalvarACultura", "Não foi possível salvar a cultura."))),
  });

  const updateMutation = useMutation({
    /** @param {{ id: string, data: Record<string, unknown>, empresaId: string }} vars */
    mutationFn: ({ id, data, empresaId: empresa }) => atualizarCultura({ id, dados: data, empresaId: empresa }),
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
      notifySuccess(t("common.sucesso", "Sucesso"), t("activities.culturaAtualizada", "Cultura atualizada"));
    },
    onError: (err) => notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("activities.naoFoiPossivelSalvarACultura", "Não foi possível salvar a cultura."))),
  });

  const deleteMutation = useMutation({
    /** @param {{ ids: string[], empresaId: string }} vars */
    mutationFn: ({ ids, empresaId: empresa }) => excluirCulturas(ids, { empresaId: empresa }),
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
        notifyExclusoesEmpilhadas(excluidos.length, { singular: t("activities.culturaExcluida", "Cultura excluída") });
      }
      if (bloqueados.length) {
        notifyError(
          t("common.atencao", "Atenção"),
          bloqueados.length === 1
            ? t("activities.n1CulturaNaoPodeSerExcluida", "1 cultura não pôde ser excluída.")
            : t("activities.culturasNaoPuderamSerExcluidas", "{{nBloqueados}} culturas não puderam ser excluídas.", { nBloqueados: bloqueados.length }),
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

  const listaReferenciaMutation = useMutation({
    /** @param {{ empresaId: string }} vars */
    mutationFn: ({ empresaId: empresa }) => incluirListaReferencia(empresa),
    onSuccess: (/** @type {any} */ resultado, vars) => {
      invalidar();
      if (!daEmpresaAtual(vars.empresaId)) {
        avisarEmpresaAnterior();
        return;
      }
      const criadas = Number(resultado?.criadas ?? 0);
      const jaExistiam = Number(resultado?.ja_existiam ?? 0);
      // D-PROD-490: a cultura que já existia ganha os números que estavam vazios (o que a fazenda digitou fica).
      const completadas = Number(resultado?.completadas ?? 0);
      if (criadas > 0 || completadas > 0) {
        const partes = [
          criadas > 0 ? t("activities.culturasIncluidas", { one: "{{count}} cultura incluída", other: "{{count}} culturas incluídas" }, { count: criadas }) : null,
          completadas > 0
            ? t("activities.culturasCompletadasComOsNumerosDoCapim", { one: "{{count}} cultura completada com os números do capim", other: "{{count}} culturas completadas com os números do capim" }, { count: completadas })
            : null,
        ].filter(Boolean);
        notifySuccess(t("activities.listaDeReferenciaIncluida", "Lista de referência incluída"), `${partes.join("; ")}.`);
      } else {
        notifyInfo(
          t("activities.nadaAIncluir", "Nada a incluir"),
          jaExistiam === 1
            ? t("activities.aCulturaDeReferenciaJaEstavaCadastrada", "A cultura de referência já estava cadastrada.")
            : t("activities.asCulturasDeReferenciaJaEstavamCadastradas", "As {{jaExistiam}} culturas de referência já estavam cadastradas.", { jaExistiam }),
        );
      }
    },
    onError: (err) =>
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("activities.naoFoiPossivelIncluirAListaDe", "Não foi possível incluir a lista de referência."))),
  });

  const saving = createMutation.isPending || updateMutation.isPending;

  // D-PROD-568: o toque grava em lote, então pergunta antes e diz o que faz (a explicação não fica só no passar do mouse).
  const pedirListaReferencia = async () => {
    if (listaReferenciaMutation.isPending || !empresaId) return;
    const ok = await confirmar({
      titulo: t("activities.incluirListaDeReferencia", "Incluir lista de referência"),
      descricao: t("activities.incluiAsForrageirasDeReferenciaQueAinda", "Inclui as forrageiras de referência que ainda não estão cadastradas nesta fazenda."),
      textoConfirmar: t("activities.incluir", "Incluir"),
    });
    if (ok) listaReferenciaMutation.mutate({ empresaId: /** @type {string} */ (empresaId) });
  };

  const botaoListaReferencia =
    // D-PROD-567: incluir a lista cria registros: exige criar (novo ou salvar), como o servidor.
    podeCriar && !controller.showForm ? (
      <button
        type="button"
        className="tb-btn tb-btn-gray inline-flex items-center gap-1"
        data-testid="culturas-lista-referencia"
        disabled={listaReferenciaMutation.isPending}
        onClick={pedirListaReferencia}
      >
        {listaReferenciaMutation.isPending ? t("activities.incluindo", "Incluindo…") : t("activities.incluirListaDeReferencia", "Incluir lista de referência")}
      </button>
    ) : null;

  // D-PROD-491: no celular o mesmo botão vai para o menu "⋯" do cabeçalho.
  const listaReferenciaNoMenu =
    podeCriar && !controller.showForm
      ? [
          {
            key: "lista-referencia",
            label: listaReferenciaMutation.isPending ? t("activities.incluindo", "Incluindo…") : t("activities.incluirListaDeReferencia", "Incluir lista de referência"),
            simbolo: "text.badge.plus",
            disabled: listaReferenciaMutation.isPending,
            onSelect: pedirListaReferencia,
          },
        ]
      : [];

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        t("activities.naoFoiPossivelCarregarAsCulturasVerifique", "Não foi possível carregar as culturas. Verifique sua conexão e tente novamente."),
      ),
    [controller.listaQueryError],
  );

  const aviso = empresaId ? null : (
    <AvisoGestao testId="culturas-sem-fazenda">
      {t("activities.selecioneUmaFazendaNoTopoDaTela", "Selecione uma fazenda no topo da tela para ver e cadastrar culturas.")}
    </AvisoGestao>
  );

  const screenController = { ...controller, saving };

  return (
    <CadastroBase1Screen
      vinculos="Cultura"
      workspaceTitle={t("activities.culturas", "Culturas")}
      searchPlaceholder={t("activities.buscarCulturas", "Buscar culturas…")}
      formId={FORMULARIO_CULTURA_ID}
      columnsForCardsToolbar={CULTURAS_COLUNAS}
      controller={screenController}
      listErrorMessage={listErrorMessage}
      listBanner={aviso}
      recordCode={controller.showForm && /** @type {any} */ (controller.editingItem)?.codigo ? String(/** @type {any} */ (controller.editingItem).codigo) : undefined}
      extraToolbar={botaoListaReferencia}
      extraToolbarNoMenu={listaReferenciaNoMenu}
      permissaoExplicita
      showCreate={podeCriar}
      showDuplicate={podeCriar}
      showEdit={podeEditar}
      showDelete={podeExcluir}
      deleteDialog={{
        title: t("common.confirmarExclusao", "Confirmar exclusão"),
        descriptionOne: t("activities.desejaRealmenteExcluirEstaCultura", "Deseja realmente excluir esta cultura?"),
        descriptionMany: (/** @type {number} */ n) => t("activities.desejaRealmenteExcluirCulturasSelecionadas", "Deseja realmente excluir {{n}} culturas selecionadas?", { n }),
      }}
      recordForm={
        <FormularioCultura
          key={`${controller.editingItem?.id ?? "cultura-nova"}-${controller.formEpoch}`}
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
        <TabelaCulturas
          rows={controller.visibleRows}
          emptyText={empresaId ? t("activities.nenhumaCulturaEncontrada", "Nenhuma cultura encontrada") : t("common.selecioneUmaFazenda", "Selecione uma fazenda")}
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
