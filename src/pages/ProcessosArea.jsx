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
import { ApiError, API_ERROR_CODES, getApiErrorMessage } from "@/apis/_core/ApiError";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { AvisoGestao } from "@/components/gestao/GestaoFormParts";
import FormularioProcessoArea, {
  FORMULARIO_PROCESSO_AREA_ID,
} from "@/components/processos-area/FormularioProcessoArea";
import TabelaProcessosArea, {
  chaveDasColunas,
  colunasDosProcessos,
  getProcessoAreaFieldValue,
} from "@/components/processos-area/TabelaProcessosArea";
import DialogoCancelarProcesso from "@/components/processos-area/DialogoCancelarProcesso";
import DialogoCustoPorPasto from "@/components/processos-area/DialogoCustoPorPasto";
import { DialogoProdutosPrevistos } from "@/components/processos-area/ProdutosPrevistos";
import { ultimoLancamentoDaEtapa } from "@/domain/atividades/lancarAtividadeLogica";
import { listarAvulsos } from "@/services/tarefaCadastroService";
import {
  DialogoConfirmarEtapa,
  DialogoLancarEtapa,
  DialogoPularEtapa,
  resumoDoApontamento,
} from "@/components/processos-area/DialogosEtapa";
import {
  ATRASO_FILTRO_OPCOES,
  FILTRO_TODOS,
  SITUACAO_ABERTO,
  SITUACAO_FILTRO_OPCOES,
  SITUACAO_FILTRO_PADRAO,
  filtrarProcessos,
  opcoesDoFiltro,
  algumTemCusto,
} from "@/components/processos-area/opcoesProcessoArea";
import {
  listarModelosProcesso,
  listarProcessosArea,
  listarAreasDaFazenda,
  criarProcessosArea,
  atualizarProcessoArea,
  cancelarProcesso,
  excluirProcessosArea,
  lancarApontamento,
  listarProdutosParaProcesso,
  listarDepositosParaProcesso,
  listarMaquinasParaProcesso,
  listarImplementosParaProcesso,
  listarFuncionariosParaProcesso,
  lerLeituraDaMaquina,
  editarApontamento,
  excluirApontamento,
  pularEtapa,
  desfazerPuloEtapa,
  reabrirEtapa,
  trocarProdutosPrevistos,
} from "@/services/tarefaCadastroService";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";

const QUERY_RAIZ = "processos-area";
/** A lista inteira da fazenda serve à lista filtrada, aos filtros e às áreas com processo aberto: lida uma vez. */
const FRESCOR_DA_LISTA_MS = 15000;

/** ATIVIDADES-D — o que cada ação da etapa diz quando dá certo e quando falha sem frase do servidor. */
const TEXTOS_DA_ACAO = Object.freeze({
  lancar: { ok: "Lançamento gravado", falha: "Não foi possível gravar o lançamento." },
  editar: { ok: "Lançamento atualizado", falha: "Não foi possível gravar o lançamento." },
  excluir: { ok: "Lançamento excluído", falha: "Não foi possível excluir o lançamento." },
  pular: { ok: "Etapa pulada", falha: "Não foi possível pular a etapa." },
  desfazer: { ok: "Pulo desfeito", falha: "Não foi possível desfazer o pulo." },
  reabrir: { ok: "Etapa reaberta", falha: "Não foi possível reabrir a etapa." },
  produtos: { ok: "Produtos previstos gravados", falha: "Não foi possível gravar os produtos previstos." },
});

