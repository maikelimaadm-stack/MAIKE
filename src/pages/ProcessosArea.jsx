import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FiltrosDaTelaContext, filtrosRapidosAutomaticos } from "@/components/cadastro/base1/FiltrosRapidos";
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
import LancarEtapaNaTela from "@/components/processos-area/LancarEtapaNaTela";
import { DialogoPularEtapa, resumoDoApontamento } from "@/components/processos-area/DialogosEtapa";
import { invalidarEstoque } from "@/lib/invalidarEstoque";
import { avisar, confirmar } from "@/lib/maikeConfirmar";
import {
  ATRASO_FILTRO_OPCOES,
  FILTRO_TODOS,
  SITUACAO_ABERTO,
  SITUACAO_FILTRO_OPCOES,
  SITUACAO_FILTRO_PADRAO,
  opcoesDoFiltro,
} from "@/components/processos-area/opcoesProcessoArea";
import {
  listarModelosProcesso,
  listarProcessosArea,
  paginarProcessosArea,
  renovarCopiaDosProcessos,
  listarAreasDaFazenda,
  listarAvulsos,
  criarProcessosArea,
  atualizarProcessoArea,
  cancelarProcesso,
  excluirProcessosArea,
  lancarApontamento,
  listarProdutosParaProcesso,
  editarApontamento,
  excluirApontamento,
  pularEtapa,
  desfazerPuloEtapa,
  reabrirEtapa,
  trocarProdutosPrevistos,
} from "@/services/tarefaCadastroService";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { paginaDaCopiaDeProcessos } from "@/domain/atividades/paginaDaCopiaDeProcessos";
import { ORDEM_DA_GRADE, ORDEM_DA_LISTA, compararNaLista } from "@/domain/atividades/paginaDeProcessos";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { useMaisCampos } from "@/hooks/useMaisCampos";
import { useAcoesDaTela } from "@/components/processos-area/useAcoesDaTela";
import { t } from "@/lib/i18n";

const QUERY_RAIZ = "processos-area";
/** A lista inteira da fazenda só é lida para o "Custo por pasto" (D-PROD-874). */
const FRESCOR_DA_LISTA_MS = 15000;
/** @type {{ modelos: any[], setores: any[], areas_com_aberto: string[], custo?: boolean }} */
const RESUMO_VAZIO = { modelos: [], setores: [], areas_com_aberto: [] };

/** ATIVIDADES-D — o que cada ação da etapa diz quando dá certo e quando falha sem frase do servidor. */
const TEXTOS_DA_ACAO = Object.freeze({
  lancar: { get ok() { return t("activities.lancamentoGravado2", "Lançamento gravado"); }, get falha() { return t("activities.naoFoiPossivelGravarOLancamento", "Não foi possível gravar o lançamento."); } },
  editar: { get ok() { return t("activities.lancamentoAtualizado", "Lançamento atualizado"); }, get falha() { return t("activities.naoFoiPossivelGravarOLancamento", "Não foi possível gravar o lançamento."); } },
  excluir: { get ok() { return t("activities.lancamentoExcluido2", "Lançamento excluído"); }, get falha() { return t("activities.naoFoiPossivelExcluirOLancamento", "Não foi possível excluir o lançamento."); } },
  pular: { get ok() { return t("activities.etapaPulada", "Etapa pulada"); }, get falha() { return t("activities.naoFoiPossivelPularAEtapa", "Não foi possível pular a etapa."); } },
  desfazer: { get ok() { return t("activities.puloDesfeito", "Pulo desfeito"); }, get falha() { return t("activities.naoFoiPossivelDesfazerOPulo", "Não foi possível desfazer o pulo."); } },
  reabrir: { get ok() { return t("activities.etapaReaberta", "Etapa reaberta"); }, get falha() { return t("activities.naoFoiPossivelReabrirAEtapa", "Não foi possível reabrir a etapa."); } },
  produtos: { get ok() { return t("activities.produtosPrevistosGravados", "Produtos previstos gravados"); }, get falha() { return t("activities.naoFoiPossivelGravarOsProdutosPrevistos", "Não foi possível gravar os produtos previstos."); } },
});

