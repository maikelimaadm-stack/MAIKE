import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Paperclip } from "lucide-react";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import FormularioLote, { FORMULARIO_LOTE_ID } from "@/components/lotes/FormularioLote";
import TabelaLotes, { COLUNAS_DISPONIVEIS, getLoteFieldValue } from "@/components/lotes/TabelaLotes";
import RegistroAnexosDialog from "@/components/common/RegistroAnexosDialog";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { useFiltroDoAssistente } from "@/hooks/useFiltroDoAssistente";
import { useCadastroComMaisCampos } from "@/hooks/useMaisCampos";
import {
  listarLotes,
  criarLote,
  atualizarLote,
  excluirLotes,
  consultarExclusaoDeLotes,
  listarIdsDeLotesComRegistros,
  consultarCorrecaoEntrada,
  corrigirEntradaDoLote,
  gravarCamposCriadosDoLote,
} from "@/services/loteCadastroService";
import { ESTADOS_CORRECAO, mensagemDoMotivoCorrecao, somenteCamposAlterados } from "@/domain/lotes/correcaoEntrada";
import { TIPOS_EXCLUSAO, TEXTO_CONFIRMACAO_LOGICA, mensagemDoMotivoExclusao } from "@/domain/lotes/exclusaoLote";
import { persistirAnexosPendentes } from "@/services/anexoService";
import { confirmar } from "@/lib/maikeConfirmar";
import { aposEscritaNoRebanho } from "@/components/mapa/invalidarCachesMapa";
import { ehEntradaNoRebanho, motivoDeHistoricoDoLote } from "@/domain/lotes/saldoLote";
import { rotuloDaEntrada } from "@/domain/rebanho/compraDaEntrada";
import { getApiErrorMessage, hasApiErrorCode, API_ERROR_CODES } from "@/apis/_core/ApiError";
import {
  notifyError,
  notifyExclusoesEmpilhadas,
  notifySuccess,
  notifyWarning,
} from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

const STORAGE_KEY = "colunas_cadastro_lotes";

/** O nome da entrada de animais na janela Vínculos (D-PROD-771). */
const ENTRADA_DE_ANIMAIS = Object.freeze(["EntradaAnimais"]);

/** Etapa 2: o rótulo automático da entrada (o servidor manda `rotulo`; registro antigo da cópia local, calculado). */
const rotuloDoRegistro = (/** @type {any} */ lote) => lote?.rotulo || rotuloDaEntrada(lote);