/**
 * ATIVIDADES-C — Processos: um Modelo de processo aplicado nas áreas da fazenda selecionada no topo, com a data de
 * início. As datas previstas são calculadas. Só com internet. A lista abre nos processos abertos; filtros de Situação,
 * Modelo, Setor e Atraso.
 *
 * ATIVIDADES-D — lançar a etapa (o apontamento do dia), pular, desfazer o pulo, reabrir e editar ou excluir um
 * lançamento, na consulta do processo. Toda escrita devolve o processo inteiro: ele troca o da lista, sem reler tudo.
 * Situação, feito, atraso e o que cada etapa pode vêm do servidor. Só com internet, sem fila.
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
  const [atrasoFiltro, setAtrasoFiltro] = useState(FILTRO_TODOS);
  const [vendoCustoPorPasto, setVendoCustoPorPasto] = useState(false);
  const [cancelando, setCancelando] = useState(/** @type {any} */ (null));
  // A janela da etapa aberta (lançar, editar ou excluir lançamento, pular, desfazer o pulo, reabrir) e a recusa do
  // servidor, mostrada nela como ele disse.
  const [dialogoEtapa, setDialogoEtapa] = useState(
    /** @type {{ tipo: keyof typeof TEXTOS_DA_ACAO, processo: any, etapa: any, apontamento?: any } | null} */ (null),
  );
  const [erroDialogoEtapa, setErroDialogoEtapa] = useState(/** @type {string|null} */ (null));

  // ATIVIDADES-E1: as opções das linhas de produto do Lançar (só quando a janela de lançar/editar está aberta).
  const precisaOpcoesProduto = dialogoEtapa?.tipo === "lancar" || dialogoEtapa?.tipo === "editar";
  const { data: depositos = [] } = useQuery({
    queryKey: ["processos-area-opcoes-locais"],
    queryFn: () => listarDepositosParaProcesso(),
    enabled: precisaOpcoesProduto,
    staleTime: 60_000,
  });
  // ATIVIDADES-E2: máquinas, implementos e funcionários (só quando a etapa da janela pede ou o lançamento já tem).
  const etapaDoDialogo = dialogoEtapa?.etapa;
  const apontamentoDoDialogo = dialogoEtapa?.apontamento;
  const precisaMaquinas =
    precisaOpcoesProduto && (etapaDoDialogo?.pede_maquina === true || (apontamentoDoDialogo?.maquinas ?? []).length > 0);
  const precisaPessoas =
    precisaOpcoesProduto && (etapaDoDialogo?.pede_mao_de_obra === true || (apontamentoDoDialogo?.mao_de_obra ?? []).length > 0);
  const { data: maquinasDaFazenda = [] } = useQuery({
    queryKey: ["processos-area-opcoes-maquinas", empresaId],
    queryFn: () => listarMaquinasParaProcesso(String(empresaId)),
    enabled: Boolean(empresaId) && precisaMaquinas,
    staleTime: 60_000,
  });
  const { data: implementos = [] } = useQuery({
    queryKey: ["processos-area-opcoes-implementos", empresaId],
    queryFn: () => listarImplementosParaProcesso(String(empresaId)),
    enabled: Boolean(empresaId) && precisaMaquinas,
    staleTime: 60_000,
  });
  const { data: funcionarios = [] } = useQuery({
    queryKey: ["processos-area-opcoes-funcionarios", empresaId],
    queryFn: () => listarFuncionariosParaProcesso(String(empresaId)),
    enabled: Boolean(empresaId) && precisaPessoas,
    staleTime: 60_000,
  });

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

  // ATIVIDADES-G1 — os lançamentos avulsos (pasto + tipo) entram no custo por pasto. Sem a migration, a lista vem vazia.
  const { data: avulsosDaFazenda = [] } = useQuery({
    queryKey: ["lancar-atividade", "avulsos", empresaId],
    queryFn: () => listarAvulsos({ empresaId: String(empresaId) }).catch(() => []),
    enabled: Boolean(empresaId) && vendoCustoPorPasto,
  });

  // ATIVIDADES-F1 — as colunas de custo só para quem o servidor mandou o custo (permissão `ver_custo`).
  const mostrarCusto = algumTemCusto(todos);
  const colunas = useMemo(() => colunasDosProcessos(mostrarCusto), [mostrarCusto]);

  const fetchAll = useCallback(
    async () =>
      filtrarProcessos(await lerTodos(), { situacao, modelo: modeloFiltro, setor: setorFiltro, atraso: atrasoFiltro }),
    [lerTodos, situacao, modeloFiltro, setorFiltro, atrasoFiltro],
  );

  const controller = useCadastroBase1FullListController({
    storageKey: chaveDasColunas(mostrarCusto),
    columnIds: colunas.map((c) => c.id),
    listEnabled: Boolean(empresaId),
    queryKey: [QUERY_RAIZ, empresaId, "lista", situacao, modeloFiltro, setorFiltro, atrasoFiltro],
    fetchAll,
    duplicateLabelField: "area_nome",
    exportFileName: "planejamentos.csv",
    exportColumns: colunas,
    getExportFieldValue: (/** @type {any} */ item, /** @type {string} */ colId) => getProcessoAreaFieldValue(item, colId),
    getRecordTitle: (/** @type {any} */ item) =>
      item?.id ? [item.area_nome, item.modelo_processo_nome].filter(Boolean).join(" · ") || "Planejamento" : "Novo planejamento",
    getRecordCode: () => undefined,
    getSearchHaystack: (/** @type {any} */ p) =>
      [p.area_nome, p.setor_nome, p.modelo_processo_nome, p.observacao].filter(Boolean).join(" "),
    mapSearchSuggestion: (/** @type {any} */ p) => ({
      id: String(p.id),
      label: p.area_nome || "Planejamento",
      secondary: p.modelo_processo_nome || undefined,
    }),
    matchRowId: (/** @type {any} */ p, /** @type {string} */ id) => String(p.id) === String(id),
    getRowId: (/** @type {any} */ p) => String(p.id),
    findRowById: (/** @type {any} */ rows, /** @type {string} */ id) =>
      rows.find((/** @type {any} */ p) => String(p.id) === String(id)),
    onSubmitRecord: (/** @type {object} */ data) => submitRef.current(data),
    onRequestDeleteMutation: (/** @type {string[]} */ ids) => deleteRef.current(ids),
  });

  // ATIVIDADES-E1: os produtos ativos da fazenda, para as linhas de produto do Lançar. Planejamento: também para os
  // produtos previstos (no "Novo" e na janela "Produtos previstos" da etapa).
  const formularioNovoAberto = Boolean(controller.showForm) && !controller.editingItem?.id;
  const precisaProdutosPrevistos = dialogoEtapa?.tipo === "produtos" || formularioNovoAberto;
  const { data: produtosDaFazenda = [] } = useQuery({
    queryKey: ["processos-area-opcoes-produtos", empresaId],
    queryFn: () => listarProdutosParaProcesso(String(empresaId)),
    enabled: Boolean(empresaId) && (precisaOpcoesProduto || precisaProdutosPrevistos),
    staleTime: 60_000,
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
    setAtrasoFiltro(FILTRO_TODOS);
    setCancelando(null);
    setDialogoEtapa(null);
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
      notifySuccess("Sucesso", lista.length > 1 ? `${lista.length} planejamentos criados` : "Planejamento criado");
    },
    onError: (err) => notifyWarning("Atenção", getApiErrorMessage(err, "Não foi possível salvar o planejamento.")),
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
      notifySuccess("Sucesso", "Planejamento atualizado");
    },
    onError: (err) => notifyWarning("Atenção", getApiErrorMessage(err, "Não foi possível salvar o planejamento.")),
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
      notifySuccess("Sucesso", "Planejamento cancelado");
    },
    onError: (err) => notifyWarning("Atenção", getApiErrorMessage(err, "Não foi possível cancelar o planejamento.")),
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
        notifyExclusoesEmpilhadas(excluidos.length, { singular: "Planejamento excluído" });
      }
      const comLancamento = bloqueados.filter((b) => b.code === API_ERROR_CODES.PROCESSO_AREA_DELETE_BLOCKED).length;
      if (comLancamento) {
        notifyError(
          "Atenção",
          comLancamento === 1
            ? new ApiError(API_ERROR_CODES.PROCESSO_AREA_DELETE_BLOCKED).message
            : `${comLancamento} planejamentos têm lançamento e não podem ser excluídos. Exclua os lançamentos ou cancele os planejamentos.`,
        );
      }
      if (bloqueados.length > comLancamento) {
        const outros = bloqueados.length - comLancamento;
        notifyError(
          "Atenção",
          outros === 1
            ? "1 planejamento não pôde ser excluído. Atualize a lista e tente de novo."
            : `${outros} planejamentos não puderam ser excluídos. Atualize a lista e tente de novo.`,
        );
      }
    },
    onError: (err) => notifyError("Atenção", getApiErrorMessage(err, "Não foi possível excluir.")),
  });

  /**
   * ATIVIDADES-D — o processo que o servidor devolveu troca o da lista (e o do registro aberto): a lista filtrada relê
   * do cache, sem ir ao servidor.
   * @param {any} atualizado
   */
  const substituirProcesso = (atualizado) => {
    if (!atualizado || typeof atualizado !== "object" || !atualizado.id) {
      invalidar();
      return;
    }
    queryClient.setQueryData(chaveTodos, (/** @type {any[]|undefined} */ antes) =>
      Array.isArray(antes)
        ? antes.map((p) => (String(p?.id) === String(atualizado.id) ? atualizado : p))
        : antes,
    );
    queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ, empresaId, "lista"] });
    if (controller.showForm && String(controller.editingItem?.id) === String(atualizado.id)) {
      controller.setEditingItem(atualizado);
    }
  };

  const etapaMutation = useMutation({
    /**
     * @param {{ tipo: keyof typeof TEXTOS_DA_ACAO, processoId: string, etapaId?: string, apontamentoId?: string,
     *   dados?: Record<string, any>, motivo?: string, empresaId: string }} vars
     */
    mutationFn: (vars) => {
      const { tipo, processoId, etapaId = "", apontamentoId = "", dados = {}, motivo = "" } = vars;
      if (tipo === "lancar") return lancarApontamento({ processoId, etapaId, dados });
      if (tipo === "editar") return editarApontamento({ processoId, apontamentoId, dados });
      if (tipo === "excluir") return excluirApontamento({ processoId, apontamentoId });
      if (tipo === "pular") return pularEtapa({ processoId, etapaId, motivo });
      if (tipo === "desfazer") return desfazerPuloEtapa({ processoId, etapaId });
      if (tipo === "produtos") return trocarProdutosPrevistos({ processoId, etapaId, produtos: dados.produtos ?? [] });
      return reabrirEtapa({ processoId, etapaId });
    },
    onMutate: () => setErroDialogoEtapa(null),
    onSuccess: (/** @type {any} */ atualizado, vars) => {
      if (!daEmpresaAtual(vars.empresaId)) {
        invalidar();
        avisarEmpresaAnterior();
        return;
      }
      substituirProcesso(atualizado);
      setDialogoEtapa(null);
      notifySuccess("Sucesso", TEXTOS_DA_ACAO[vars.tipo].ok);
    },
    // A recusa do servidor ("etapa 3: a soma em ha passa da área trabalhada…") aparece na janela, como ele disse.
    onError: (err, vars) => setErroDialogoEtapa(getApiErrorMessage(err, TEXTOS_DA_ACAO[vars.tipo].falha)),
  });

  /** @param {{ tipo: keyof typeof TEXTOS_DA_ACAO, processo: any, etapa: any, apontamento?: any }} dialogo */
  const abrirDialogoEtapa = (dialogo) => {
    if (etapaMutation.isPending) return;
    setErroDialogoEtapa(null);
    setDialogoEtapa(dialogo);
  };
  const fecharDialogoEtapa = () => {
    if (etapaMutation.isPending) return;
    setDialogoEtapa(null);
    setErroDialogoEtapa(null);
  };
  /** @param {Omit<Parameters<typeof etapaMutation.mutate>[0], "empresaId" | "processoId" | "tipo">} extra */
  const enviarDialogoEtapa = (extra = {}) => {
    if (!empresaId || !dialogoEtapa) return;
    etapaMutation.mutate({
      tipo: dialogoEtapa.tipo,
      processoId: String(dialogoEtapa.processo.id),
      etapaId: dialogoEtapa.etapa?.id ? String(dialogoEtapa.etapa.id) : undefined,
      apontamentoId: dialogoEtapa.apontamento?.id ? String(dialogoEtapa.apontamento.id) : undefined,
      ...extra,
      empresaId,
    });
  };

  submitRef.current = (/** @type {any} */ data) => {
    if (!empresaId) {
      notifyWarning("Atenção", "Selecione uma fazenda antes de gravar.");
      return;
    }
    if (controller.editingItem?.id) {
      if (/** @type {any} */ (controller.editingItem).situacao !== SITUACAO_ABERTO) {
        notifyWarning("Atenção", "Só o planejamento aberto pode ser editado.");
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

  /** Editar só o processo ABERTO (o concluído e o cancelado não são editados). */
  const editarSelecionado = () => {
    if (alvo && !alvoAberto) {
      notifyWarning("Atenção", "Só o planejamento aberto pode ser editado.");
      return false;
    }
    return controller.handleEditSelected();
  };

  /** @type {Array<{ key: string, label: string, disabled?: boolean, onSelect: () => void }>} */
  const acoesDoMenu = [];
  // ATIVIDADES-D — um toque: "Lançar" a próxima etapa do processo em foco abre o formulário direto.
  const etapaProximaDoAlvo =
    alvo && alvo.proxima_etapa
      ? (Array.isArray(alvo.etapas) ? alvo.etapas : []).find(
          (/** @type {any} */ e) => String(e?.id) === String(alvo.proxima_etapa.id),
        ) ?? null
      : null;
  if (podeGravar && etapaProximaDoAlvo?.pode?.lancar && !controller.isEditing) {
    acoesDoMenu.push({
      key: "lancar-proxima-etapa",
      label: `Lançar ${etapaProximaDoAlvo.tipo_atividade_nome || "próxima etapa"}`,
      disabled: etapaMutation.isPending,
      onSelect: () => abrirDialogoEtapa({ tipo: "lancar", processo: alvo, etapa: etapaProximaDoAlvo }),
    });
  }
  if (podeGravar && alvoAberto && !controller.isEditing) {
    acoesDoMenu.push({
      key: "cancelar-processo",
      label: "Cancelar planejamento",
      disabled: cancelMutation.isPending,
      onSelect: () => setCancelando(alvo),
    });
  }

  // ATIVIDADES-F1 — a soma por área de todos os processos (inclusive concluídos e cancelados).
  if (mostrarCusto) {
    acoesDoMenu.push({ key: "custo-por-pasto", label: "Custo por pasto", onSelect: () => setVendoCustoPorPasto(true) });
  }

  const saving = createMutation.isPending || updateMutation.isPending;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        "Não foi possível carregar os planejamentos. Verifique sua conexão e tente novamente.",
      ),
    [controller.listaQueryError],
  );

  const aviso = empresaId ? null : (
    <AvisoGestao testId="processos-area-sem-fazenda">
      Selecione uma fazenda no topo da tela para ver e criar planejamentos.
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
    {
      id: "atraso",
      rotulo: "Atraso",
      nome: "Filtrar por atraso",
      opcoes: [...ATRASO_FILTRO_OPCOES],
      valor: atrasoFiltro,
      padrao: FILTRO_TODOS,
      onChange: setAtrasoFiltro,
      coluna: "atraso_dias",
    },
  ];

  /** As ações das etapas na consulta do processo aberto no registro (com fazenda; o servidor libera cada uma). */
  const processoDoRegistro = /** @type {any} */ (controller.editingItem);
  const acoesEtapas =
    podeGravar && processoDoRegistro?.id
      ? {
          onLancar: (/** @type {any} */ etapa) => abrirDialogoEtapa({ tipo: "lancar", processo: processoDoRegistro, etapa }),
          onPular: (/** @type {any} */ etapa) => abrirDialogoEtapa({ tipo: "pular", processo: processoDoRegistro, etapa }),
          onReabrir: (/** @type {any} */ etapa) => abrirDialogoEtapa({ tipo: "reabrir", processo: processoDoRegistro, etapa }),
          onDesfazerPulo: (/** @type {any} */ etapa) =>
            abrirDialogoEtapa({ tipo: "desfazer", processo: processoDoRegistro, etapa }),
          onEditarApontamento: (/** @type {any} */ etapa, /** @type {any} */ apontamento) =>
            abrirDialogoEtapa({ tipo: "editar", processo: processoDoRegistro, etapa, apontamento }),
          onExcluirApontamento: (/** @type {any} */ etapa, /** @type {any} */ apontamento) =>
            abrirDialogoEtapa({ tipo: "excluir", processo: processoDoRegistro, etapa, apontamento }),
          onProdutosPrevistos: (/** @type {any} */ etapa) => abrirDialogoEtapa({ tipo: "produtos", processo: processoDoRegistro, etapa }),
        }
      : null;

  const dialogoDaEtapa = (() => {
    if (!dialogoEtapa) return null;
    const { tipo, processo, etapa, apontamento } = dialogoEtapa;
    const chave = `${tipo}-${etapa?.id ?? ""}-${apontamento?.id ?? ""}`;
    const comum = { aberto: true, enviando: etapaMutation.isPending, erro: erroDialogoEtapa, onFechar: fecharDialogoEtapa };
    const nome = `etapa ${etapa?.ordem ?? ""} · ${etapa?.tipo_atividade_nome ?? ""}`.trim();
    if (tipo === "lancar" || tipo === "editar") {
      return (
        <DialogoLancarEtapa
          key={chave}
          {...comum}
          processo={processo}
          etapa={etapa}
          apontamento={tipo === "editar" ? apontamento : null}
          // ATIVIDADES-G1: "Repetir último lançamento" (a etapa tem lançamento não excluído) e a fazenda.
          empresaId={empresaId}
          ultimoLancamento={ultimoLancamentoDaEtapa(etapa)}
          produtosDaFazenda={produtosDaFazenda}
          depositos={depositos}
          maquinasDaFazenda={maquinasDaFazenda}
          implementos={implementos}
          funcionarios={funcionarios}
          lerLeitura={lerLeituraDaMaquina}
          onConfirmar={(dados) => enviarDialogoEtapa({ dados })}
        />
      );
    }
    if (tipo === "produtos") {
      return (
        <DialogoProdutosPrevistos
          key={chave}
          {...comum}
          processo={processo}
          etapa={etapa}
          produtosDaFazenda={produtosDaFazenda}
          onConfirmar={(produtos) => enviarDialogoEtapa({ dados: { produtos } })}
        />
      );
    }
    if (tipo === "pular") {
      return (
        <DialogoPularEtapa key={chave} {...comum} processo={processo} etapa={etapa} onConfirmar={(motivo) => enviarDialogoEtapa({ motivo })} />
      );
    }
    const textos = {
      reabrir: {
        titulo: "Reabrir etapa",
        texto: `Reabrir a ${nome}? Ela volta a aceitar lançamento; os lançamentos feitos ficam.`,
        rotulo: "Reabrir etapa",
        perigo: false,
      },
      desfazer: {
        titulo: "Desfazer pulo",
        texto: `Desfazer o pulo da ${nome}? Ela volta a ficar pendente.`,
        rotulo: "Desfazer pulo",
        perigo: false,
      },
      excluir: {
        titulo: "Excluir lançamento",
        texto: (apontamento?.produtos ?? []).length
          ? `Excluir o lançamento ${resumoDoApontamento(apontamento, etapa)} da ${nome}? Os produtos gastos voltam para o estoque. Não dá para desfazer.`
          : `Excluir o lançamento ${resumoDoApontamento(apontamento, etapa)} da ${nome}? Não dá para desfazer.`,
        rotulo: "Excluir lançamento",
        perigo: true,
      },
    }[tipo];
    return (
      <DialogoConfirmarEtapa
        key={chave}
        {...comum}
        titulo={textos.titulo}
        texto={textos.texto}
        rotuloConfirmar={textos.rotulo}
        perigo={textos.perigo}
        onConfirmar={() => enviarDialogoEtapa()}
      />
    );
  })();

  const screenController = { ...controller, saving, handleEditSelected: editarSelecionado };

  return (
    <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        workspaceTitle="Planejamento"
        searchPlaceholder="Buscar planejamentos…"
        formId={FORMULARIO_PROCESSO_AREA_ID}
        columnsForCardsToolbar={colunas}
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
          descriptionOne: "Deseja realmente excluir este planejamento? As etapas saem junto.",
          descriptionMany: (/** @type {number} */ n) =>
            `Deseja realmente excluir ${n} planejamentos selecionados? As etapas saem junto.`,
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
            acoesEtapas={acoesEtapas}
            ocupadoEtapas={etapaMutation.isPending}
            produtosDaFazenda={produtosDaFazenda}
          />
        }
        listSlot={
          <TabelaProcessosArea
            key={chaveDasColunas(mostrarCusto)}
            processos={controller.visibleRows}
            colunas={colunas}
            storageKey={chaveDasColunas(mostrarCusto)}
            emptyText={empresaId ? "Nenhum planejamento encontrado" : "Selecione uma fazenda"}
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
      {vendoCustoPorPasto ? (
        <DialogoCustoPorPasto aberto processos={todos} avulsos={avulsosDaFazenda} onFechar={() => setVendoCustoPorPasto(false)} />
      ) : null}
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
      {dialogoDaEtapa}
    </FiltrosDaTelaContext.Provider>
  );
}