/** As ações da etapa que só pedem um sim: confirmadas na caixa do sistema (R16), sem janela da página. */
const CONFIRMACAO_SIMPLES = Object.freeze(["reabrir", "desfazer", "excluir"]);

/**
 * O título, o texto e o botão da confirmação de reabrir, desfazer o pulo ou excluir um lançamento.
 * @param {{ tipo: string, etapa: any, apontamento?: any }} dialogo
 * @returns {{ titulo: string, texto: string, rotulo: string, perigo: boolean }}
 */
const textosDaConfirmacao = ({ tipo, etapa, apontamento }) => {
  const nome = `etapa ${etapa?.ordem ?? ""} · ${etapa?.tipo_atividade_nome ?? ""}`.trim();
  if (tipo === "reabrir") {
    return { titulo: t("activities.reabrirEtapa", "Reabrir etapa"), texto: t("activities.reabrirAElaVoltaAAceitarLancamento", "Reabrir a {{nome}}? Ela volta a aceitar lançamento; os lançamentos feitos ficam.", { nome }), rotulo: t("activities.reabrirEtapa", "Reabrir etapa"), perigo: false };
  }
  if (tipo === "desfazer") {
    return { titulo: t("activities.desfazerPulo", "Desfazer pulo"), texto: t("activities.desfazerOPuloDaElaVoltaA", "Desfazer o pulo da {{nome}}? Ela volta a ficar pendente.", { nome }), rotulo: t("activities.desfazerPulo", "Desfazer pulo"), perigo: false };
  }
  const resumo = resumoDoApontamento(apontamento, etapa);
  return {
    titulo: t("activities.excluirLancamento", "Excluir lançamento"),
    texto: (apontamento?.produtos ?? []).length
      ? t("activities.excluirOLancamentoDaOsProdutosGastos", "Excluir o lançamento {{resumo}} da {{nome}}? Os produtos gastos voltam para o estoque. Não dá para desfazer.", { resumo, nome })
      : t("activities.excluirOLancamentoDaNaoDaPara", "Excluir o lançamento {{resumo}} da {{nome}}? Não dá para desfazer.", { resumo, nome }),
    rotulo: t("activities.excluirLancamento", "Excluir lançamento"),
    perigo: true,
  };
};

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
  const { mais: maisDaAtividade } = useMaisCampos("atividade");
  // D-PROD-567: os botões de gravar seguem a permissão da tela (`pec-processos`, a guarda do servidor).
  const acoesDaConta = useAcoesDaTela("pec-processos");
  const podeGravar = Boolean(empresaId);
  const podeCriar = podeGravar && acoesDaConta.criar;
  const podeEditar = podeGravar && acoesDaConta.editar;
  const podeExcluir = podeGravar && acoesDaConta.excluir;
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
    /** @type {{ tipo: keyof typeof TEXTOS_DA_ACAO, processo: any, etapa: any, apontamento?: any, empresaId?: any } | null} */ (null),
  );
  const [erroDialogoEtapa, setErroDialogoEtapa] = useState(/** @type {string|null} */ (null));

  // O "Custo por pasto" soma também as atividades sem planejamento: lidas quando a janela abre.
  const avulsosQuery = useQuery({
    queryKey: [QUERY_RAIZ, empresaId, "avulsos"],
    queryFn: () => listarAvulsos({ empresaId: String(empresaId) }),
    enabled: Boolean(empresaId) && vendoCustoPorPasto,
    retry: false,
  });

  // D-PROD-874 — a lista vem em páginas. O que é da fazenda inteira (as opções dos filtros, as áreas que já têm processo
  // aberto, se há custo a mostrar) chega junto da primeira página e fica enquanto a lista troca de filtro.
  const chaveResumo = useMemo(() => [QUERY_RAIZ, empresaId, "resumo"], [empresaId]);
  const { data: resumo = RESUMO_VAZIO } = useQuery({
    queryKey: chaveResumo,
    queryFn: () => /** @type {typeof RESUMO_VAZIO} */ (queryClient.getQueryData(chaveResumo) ?? RESUMO_VAZIO),
    enabled: false,
  });
  const processosAbertos = useMemo(() => resumo.areas_com_aberto.map((id) => ({ area_id: id, situacao: SITUACAO_ABERTO })), [resumo]);

  // Todos os processos da fazenda, só com o "Custo por pasto" aberto.
  const todosQuery = useQuery({
    queryKey: [QUERY_RAIZ, empresaId, "todos"],
    queryFn: () => listarProcessosArea(/** @type {string} */ (empresaId)),
    enabled: Boolean(empresaId) && vendoCustoPorPasto,
    staleTime: FRESCOR_DA_LISTA_MS,
    retry: false,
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

  const avulsosComArea = useMemo(() => {
    if (avulsosQuery.isError) return null;
    const tamanhos = new Map(areas.map((/** @type {any} */ a) => [String(a.id), a.tamanho_hectares]));
    return avulsosQuery.data?.map((/** @type {any} */ a) => ({ ...a, area_tamanho_ha: tamanhos.get(String(a.area_id)) ?? null }));
  }, [avulsosQuery.isError, avulsosQuery.data, areas]);

  // ATIVIDADES-F1 — as colunas de custo só para quem o servidor mandou o custo (permissão `ver_custo`).
  const mostrarCusto = Boolean(resumo.custo);
  const colunas = useMemo(() => colunasDosProcessos(mostrarCusto), [mostrarCusto]);

  const filtros = { situacao, modelo: modeloFiltro, setor: setorFiltro, atraso: atrasoFiltro };
  const fetchPage = useCallback(
    async (/** @type {{ limit: number, cursor: string|null, q?: string }} */ { limit, cursor, q }) => {
      const pagina = await paginarProcessosArea({
        empresaId: String(empresaId),
        daLista: paginaDaCopiaDeProcessos,
        situacao,
        modelo: modeloFiltro,
        setor: setorFiltro,
        atraso: atrasoFiltro,
        ordem: ORDEM_DA_GRADE,
        limit,
        cursor,
        q,
      });
      if (pagina?.resumo) queryClient.setQueryData(chaveResumo, pagina.resumo);
      return pagina;
    },
    [empresaId, situacao, modeloFiltro, setorFiltro, atrasoFiltro, queryClient, chaveResumo],
  );

  const controller = useCadastroBase1Controller({
    storageKey: chaveDasColunas(mostrarCusto),
    columnIds: colunas.map((c) => c.id),
    listEnabled: Boolean(empresaId),
    queryKey: [QUERY_RAIZ, empresaId, "lista", situacao, modeloFiltro, setorFiltro, atrasoFiltro],
    fetchPage,
    conjuntoInteiro: {
      sugerir: async (q, quantas) =>
        (await paginarProcessosArea({ empresaId: String(empresaId), daLista: paginaDaCopiaDeProcessos, ...filtros, ordem: ORDEM_DA_LISTA, limit: quantas, q })).items,
      compararDados: compararNaLista,
    },
    searchPlaceholder: "",
    duplicateLabelField: "area_nome",
    exportFileName: "planejamentos.csv",
    exportColumns: colunas,
    getExportFieldValue: (/** @type {any} */ item, /** @type {string} */ colId) => getProcessoAreaFieldValue(item, colId),
    getRecordTitle: (/** @type {any} */ item) =>
      item?.id ? [item.area_nome, item.modelo_processo_nome].filter(Boolean).join(" · ") || t("activities.planejamento", "Planejamento") : t("activities.novoPlanejamento", "Novo planejamento"),
    getRecordCode: () => undefined,
    getSearchHaystack: (/** @type {any} */ p) =>
      [p.area_nome, p.setor_nome, p.modelo_processo_nome, p.observacao].filter(Boolean).join(" "),
    mapSearchSuggestion: (/** @type {any} */ p) => ({
      id: String(p.id),
      label: p.area_nome || t("activities.planejamento", "Planejamento"),
      secondary: p.modelo_processo_nome || undefined,
    }),
    matchRowId: (/** @type {any} */ p, /** @type {string} */ id) => String(p.id) === String(id),
    getRowId: (/** @type {any} */ p) => String(p.id),
    findRowById: (/** @type {any} */ rows, /** @type {string} */ id) =>
      rows.find((/** @type {any} */ p) => String(p.id) === String(id)),
    onSubmitRecord: (/** @type {object} */ data) => submitRef.current(data),
    onRequestDeleteMutation: (/** @type {string[]} */ ids) => deleteRef.current(ids),
  });

  // As pílulas que a grade escolhe sozinha saem das linhas; com a lista pela metade, "Início" (poucos dias numa página,
  // muitos na lista) segue a conta do servidor, para a pílula não aparecer e sumir ao rolar.
  const { hasMore: faltaCarregar, primeiraPagina } = controller.lista;
  const muitosInicios = Number(/** @type {any} */ (primeiraPagina)?.dias_de_inicio ?? 0) > 12;
  const pilulas = useMemo(
    () =>
      faltaCarregar
        ? filtrosRapidosAutomaticos(muitosInicios ? colunas.filter((c) => c.id !== "data_inicio") : colunas, controller.visibleRows, getProcessoAreaFieldValue)
        : undefined,
    [faltaCarregar, muitosInicios, colunas, controller.visibleRows],
  );

  // ATIVIDADES-E1: os produtos ativos da fazenda, para os produtos previstos (no "Novo" e na janela "Produtos previstos" da etapa).
  const formularioNovoAberto = Boolean(controller.showForm) && !controller.editingItem?.id;
  const precisaProdutosPrevistos = dialogoEtapa?.tipo === "produtos" || formularioNovoAberto;
  const { data: produtosDaFazenda = [] } = useQuery({
    queryKey: ["processos-area-opcoes-produtos", empresaId],
    queryFn: () => listarProdutosParaProcesso(String(empresaId)),
    enabled: Boolean(empresaId) && precisaProdutosPrevistos,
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
    notifyInfo(t("common.gravacaoConcluida", "Gravação concluída"), t("common.aGravacaoFeitaNaFazendaAnteriorFoi", "A gravação feita na fazenda anterior foi concluída."));
  const invalidar = () => {
    void queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ] });
    if (empresaAtual.current) renovarCopiaDosProcessos(String(empresaAtual.current));
  };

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
      notifySuccess(t("common.sucesso", "Sucesso"), lista.length > 1 ? t("activities.planejamentosCriados", "{{nLista}} planejamentos criados", { nLista: lista.length }) : t("activities.planejamentoCriado", "Planejamento criado"));
    },
    onError: (err) => notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("activities.naoFoiPossivelSalvarOPlanejamento", "Não foi possível salvar o planejamento."))),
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
      notifySuccess(t("common.sucesso", "Sucesso"), t("activities.planejamentoAtualizado", "Planejamento atualizado"));
    },
    onError: (err) => notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("activities.naoFoiPossivelSalvarOPlanejamento", "Não foi possível salvar o planejamento."))),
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
      notifySuccess(t("common.sucesso", "Sucesso"), t("activities.planejamentoCancelado", "Planejamento cancelado"));
    },
    onError: (err) => notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("activities.naoFoiPossivelCancelarOPlanejamento", "Não foi possível cancelar o planejamento."))),
  });

  const deleteMutation = useMutation({
    /** @param {{ ids: string[], empresaId: string }} vars */
    mutationFn: ({ ids }) => excluirProcessosArea(ids, { processos: controller.lista.items }),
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
        notifyExclusoesEmpilhadas(excluidos.length, { singular: t("activities.planejamentoExcluido", "Planejamento excluído") });
      }
      const comLancamento = bloqueados.filter((b) => b.code === API_ERROR_CODES.PROCESSO_AREA_DELETE_BLOCKED).length;
      if (comLancamento) {
        notifyError(
          t("common.atencao", "Atenção"),
          comLancamento === 1
            ? new ApiError(API_ERROR_CODES.PROCESSO_AREA_DELETE_BLOCKED).message
            : t("activities.planejamentosTemLancamentoENaoPodemSer", "{{comLancamento}} planejamentos têm lançamento e não podem ser excluídos. Exclua os lançamentos ou cancele os planejamentos.", { comLancamento }),
        );
      }
      if (bloqueados.length > comLancamento) {
        const outros = bloqueados.length - comLancamento;
        notifyError(
          t("common.atencao", "Atenção"),
          outros === 1
            ? t("activities.n1PlanejamentoNaoPodeSerExcluidoAtualize", "1 planejamento não pôde ser excluído. Atualize a lista e tente de novo.")
            : t("activities.planejamentosNaoPuderamSerExcluidosAtualizeA", "{{outros}} planejamentos não puderam ser excluídos. Atualize a lista e tente de novo.", { outros }),
        );
      }
    },
    onError: (err) => notifyError(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("common.naoFoiPossivelExcluir", "Não foi possível excluir."))),
  });

  /**
   * ATIVIDADES-D — o processo que o servidor devolveu troca o das páginas carregadas (e o do registro aberto) na hora; a
   * lista é relida por trás, porque o lançamento pode tirar o processo do filtro.
   * @param {any} atualizado
   */
  const substituirProcesso = (atualizado) => {
    if (!atualizado || typeof atualizado !== "object" || !atualizado.id) {
      invalidar();
      return;
    }
    queryClient.setQueriesData({ queryKey: [QUERY_RAIZ, empresaId, "lista"] }, (/** @type {any} */ antes) =>
      Array.isArray(antes?.pages)
        ? {
            ...antes,
            pages: antes.pages.map((/** @type {any} */ pagina) => ({
              ...pagina,
              items: (pagina?.items ?? []).map((/** @type {any} */ p) => (String(p?.id) === String(atualizado.id) ? atualizado : p)),
            })),
          }
        : antes,
    );
    void queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ, empresaId, "lista"] });
    void queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ, empresaId, "todos"] });
    renovarCopiaDosProcessos(String(empresaId));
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
      // Lançar, corrigir ou excluir a atividade mexe nos produtos do depósito: o saldo é relido.
      if (["lancar", "editar", "excluir"].includes(vars.tipo)) void invalidarEstoque(queryClient, vars.empresaId);
      if (!daEmpresaAtual(vars.empresaId)) {
        invalidar();
        avisarEmpresaAnterior();
        return;
      }
      substituirProcesso(atualizado);
      setDialogoEtapa(null);
      notifySuccess(t("common.sucesso", "Sucesso"), TEXTOS_DA_ACAO[vars.tipo].ok);
    },
    // A recusa do servidor ("etapa 3: a soma em ha passa da área trabalhada…") aparece na janela, como ele disse. A
    // confirmação simples (reabrir, desfazer o pulo, excluir) é a caixa do sistema: a recusa vem num aviso.
    onError: (err, vars) => {
      const mensagem = getApiErrorMessage(err, TEXTOS_DA_ACAO[vars.tipo].falha);
      if (CONFIRMACAO_SIMPLES.includes(vars.tipo)) avisar(TEXTOS_DA_ACAO[vars.tipo].falha, mensagem);
      else setErroDialogoEtapa(mensagem);
    },
  });

  /** @param {{ tipo: keyof typeof TEXTOS_DA_ACAO, processo: any, etapa: any, apontamento?: any }} dialogo */
  const abrirDialogoEtapa = async (dialogo) => {
    if (etapaMutation.isPending) return;
    setErroDialogoEtapa(null);
    // D-PROD-568 (R16): reabrir, desfazer o pulo e excluir um lançamento pedem só um sim: a caixa do sistema.
    if (CONFIRMACAO_SIMPLES.includes(dialogo.tipo)) {
      const pedido = textosDaConfirmacao(dialogo);
      const ok = await confirmar({ titulo: pedido.titulo, descricao: pedido.texto, textoConfirmar: pedido.rotulo, perigo: pedido.perigo });
      if (!ok || !empresaId) return;
      etapaMutation.mutate({
        tipo: dialogo.tipo,
        processoId: String(dialogo.processo.id),
        etapaId: dialogo.etapa?.id ? String(dialogo.etapa.id) : undefined,
        apontamentoId: dialogo.apontamento?.id ? String(dialogo.apontamento.id) : undefined,
        empresaId,
      });
      return;
    }
    // D-PROD-565: a fazenda em que a etapa abriu (a tela de lançar grava nela; trocou de fazenda, não troca o processo).
    setDialogoEtapa({ ...dialogo, empresaId });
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
      notifyWarning(t("common.atencao", "Atenção"), t("common.selecioneUmaFazendaAntesDeGravar", "Selecione uma fazenda antes de gravar."));
      return;
    }
    if (controller.editingItem?.id) {
      if (/** @type {any} */ (controller.editingItem).situacao !== SITUACAO_ABERTO) {
        notifyWarning(t("common.atencao", "Atenção"), t("activities.soOPlanejamentoAbertoPodeSerEditado", "Só o planejamento aberto pode ser editado."));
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
      notifyWarning(t("common.atencao", "Atenção"), t("activities.soOPlanejamentoAbertoPodeSerEditado", "Só o planejamento aberto pode ser editado."));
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
  if (podeCriar && etapaProximaDoAlvo?.pode?.lancar && !controller.isEditing) {
    acoesDoMenu.push({
      key: "lancar-proxima-etapa",
      label: t("activities.lancar2", "Lançar {{tipo_atividade_nome}}", { tipo_atividade_nome: etapaProximaDoAlvo.tipo_atividade_nome || t("activities.proximaEtapa", "próxima etapa") }),
      disabled: etapaMutation.isPending,
      onSelect: () => abrirDialogoEtapa({ tipo: "lancar", processo: alvo, etapa: etapaProximaDoAlvo }),
    });
  }
  if (podeEditar && alvoAberto && !controller.isEditing) {
    acoesDoMenu.push({
      key: "cancelar-processo",
      label: t("activities.cancelarPlanejamento", "Cancelar planejamento"),
      disabled: cancelMutation.isPending,
      onSelect: () => setCancelando(alvo),
    });
  }

  // ATIVIDADES-F1 — a soma por área de todos os processos (inclusive concluídos e cancelados).
  if (mostrarCusto) {
    acoesDoMenu.push({ key: "custo-por-pasto", label: t("activities.custoPorPasto", "Custo por pasto"), onSelect: () => setVendoCustoPorPasto(true) });
  }

  const saving = createMutation.isPending || updateMutation.isPending;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        t("activities.naoFoiPossivelCarregarOsPlanejamentosVerifique", "Não foi possível carregar os planejamentos. Verifique sua conexão e tente novamente."),
      ),
    [controller.listaQueryError],
  );

  // Sem a lista inteira não há soma por pasto a mostrar.
  useEffect(() => {
    if (!vendoCustoPorPasto || !todosQuery.isError) return;
    setVendoCustoPorPasto(false);
    notifyWarning(
      t("common.atencao", "Atenção"),
      getApiErrorMessage(todosQuery.error, t("activities.naoFoiPossivelCarregarOsPlanejamentosVerifique", "Não foi possível carregar os planejamentos. Verifique sua conexão e tente novamente.")),
    );
  }, [vendoCustoPorPasto, todosQuery.isError, todosQuery.error]);

  const aviso = empresaId ? null : (
    <AvisoGestao testId="processos-area-sem-fazenda">
      {t("activities.selecioneUmaFazendaNoTopoDaTela2", "Selecione uma fazenda no topo da tela para ver e criar planejamentos.")}
    </AvisoGestao>
  );

  // Filtros da consulta como pílulas na faixa do motor (Situação abre em "Aberto").
  const filtrosDaTela = [
    {
      id: "situacao",
      rotulo: t("common.situacao", "Situação"),
      nome: t("activities.filtrarPorSituacao", "Filtrar por situação"),
      opcoes: [...SITUACAO_FILTRO_OPCOES],
      valor: situacao,
      padrao: SITUACAO_FILTRO_PADRAO,
      onChange: setSituacao,
      coluna: "situacao",
    },
    {
      id: "modelo",
      rotulo: t("activities.modelo", "Modelo"),
      nome: t("activities.filtrarPorModelo", "Filtrar por modelo"),
      opcoes: opcoesDoFiltro(resumo.modelos, "id", "nome", t("activities.todosOsModelos", "Todos os modelos")),
      valor: modeloFiltro,
      padrao: FILTRO_TODOS,
      onChange: setModeloFiltro,
      coluna: "modelo_processo_nome",
    },
    {
      id: "setor",
      rotulo: t("activities.setor", "Setor"),
      nome: t("activities.filtrarPorSetor", "Filtrar por setor"),
      opcoes: opcoesDoFiltro(resumo.setores, "id", "nome", t("activities.todosOsSetores", "Todos os setores")),
      valor: setorFiltro,
      padrao: FILTRO_TODOS,
      onChange: setSetorFiltro,
      coluna: "setor_nome",
    },
    {
      id: "atraso",
      rotulo: t("activities.atraso", "Atraso"),
      nome: t("activities.filtrarPorAtraso", "Filtrar por atraso"),
      opcoes: [...ATRASO_FILTRO_OPCOES],
      valor: atrasoFiltro,
      padrao: FILTRO_TODOS,
      onChange: setAtrasoFiltro,
      coluna: "atraso_dias",
    },
  ];

  /** As ações das etapas na consulta do processo aberto no registro (com fazenda; o servidor libera cada uma). */
  const processoDoRegistro = /** @type {any} */ (controller.editingItem);
  // D-PROD-567: lançar = criar; pular, reabrir, desfazer o pulo, produtos previstos e editar lançamento = editar;
  // excluir lançamento = excluir (as guardas das rotas). Sem nenhuma, a consulta fica só leitura.
  const acoesEtapas =
    (podeCriar || podeEditar || podeExcluir) && processoDoRegistro?.id
      ? {
          ...(podeCriar ? { onLancar: (/** @type {any} */ etapa) => abrirDialogoEtapa({ tipo: "lancar", processo: processoDoRegistro, etapa }) } : {}),
          ...(podeEditar
            ? {
                onPular: (/** @type {any} */ etapa) => abrirDialogoEtapa({ tipo: "pular", processo: processoDoRegistro, etapa }),
                onReabrir: (/** @type {any} */ etapa) => abrirDialogoEtapa({ tipo: "reabrir", processo: processoDoRegistro, etapa }),
                onDesfazerPulo: (/** @type {any} */ etapa) =>
                  abrirDialogoEtapa({ tipo: "desfazer", processo: processoDoRegistro, etapa }),
                onEditarApontamento: (/** @type {any} */ etapa, /** @type {any} */ apontamento) =>
                  abrirDialogoEtapa({ tipo: "editar", processo: processoDoRegistro, etapa, apontamento }),
                onProdutosPrevistos: (/** @type {any} */ etapa) => abrirDialogoEtapa({ tipo: "produtos", processo: processoDoRegistro, etapa }),
              }
            : {}),
          ...(podeExcluir
            ? {
                onExcluirApontamento: (/** @type {any} */ etapa, /** @type {any} */ apontamento) =>
                  abrirDialogoEtapa({ tipo: "excluir", processo: processoDoRegistro, etapa, apontamento }),
              }
            : {}),
        }
      : null;

  const dialogoDaEtapa = (() => {
    if (!dialogoEtapa) return null;
    const { tipo, processo, etapa, apontamento, empresaId: empresaDaEtapa } = dialogoEtapa;
    const chave = `${tipo}-${etapa?.id ?? ""}-${apontamento?.id ?? ""}`;
    const comum = { aberto: true, enviando: etapaMutation.isPending, erro: erroDialogoEtapa, onFechar: fecharDialogoEtapa };
    if (tipo === "lancar" || tipo === "editar") {
      // D-PROD-565: o mesmo "Lançar atividade" do mapa e da tela Atividades (tela cheia no celular), com a etapa travada.
      return (
        <LancarEtapaNaTela
          key={chave}
          fazenda={String(empresaDaEtapa || "")}
          processo={processo}
          etapa={etapa}
          apontamento={tipo === "editar" ? apontamento : null}
          onFechar={() => setDialogoEtapa(null)}
          onGravado={(/** @type {any} */ atualizado) => {
            if (!daEmpresaAtual(empresaDaEtapa)) return;
            substituirProcesso(atualizado);
          }}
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
    return null;
  })();

  const screenController = { ...controller, saving, handleEditSelected: editarSelecionado };

  return (
    <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        vinculos="ProcessoArea"
        workspaceTitle={t("activities.planejamento", "Planejamento")}
        searchPlaceholder={t("activities.buscarPlanejamentos", "Buscar planejamentos…")}
        formId={FORMULARIO_PROCESSO_AREA_ID}
        columnsForCardsToolbar={colunas}
        controller={screenController}
        listErrorMessage={listErrorMessage}
        listBanner={aviso}
        permissaoExplicita
        showCreate={podeCriar}
        showDuplicate={false}
        showEdit={podeEditar && (!alvo || alvoAberto)}
        showDelete={podeExcluir}
        additionalMoreActions={acoesDoMenu.length ? acoesDoMenu : null}
        deleteDialog={{
          title: t("common.confirmarExclusao", "Confirmar exclusão"),
          descriptionOne: t("activities.desejaRealmenteExcluirEstePlanejamentoAsEtapas", "Deseja realmente excluir este planejamento? As etapas saem junto."),
          descriptionMany: (/** @type {number} */ n) =>
            t("activities.desejaRealmenteExcluirPlanejamentosSelecionadosAsEtapas", "Deseja realmente excluir {{n}} planejamentos selecionados? As etapas saem junto.", { n }),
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
            processos={processosAbertos}
            isEditing={controller.isEditing}
            onSubmit={controller.handleSubmit}
            onCancel={controller.cancelForm}
            acoesEtapas={acoesEtapas}
            ocupadoEtapas={etapaMutation.isPending}
            maisDaAtividade={maisDaAtividade}
            produtosDaFazenda={produtosDaFazenda}
          />
        }
        listSlot={
          <TabelaProcessosArea
            key={chaveDasColunas(mostrarCusto)}
            processos={controller.visibleRows}
            colunas={colunas}
            storageKey={chaveDasColunas(mostrarCusto)}
            emptyText={empresaId ? t("activities.nenhumPlanejamentoEncontrado", "Nenhum planejamento encontrado") : t("common.selecioneUmaFazenda", "Selecione uma fazenda")}
            onEdit={controller.handleEdit}
            onDelete={controller.handleRequestDelete}
            isLoading={controller.isLoading}
            quickFilterIds={pilulas}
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
        <DialogoCustoPorPasto aberto processos={todosQuery.data ?? []} avulsos={todosQuery.data ? avulsosComArea : undefined} onFechar={() => setVendoCustoPorPasto(false)} />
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