export default function CadastroLotes() {
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const queryClient = useQueryClient();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));
  const enviandoEdicaoRef = useRef(false);
  const prevEmpresaRef = useRef(empresaSelecionadaId);

  const [attachmentsRecord, setAttachmentsRecord] = useState(null);
  const [newRecordAttachmentsOpen, setNewRecordAttachmentsOpen] = useState(false);
  // Algum selecionado sai por exclusão LÓGICA? Muda o texto da confirmação.
  const [exclusaoLogica, setExclusaoLogica] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState([]);
  // Cadastro = lançamento da ENTRADA no rebanho (D-PROD-85): só lotes que são
  // entrada (compra, ajuste, inventário, nascimento), com os dados lançados.
  // Lotes gerados por manejo no mapa (destino de movimentação, mudança de
  // categoria…) não são entrada e não aparecem aqui; continuam no mapa.
  // D-PROD-881: os campos criados no MAK Studio. `camposCriados` muda quando eles são publicados de novo ou quando os grupos da
  // pessoa mudam: a lista guardada no aparelho vem inteira uma vez.
  const { pronto: colunasProntas, mais, colunas, valor: valorDaColuna } = useCadastroComMaisCampos("entrada_animais", COLUNAS_DISPONIVEIS, getLoteFieldValue);
  const camposCriados = mais ? `${mais.extensao.versao}|${JSON.stringify(mais.extensao.grupos ?? null)}` : null;
  const fetchAll = useCallback(async () => {
    const todos = await listarLotes({ empresaId: empresaSelecionadaId, incluirSistema: true, campos: camposCriados });
    return todos.filter(ehEntradaNoRebanho);
  }, [empresaSelecionadaId, camposCriados]);

  // Lote com qualquer registro depois da entrada não é editado nem excluído
  // pelo Cadastro (D-PROD-87). O servidor também recusa; a tela nem libera.
  const { data: idsComRegistro } = useQuery({
    queryKey: ["lotes-cadastro", empresaSelecionadaId, "com-registros"],
    queryFn: () => listarIdsDeLotesComRegistros(empresaSelecionadaId),
    enabled: Boolean(empresaSelecionadaId),
  });
  const temHistorico = useCallback(
    (lote) => Boolean(motivoDeHistoricoDoLote(lote, idsComRegistro ?? new Set())),
    [idsComRegistro],
  );

  const controller = useCadastroBase1FullListController({
    storageKey: STORAGE_KEY,
    // Campos padrão dos cards: o essencial (D-PROD-164). O usuário troca em "Campos dos cartões".
    columnIds: ["nome", "categoria_manejo", "sexo", "cabecas", "peso", "setor", "area", "data", "sistema_produtivo"],
    listEnabled: Boolean(empresaSelecionadaId) && colunasProntas,
    queryKey: camposCriados ? ["lotes-cadastro", empresaSelecionadaId, camposCriados] : ["lotes-cadastro", empresaSelecionadaId],
    fetchAll,
    duplicateLabelField: "nome",
    exportFileName: "entradas-de-animais.csv",
    exportColumns: colunas,
    getExportFieldValue: valorDaColuna,
    getRecordTitle: (/** @type {any} */ item) => {
      if (item?._isDuplicate) return t("livestock.duplicarEntradaDeAnimais", "Duplicar entrada de animais");
      if (item?.id) return rotuloDoRegistro(item) || item.numero_entrada || t("livestock.entradaDeAnimais", "Entrada de animais");
      return t("livestock.novaEntradaDeAnimais", "Nova entrada de animais");
    },
    getRecordCode: (/** @type {any} */ item) =>
      item?.numero_entrada ? String(item.numero_entrada) : undefined,
    getSearchHaystack: (/** @type {any} */ lote) =>
      [
        lote.numero_entrada,
        rotuloDoRegistro(lote),
        lote.fornecedor_nome,
        lote.identificador_nome,
        lote.identificador_sigla,
        lote.categoria_entrada,
        lote.area_destino_nome,
      ]
        .filter(Boolean)
        .join(" "),
    mapSearchSuggestion: (/** @type {any} */ lote) => ({
      id: String(lote.id),
      label: rotuloDoRegistro(lote) || lote.numero_entrada || t("livestock.entradaDeAnimais", "Entrada de animais"),
      secondary: lote.numero_entrada ? String(lote.numero_entrada) : undefined,
    }),
    matchRowId: (/** @type {any} */ lote, id) => String(lote.id) === String(id),
    getRowId: (/** @type {any} */ lote) => String(lote.id),
    findRowById: (/** @type {any} */ rows, id) => rows.find((l) => String(l.id) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: (ids) => deleteRef.current(ids),
  });

  // D-PROD-230: filtro pedido pelo Assistente (?af=). A página prepara a lista antes de
  // entregá-lo à TabelaLotes: fecha o lote aberto (editando, só se o usuário aceitar
  // descartar) e tira a pesquisa/sugestão, que estreitariam a lista e esconderiam lotes
  // do filtro. Aplicado (ou recusado), o pedido é consumido: reabrir a lista não o refaz.
  const { pedido: pedidoDoAssistente, concluir: concluirPedidoDoAssistente } = useFiltroDoAssistente("CadastroLotes");
  const [filtroParaLista, setFiltroParaLista] = useState(/** @type {{ id: number, filtros: Record<string, any> } | null} */ (null));
  const pedidoTratadoRef = useRef(/** @type {number|null} */ (null));
  useEffect(() => {
    if (!pedidoDoAssistente || pedidoTratadoRef.current === pedidoDoAssistente.id) return;
    pedidoTratadoRef.current = pedidoDoAssistente.id;
    const pedido = pedidoDoAssistente;
    const prepararLista = () => {
      controller.closeForm();
      controller.handleSearchInputChange("");
      controller.chrome.applySearch("");
      setFiltroParaLista(pedido);
    };
    if (controller.showForm && controller.isEditing) {
      confirmar({
        titulo: t("livestock.abrirAListaFiltrada", "Abrir a lista filtrada?"),
        descricao: t("livestock.aEntradaDeAnimaisEstaEmEdicao", "A entrada de animais está em edição. Descartar as alterações para abrir a lista com o filtro do assistente?"),
        textoConfirmar: t("livestock.descartarEAbrir", "Descartar e abrir"),
        textoCancelar: t("livestock.continuarEditando", "Continuar editando"),
      }).then((ok) => {
        if (ok) {
          prepararLista();
          return;
        }
        concluirPedidoDoAssistente();
        notifyWarning(t("livestock.filtroDoAssistenteNaoAplicadoAEntrada", "Filtro do assistente não aplicado: a entrada de animais continua aberta."));
      });
      return;
    }
    prepararLista();
  }, [pedidoDoAssistente, controller, concluirPedidoDoAssistente]);
  const aoAplicarFiltroDoAssistente = useCallback(
    ({ faltando, vazio }) => {
      setFiltroParaLista(null);
      concluirPedidoDoAssistente();
      if (faltando.length) notifyWarning(t("livestock.naoEncontreiNaLista", "Não encontrei na lista: {{faltando}}", { faltando: faltando.join(", ") }));
      notifySuccess(vazio ? t("livestock.filtrosDaListaLimpos", "Filtros da lista limpos") : t("livestock.filtroDoAssistenteAplicadoNaLista", "Filtro do assistente aplicado na lista"));
    },
    [concluirPedidoDoAssistente],
  );

  useEffect(() => {
    if (prevEmpresaRef.current === empresaSelecionadaId) return;
    prevEmpresaRef.current = empresaSelecionadaId;
    controller.recordHelpers.closeForm();
    controller.chrome.setSelectedIds([]);
    controller.handleClearFilters();
    setPendingAttachments([]);
    setAttachmentsRecord(null);
    setNewRecordAttachmentsOpen(false);
  }, [empresaSelecionadaId, controller]);

  // Entrada, correção e exclusão de lote mexem no rebanho: relê do servidor e
  // invalida todas as telas que mostram saldo, posição e área (D-PROD-250).
  const invalidateLotesComMapa = useCallback(async () => {
    await aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
  }, [queryClient, empresaSelecionadaId]);

  const createMutation = useMutation({
    /** @param {object} data */
    mutationFn: (data) => {
      const { _isDuplicate, ...cleanData } = data;
      return criarLote(cleanData, { empresaId: empresaSelecionadaId });
    },
    // D-PROD-551: daqui em diante a entrada JÁ EXISTE no servidor. Erro de anexo ou da releitura não pode
    // cair no onError: o formulário ficaria como novo e o próximo salvar criaria outra entrada (cabeças em dobro).
    onSuccess: async (created) => {
      let anexoFalhou = false;
      if (pendingAttachments.length && created?.id) {
        try {
          await persistirAnexosPendentes({
            entityName: "Lote",
            recordId: created.id,
            pendentes: pendingAttachments,
          });
        } catch {
          anexoFalhou = true;
        }
      }
      // Os pendentes saem de qualquer jeito: o registro agora existe e os anexos se refazem pelo "Anexos" dele.
      setPendingAttachments([]);
      try {
        await invalidateLotesComMapa();
      } catch {
        // A releitura falhou; a entrada está salva e a lista se atualiza na próxima leitura.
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
      if (anexoFalhou) {
        notifyWarning(t("common.atencao", "Atenção"), t("livestock.entradaSalvaMasOAnexoNaoFoi", "Entrada salva, mas o anexo não foi enviado. Envie de novo pelo Anexos da entrada."));
        return;
      }
      notifySuccess(t("common.sucesso", "Sucesso"), t("livestock.entradaDeAnimaisCadastrada", "Entrada de animais cadastrada"));
    },
    onError: (err) => {
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("livestock.naoFoiPossivelSalvarAEntradaDe", "Não foi possível salvar a entrada de animais.")));
    },
  });

  const updateMutation = useMutation({
    /**
     * R1-R2: entrada elegível → tudo o que mudou vai num ÚNICO comando de
     * correção (o servidor grava ledger, lote e auditoria na mesma transação).
     * Fora disso, a edição segue pelo PATCH, só com o que mudou. Recusa → nada
     * é enviado além e o formulário fica como está.
     * D-PROD-881: mudou só um campo criado (`doStudio`), vai só ele: é o que a entrada com movimentação aceita.
     * @param {{ id: string, data: Record<string, any>, oldData?: Record<string, any>, correcao?: {campos: Record<string, unknown>, motivo: string}, doStudio?: { extras?: Record<string, any>, extras_versao?: number } }} vars
     */
    mutationFn: async ({ id, data, oldData, correcao, doStudio }) => {
      const base = oldData ?? {};
      // R1-R2: correção da entrada = UMA requisição (comando atômico no servidor),
      // com operacionais e administrativos juntos. Nunca seguida de PATCH.
      if (correcao) {
        const r = /** @type {any} */ (await corrigirEntradaDoLote(id, { ...correcao, ...doStudio, updatedDate: base.updated_date }));
        return r?.lote ?? base;
      }
      const patch = somenteCamposAlterados(base, data);
      if (!Object.keys(patch).length) {
        return doStudio?.extras ? gravarCamposCriadosDoLote(id, { extras: doStudio.extras, extras_versao: doStudio.extras_versao }, base.updated_date) : base;
      }
      return atualizarLote(id, { ...patch, ...doStudio, campos_personalizados: data.campos_personalizados || base.campos_personalizados || {} }, { registroAnterior: base });
    },
    onSuccess: async (updated, { id, data, correcao }) => {
      await queryClient.invalidateQueries({ queryKey: ["lote-correcao-entrada"] });
      await invalidateLotesComMapa();
      const merged = {
        ...(controller.editingItem?.id === id ? controller.editingItem : {}),
        id,
        ...data,
        ...(updated && typeof updated === "object" ? updated : {}),
      };
      controller.setEditingItem(merged);
      controller.setIsEditing(false);
      notifySuccess(t("common.sucesso", "Sucesso"), correcao ? t("livestock.entradaDeAnimaisCorrigida", "Entrada de animais corrigida") : t("livestock.entradaDeAnimaisAtualizada", "Entrada de animais atualizada"));
    },
    // Recusa: o formulário continua aberto em edição, com o que foi digitado.
    onError: (err) => {
      queryClient.invalidateQueries({ queryKey: ["lote-correcao-entrada"] });
      const corpo = /** @type {any} */ (err)?.cause;
      if (corpo?.code === "LOTE_CORRECAO_ENTRADA_BLOQUEADA") {
        notifyWarning(t("livestock.correcaoRecusada", "Correção recusada"), t("livestock.aEntradaNaoPodeSerCorrigida", "A entrada não pode ser corrigida: {{motivo}}.", { motivo: mensagemDoMotivoCorrecao(corpo?.details?.motivo) }));
        return;
      }
      if (corpo?.code === "REGISTRO_VERSAO_CONFLITO") {
        // D-PROD-316: outra pessoa alterou o lote depois que ele foi aberto: a mensagem diz quem e
        // quando, e a lista é relida para o próximo "abrir" já vir com o que está no servidor.
        invalidateLotesComMapa();
        notifyWarning(t("livestock.entradaAlteradaPorOutraPessoa", "Entrada alterada por outra pessoa"), getApiErrorMessage(err, t("livestock.aEntradaFoiAlteradaDepoisQueVoce", "A entrada foi alterada depois que você a abriu. Abra de novo e refaça a alteração.")));
        return;
      }
      if (corpo?.code === "LOTE_ESTADO_CONFLITO") {
        notifyWarning(t("livestock.entradaAlterada", "Entrada alterada"), t("livestock.aEntradaMudouDesdeQueFoiAberta", "A entrada mudou desde que foi aberta. Recarregue o registro e refaça a correção."));
        return;
      }
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("livestock.naoFoiPossivelAtualizarAEntradaDe", "Não foi possível atualizar a entrada de animais.")));
    },
  });

  const deleteMutation = useMutation({
    /** @param {string[]} ids */
    mutationFn: (ids) => excluirLotes(ids, { lotes: controller.allItems }),
    onSuccess: async ({ excluidos, bloqueados }) => {
      if (excluidos.length) {
        await invalidateLotesComMapa();
      }
      // Falhas continuam selecionadas (resultado por item); só o que saiu deixa a seleção.
      controller.chrome.setSelectedIds(bloqueados.map((b) => b.id));
      if (
        controller.showForm &&
        controller.editingItem?.id &&
        excluidos.some((id) => String(id) === String(controller.editingItem.id))
      ) {
        controller.recordHelpers.closeForm();
      }
      if (excluidos.length) {
        notifyExclusoesEmpilhadas(excluidos.length, { singular: t("livestock.entradaDeAnimaisExcluida", "Entrada de animais excluída") });
      }
      if (bloqueados.length) {
        if (bloqueados.every((b) => b.motivo === "offline")) {
          notifyWarning(t("common.semConexao", "Sem conexão"), t("livestock.exclusaoDeEntradaDeAnimaisSoCom", "Exclusão de entrada de animais só com conexão: nada foi enviado nem guardado para depois."));
          return;
        }
        const soBloqueio = bloqueados.every(
          (b) =>
            b.code === API_ERROR_CODES.LOTE_DELETE_BLOCKED ||
            hasApiErrorCode(b.erro, API_ERROR_CODES.LOTE_DELETE_BLOCKED),
        );
        const motivo = bloqueados.find((b) => b.motivo)?.motivo;
        notifyError(
          t("common.atencao", "Atenção"),
          soBloqueio
            ? bloqueados.length === 1
              ? t("livestock.estaEntradaNaoPodeSerExcluida", "Esta entrada não pôde ser excluída. {{motivo}}", { motivo: mensagemDoMotivoExclusao(motivo) })
              : t("livestock.entradasNaoPuderamSerExcluidas", "{{nBloqueados}} entradas não puderam ser excluídas. {{motivo}}", { nBloqueados: bloqueados.length, motivo: mensagemDoMotivoExclusao(motivo) })
            : t("livestock.algumasEntradasNaoPuderamSerExcluidas", "Algumas entradas não puderam ser excluídas."),
        );
      }
    },
    onError: (err) => {
      controller.setDeleteState({ open: false, ids: [] });
      if (hasApiErrorCode(err, API_ERROR_CODES.LOTE_DELETE_BLOCKED)) return;
      notifyError(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("common.naoFoiPossivelExcluir", "Não foi possível excluir.")));
    },
  });

  submitRef.current = (data) => {
    const editing = /** @type {any} */ (controller.editingItem);
    const { __correcaoEntrada, __camposCriados, ...dados } = /** @type {any} */ (data);
    if (editing?.id && !editing._isDuplicate) {
      // Duplo clique: trava síncrona (o estado da mutação só muda no próximo render).
      if (enviandoEdicaoRef.current) return;
      enviandoEdicaoRef.current = true;
      updateMutation.mutate(
        { id: editing.id, data: dados, oldData: editing, correcao: __correcaoEntrada, doStudio: __camposCriados },
        { onSettled: () => { enviandoEdicaoRef.current = false; } },
      );
      return;
    }
    createMutation.mutate({ ...dados, ...__camposCriados });
  };
  deleteRef.current = (ids) => deleteMutation.mutate(ids);

  const saving = createMutation.isPending || updateMutation.isPending;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        t("livestock.naoFoiPossivelCarregarAsEntradasDe", "Não foi possível carregar as entradas de animais. Verifique sua conexão e tente novamente."),
      ),
    [controller.listaQueryError],
  );

  const editingRecord = /** @type {any} */ (controller.editingItem);
  const attachLabel =
    (editingRecord?.id ? rotuloDoRegistro(editingRecord) : "") ||
    editingRecord?.numero_entrada ||
    (controller.showForm && !editingRecord?.id ? t("livestock.novaEntradaDeAnimais", "Nova entrada de animais") : t("livestock.entradaDeAnimais", "Entrada de animais"));

  const openAttachments = () => {
    if (controller.editingItem?.id) {
      setAttachmentsRecord(controller.editingItem);
    } else {
      setNewRecordAttachmentsOpen(true);
    }
  };

  const recordCode = editingRecord?.numero_entrada ? String(editingRecord.numero_entrada) : undefined;

  const avisarHistorico = useCallback((acao) => {
    notifyWarning(
      t("livestock.entradaComHistorico", "Entrada com histórico"),
      t("livestock.estaEntradaJaTemMovimentacaoManejoOu", "Esta entrada já tem movimentação, manejo ou registro depois dela: não pode ser {{acao}} pelo Cadastro.", { acao }),
    );
  }, []);

  /** Lote que "Editar" abriria (mesma escolha do controller). */
  const loteAlvoDaEdicao = () => {
    if (controller.showForm && controller.editingItem?.id) return controller.editingItem;
    const id = controller.chrome.selectedIds[0];
    if (id) return controller.allItems.find((l) => String(l.id) === String(id)) ?? null;
    return controller.recordNavRows?.[0] ?? null;
  };

  // R1: elegibilidade da correção da entrada — sempre do SERVIDOR, por lote.
  const loteEmEdicaoId = editingRecord?.id && !editingRecord?._isDuplicate ? String(editingRecord.id) : null;
  const correcaoQuery = useQuery({
    queryKey: ["lote-correcao-entrada", loteEmEdicaoId, editingRecord?.updated_date ?? null],
    queryFn: () => consultarCorrecaoEntrada(/** @type {string} */ (loteEmEdicaoId)),
    enabled: Boolean(loteEmEdicaoId),
    retry: false,
    staleTime: 0,
  });
  const correcaoEntrada = !loteEmEdicaoId
    ? null
    : correcaoQuery.isPending
      ? { estado: ESTADOS_CORRECAO.CONSULTANDO }
      : correcaoQuery.isError
        ? { estado: ESTADOS_CORRECAO.ERRO, mensagem: getApiErrorMessage(correcaoQuery.error, "") }
        : /** @type {any} */ (correcaoQuery.data)?.elegivel
          ? { estado: ESTADOS_CORRECAO.ELEGIVEL }
          : { estado: ESTADOS_CORRECAO.BLOQUEADO, mensagem: mensagemDoMotivoCorrecao(/** @type {any} */ (correcaoQuery.data)?.motivo) };

  const editingBloqueado = Boolean(editingRecord?.id && !editingRecord?._isDuplicate && temHistorico(editingRecord));

  const screenController = {
    ...controller,
    saving,
    handleEditSelected: () => {
      const alvo = loteAlvoDaEdicao();
      // D-PROD-881: com campo criado, a edição abre só para ele.
      if (alvo?.id && !mais && temHistorico(alvo)) {
        avisarHistorico("editada");
        return false;
      }
      return controller.handleEditSelected();
    },
    // Excluir (MAIKE-LOTES-R1): não pré-bloqueia por "tem histórico" — histórico
    // só cancelado pode sair do Cadastro. Quem decide é o servidor (a
    // elegibilidade aqui só escolhe o texto; o DELETE revalida tudo).
    handleDeleteSelected: async () => {
      const ids = controller.chrome.selectedIds.map(String);
      if (!ids.length) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        notifyWarning(t("common.semConexao", "Sem conexão"), t("livestock.exclusaoDeEntradaDeAnimaisSoCom", "Exclusão de entrada de animais só com conexão: nada foi enviado nem guardado para depois."));
        return;
      }
      const avaliacoes = await consultarExclusaoDeLotes(ids);
      const bloqueados = avaliacoes.filter((a) => a.tipo === TIPOS_EXCLUSAO.BLOQUEADO);
      if (bloqueados.length === ids.length) {
        notifyWarning(
          t("livestock.entradaNaoPodeSerExcluida", "Entrada não pode ser excluída"),
          ids.length === 1
            ? mensagemDoMotivoExclusao(bloqueados[0].motivo)
            : t("livestock.nenhumaDasEntradasPodeSerExcluida", "Nenhuma das {{nIds}} entradas pode ser excluída. {{motivo}}", { nIds: ids.length, motivo: mensagemDoMotivoExclusao(bloqueados[0].motivo) }),
        );
        return;
      }
      setExclusaoLogica(avaliacoes.some((a) => a.tipo === TIPOS_EXCLUSAO.LOGICA));
      controller.handleDeleteSelected();
    },
  };

  return (
    <>
      <CadastroBase1Screen
        vinculos="Lote"
        registroPorTipo={ENTRADA_DE_ANIMAIS}
        workspaceTitle={t("livestock.entradaDeAnimais", "Entrada de animais")}
        searchPlaceholder={t("livestock.buscarEntradas", "Buscar entradas…")}
        formId={FORMULARIO_LOTE_ID}
        attachDisabledReason=""
        columnsForCardsToolbar={colunas}
        controller={screenController}
        listErrorMessage={listErrorMessage}
        recordCode={recordCode}
        additionalMoreActions={[
          {
            key: "anexos",
            label: t("common.anexos", "Anexos"),
            icon: <Paperclip className="h-4 w-4" aria-hidden />,
            hidden: !controller.showForm,
            whileEditing: true,
            onSelect: openAttachments,
          },
        ]}
        deleteDialog={{
          title: t("common.confirmarExclusao", "Confirmar exclusão"),
          descriptionOne: exclusaoLogica
            ? t("livestock.desejaRealmenteExcluirEstaEntradaDeAnimais2", "Deseja realmente excluir esta entrada de animais? A entrada sairá do Cadastro e dos saldos atuais; movimentos cancelados ficarão preservados para auditoria.")
            : t("livestock.desejaRealmenteExcluirEstaEntradaDeAnimais", "Deseja realmente excluir esta entrada de animais?"),
          descriptionMany: (n) =>
            exclusaoLogica
              ? t("livestock.desejaRealmenteExcluirEntradasSelecionadasAEntrada", "Deseja realmente excluir {{n}} entradas selecionadas? A entrada sairá do Cadastro e dos saldos atuais; movimentos cancelados ficarão preservados para auditoria. Entradas que não puderem sair serão informadas.", { n })
              : t("livestock.desejaRealmenteExcluirEntradasSelecionadasEntradasQue", "Deseja realmente excluir {{n}} entradas selecionadas? Entradas que não puderem sair serão informadas.", { n }),
        }}
        recordForm={
          <FormularioLote
            key={`${controller.editingItem?.id ?? "lote-novo"}-${controller.formEpoch}`}
            variant="embedded"
            visualVariant="base1"
            toolbarActions
            readOnly={!controller.isEditing || editingBloqueado}
            isSubmitting={saving}
            initialData={controller.editingItem}
            isEditing={!!editingRecord?.id && !editingRecord?._isDuplicate}
            onSubmit={controller.handleSubmit}
            onCancel={controller.cancelForm}
            correcaoEntrada={correcaoEntrada}
            mais={mais}
            soMaisCampos={Boolean(mais && controller.isEditing && editingBloqueado)}
          />
        }
        listSlot={colunasProntas ? (
          <TabelaLotes
            mais={mais}
            lotes={controller.visibleRows}
            onEdit={controller.handleEdit}
            isLoading={controller.isLoading}
            showConfigColunas={controller.showConfigColunas}
            setShowConfigColunas={controller.setShowConfigColunas}
            searchTerm={controller.chrome.appliedSearch}
            resetFiltersKey={controller.chrome.resetFiltersKey}
            onSelectionChange={controller.chrome.onSelectionChange}
            onFiltersActiveChange={controller.chrome.setFiltersActive}
            viewMode={controller.chrome.viewMode === "cards" ? "cards" : "table"}
            cardFields={controller.cardsPrefs.cardFields}
            cardsPerRow={controller.cardsPrefs.cardsPerRow}
            configureColumnsAnchorRef={controller.configureColumnsAnchorRef}
            filtroExterno={filtroParaLista}
            onFiltroExternoAplicado={aoAplicarFiltroDoAssistente}
          />
        ) : null}
      />

      <RegistroAnexosDialog
        open={!!attachmentsRecord?.id || newRecordAttachmentsOpen}
        onOpenChange={(open) => {
          if (!open) {
            setAttachmentsRecord(null);
            setNewRecordAttachmentsOpen(false);
          }
        }}
        entityName="Lote"
        recordId={attachmentsRecord?.id}
        title={attachLabel}
        pendingAnexos={pendingAttachments}
        onPendingChange={setPendingAttachments}
      />
    </>
  );
}
