import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  alterarSituacaoNatureza,
  atualizarNatureza,
  criarNatureza,
  inativarNaturezas,
  listarNaturezasPagina,
} from "@/services/naturezaFinanceiraService";
import { notifyError, notifyInfo, notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { confirmar } from "@/lib/maikeConfirmar";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import TabelaNaturezas, {
  NATUREZAS_CAMPOS_CARD,
  NATUREZAS_COLUNAS,
  NATUREZAS_STORAGE_KEY,
  getNaturezaFieldValue,
} from "@/components/gestao/TabelaNaturezas";
import FormularioNatureza, { FORMULARIO_NATUREZA_ID } from "@/components/gestao/FormularioNatureza";
import { AvisoGestao, ativoDoFiltro, filtroSituacaoDaTela } from "@/components/gestao/GestaoFormParts";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { useAcoesTelaGestao, useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { TELAS_GESTAO } from "@/lib/gestaoPermissions";
import { ehNaoEncontradoGestao, mensagemErroGestao } from "@/lib/gestaoErros";
import { t } from "@/lib/i18n";
import AreaPermissaoExplicita from "@/components/common/PermissaoExplicita";

const QUERY_RAIZ = "naturezas-financeiras-gestao";

/**
 * Naturezas Financeiras gerenciais (D-PROD-153) — catálogo RECEITA/DESPESA com
 * hierarquia opcional, por empresa. Sem exclusão física: "Excluir" = inativar,
 * com confirmação. Online só. Mesmas salvaguardas da P1 (empresa real, resposta
 * atrasada de outra empresa não mexe no registro aberto, permissão explícita).
 */
export default function NaturezasFinanceirasTela() {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaRealSelecionadaId();
  const acoes = useAcoesTelaGestao(TELAS_GESTAO.NATUREZAS_FINANCEIRAS);
  const [situacao, setSituacao] = useState("ativos");
  const [tipoFiltro, setTipoFiltro] = useState("DESPESA");
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));
  const podeGravar = Boolean(empresaId);

  const fetchPage = useCallback(
    ({ limit, cursor, q }) =>
      listarNaturezasPagina(empresaId, {
        limit,
        cursor,
        q: q || undefined,
        ativo: ativoDoFiltro(situacao),
        tipo: tipoFiltro === "TODOS" ? undefined : tipoFiltro,
      }),
    [empresaId, situacao, tipoFiltro],
  );

  const controller = useCadastroBase1Controller({
    storageKey: NATUREZAS_STORAGE_KEY,
    columnIds: NATUREZAS_CAMPOS_CARD,
    listEnabled: Boolean(empresaId) && acoes.ver,
    queryKey: [QUERY_RAIZ, "page", empresaId, tipoFiltro, situacao],
    fetchPage,
    duplicateLabelField: "nome",
    searchPlaceholder: t("finance.buscarNaturezas", "Buscar naturezas…"),
    exportFileName: "naturezas-financeiras.csv",
    exportColumns: NATUREZAS_COLUNAS,
    getExportFieldValue: getNaturezaFieldValue,
    getRecordTitle: (item) => (item?.id ? item.nome || t("finance.naturezaFinanceira", "Natureza financeira") : t("inventory.novaNaturezaFinanceira", "Nova natureza financeira")),
    // Rascunho de "Duplicar" herda `numero` do original: código só de registro gravado (R1).
    getRecordCode: (item) => (item?.id && item?.numero != null ? String(item.numero) : undefined),
    getSearchHaystack: (n) => [n.nome, n.descricao, n.numero, n.pai_nome, n.caminho].filter((v) => v != null).join(" "),
    mapSearchSuggestion: (n) => ({ id: String(n.id), label: n.nome || t("finance.natureza2", "Natureza"), secondary: n.pai_nome ? t("finance.emPai", "em {{nome}}", { nome: n.pai_nome }) : undefined }),
    matchRowId: (n, id) => String(n.id) === String(id),
    getRowId: (n) => String(n.id),
    findRowById: (rows, id) => rows.find((n) => String(n.id) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: (ids) => deleteRef.current(ids),
  });

  // Troca de empresa: nada da empresa anterior continua na tela.
  const empresaAnterior = useRef(empresaId);
  const { closeForm } = controller;
  useEffect(() => {
    if (empresaAnterior.current === empresaId) return;
    empresaAnterior.current = empresaId;
    closeForm();
  }, [empresaId, closeForm]);
  // Resposta de gravação que chega depois de trocar a empresa não mexe no
  // registro aberto da empresa nova — só relê as listas (R2 da P1).
  const empresaAtual = useRef(empresaId);
  empresaAtual.current = empresaId;
  /** @param {{ empresaId?: string|null } | undefined} v */
  const daEmpresaAtual = (v) => Boolean(v) && v.empresaId === empresaAtual.current;
  const avisarEmpresaAnterior = () => notifyInfo(t("common.gravacaoConcluida", "Gravação concluída"), t("finance.aGravacaoFeitaNaEmpresaAnteriorFoi", "A gravação feita na empresa anterior foi concluída."));

  const invalidar = () => {
    queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ] });
    // As opções do campo "Natureza pai" (seletor paginado comum) também mudam com a gravação.
    queryClient.invalidateQueries({ queryKey: ["lancamentos-financeiros-gestao", "opcoes", "naturezas-pais"] });
  };

  const tratarErro = (err, fallback, v) => {
    if (ehNaoEncontradoGestao(err) && daEmpresaAtual(v)) {
      invalidar();
      controller.recordHelpers.closeForm();
    }
    notifyWarning(t("common.atencao", "Atenção"), mensagemErroGestao(err, fallback));
  };

  const mostrarRegistro = (registro) => {
    controller.recordHelpers.recordBeforeNewRef.current = null;
    controller.setEditingItem(registro);
    controller.setIsEditing(false);
    controller.recordHelpers.bumpFormEpoch();
  };

  const createMutation = useMutation({
    /** @param {{ empresaId: string, data: object }} v */
    mutationFn: ({ empresaId: emp, data }) => criarNatureza(emp, data),
    onSuccess: (criado, v) => {
      invalidar();
      if (!daEmpresaAtual(v)) return avisarEmpresaAnterior();
      if (criado && typeof criado === "object" && "id" in criado && criado.id) {
        mostrarRegistro(criado);
        controller.recordHelpers.chrome.onSelectionChange([String(criado.id)]);
      } else {
        controller.recordHelpers.closeForm();
      }
      notifySuccess(t("common.sucesso", "Sucesso"), t("finance.naturezaFinanceiraCriada", "Natureza financeira criada"));
    },
    onError: (err, v) => tratarErro(err, t("finance.naoFoiPossivelSalvarANaturezaFinanceira", "Não foi possível salvar a natureza financeira."), v),
  });

  const updateMutation = useMutation({
    /** @param {{ empresaId: string, original: any, data: object }} vars */
    mutationFn: ({ empresaId: emp, original, data }) => atualizarNatureza(emp, original, data),
    onSuccess: ({ alterado, registro }, v) => {
      if (!daEmpresaAtual(v)) {
        avisarEmpresaAnterior();
        invalidar();
        return;
      }
      if (!alterado) {
        controller.setIsEditing(false);
        notifyInfo(t("finance.semAlteracoes", "Sem alterações"), t("finance.nadaFoiAlterado", "Nada foi alterado."));
        return;
      }
      invalidar();
      mostrarRegistro(registro);
      notifySuccess(t("common.sucesso", "Sucesso"), t("finance.naturezaFinanceiraAtualizada", "Natureza financeira atualizada"));
    },
    onError: (err, v) => tratarErro(err, t("finance.naoFoiPossivelSalvarANaturezaFinanceira", "Não foi possível salvar a natureza financeira."), v),
  });

  const inativarMutation = useMutation({
    /** @param {{ empresaId: string, ids: string[] }} v */
    mutationFn: ({ empresaId: emp, ids }) => inativarNaturezas(emp, ids),
    onSuccess: ({ ok, falhas }, v) => {
      invalidar();
      if (!daEmpresaAtual(v)) return avisarEmpresaAnterior();
      controller.chrome.setSelectedIds([]);
      if (controller.showForm && ok.some((id) => String(id) === String(controller.editingItem?.id))) {
        controller.recordHelpers.closeForm();
      }
      if (ok.length) notifySuccess(t("common.sucesso", "Sucesso"), ok.length === 1 ? t("finance.naturezaFinanceiraInativada", "Natureza financeira inativada") : t("finance.naturezasFinanceirasInativadas", "{{nOk}} naturezas financeiras inativadas", { nOk: ok.length }));
      if (falhas.length) {
        const motivo = mensagemErroGestao(falhas[0].erro, t("finance.naoFoiPossivelInativarANaturezaFinanceira", "Não foi possível inativar a natureza financeira."));
        notifyError(t("common.atencao", "Atenção"), falhas.length === 1 ? motivo : t("finance.naturezasNaoPuderamSerInativadas", "{{nFalhas}} naturezas não puderam ser inativadas. {{motivo}}", { nFalhas: falhas.length, motivo }));
      }
    },
    onError: (err, v) => tratarErro(err, t("finance.naoFoiPossivelInativar", "Não foi possível inativar."), v),
  });

  const reativarMutation = useMutation({
    /** @param {{ empresaId: string, id: string }} v */
    mutationFn: ({ empresaId: emp, id }) => alterarSituacaoNatureza(emp, id, true),
    onSuccess: (registro, v) => {
      invalidar();
      if (!daEmpresaAtual(v)) return avisarEmpresaAnterior();
      if (registro && typeof registro === "object") mostrarRegistro(registro);
      notifySuccess(t("common.sucesso", "Sucesso"), t("finance.naturezaFinanceiraReativada", "Natureza financeira reativada"));
    },
    onError: (err, v) => tratarErro(err, t("finance.naoFoiPossivelReativar", "Não foi possível reativar."), v),
  });

  submitRef.current = async (data) => {
    if (!podeGravar) {
      notifyWarning(t("common.atencao", "Atenção"), t("finance.selecioneUmaEmpresaAntesDeGravar", "Selecione uma empresa antes de gravar."));
      return;
    }
    const original = controller.editingItem;
    if (original?.id) {
      if (!acoes.editar) return;
      if (original.ativo !== false && /** @type {any} */ (data).ativo === false) {
        const ok = await confirmar({
          titulo: t("finance.inativarNaturezaFinanceira", "Inativar natureza financeira"),
          descricao: t("finance.inativarEstaNaturezaFinanceiraElaDeixaDe", "Inativar esta natureza financeira? Ela deixa de ser oferecida para novas escolhas; nada é apagado."),
          textoConfirmar: t("finance.inativar", "Inativar"),
          perigo: true,
        });
        if (!ok) return;
      }
      updateMutation.mutate({ empresaId: /** @type {string} */ (empresaId), original, data });
    } else {
      if (!acoes.criar) return;
      createMutation.mutate({ empresaId: /** @type {string} */ (empresaId), data });
    }
  };
  deleteRef.current = (ids) => {
    if (!podeGravar || !acoes.editar) return;
    inativarMutation.mutate({ empresaId: /** @type {string} */ (empresaId), ids });
  };

  const saving = createMutation.isPending || updateMutation.isPending || inativarMutation.isPending || reativarMutation.isPending;
  const registroAtual = controller.editingItem;
  const podeReativar = acoes.editar && podeGravar && controller.showForm && registroAtual?.id && registroAtual.ativo === false;

  const listErrorMessage = useMemo(
    () => mensagemErroGestao(controller.listaQueryError, t("finance.naoFoiPossivelCarregarAsNaturezasFinanceiras", "Não foi possível carregar as naturezas financeiras. Verifique sua conexão e tente novamente.")),
    [controller.listaQueryError],
  );

  let aviso = null;
  if (!empresaId) {
    aviso = <AvisoGestao testId="gestao-sem-empresa">{t("finance.selecioneUmaEmpresaNoTopoDaTela3", "Selecione uma empresa no topo da tela para ver e gravar naturezas financeiras.")}</AvisoGestao>;
  } else if (!acoes.carregando && !acoes.ver) {
    aviso = <AvisoGestao testId="gestao-sem-permissao">{t("finance.voceNaoTemPermissaoParaVisualizarNaturezas", "Você não tem permissão para visualizar Naturezas Financeiras.")}</AvisoGestao>;
  }

  // Filtros da consulta como pílulas na faixa do motor, não na barra (D-PROD-172).
  const filtrosDaTela = [
    {
      id: "tipo",
      rotulo: t("finance.tipo", "Tipo"),
      nome: t("finance.filtrarPorTipo", "Filtrar por tipo"),
      opcoes: [
        { value: "DESPESA", label: t("finance.despesa", "Despesa") },
        { value: "RECEITA", label: t("finance.receita", "Receita") },
        { value: "TODOS", label: t("common.todos", "Todos") },
      ],
      valor: tipoFiltro,
      padrao: "DESPESA",
      onChange: setTipoFiltro,
      coluna: "tipo",
    },
    filtroSituacaoDaTela(situacao, setSituacao),
  ];

  return (
    // A visibilidade dos botões já segue a regra EXATA do servidor (editar OU
    // salvar; novo OU salvar) — a heurística de texto do Layout não se aplica.
    <AreaPermissaoExplicita>
      <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        permissaoExplicita
        vinculos="NaturezaFinanceira"
        workspaceTitle={t("finance.naturezasFinanceiras", "Naturezas Financeiras")}
        searchPlaceholder={t("finance.buscarNaturezas", "Buscar naturezas…")}
        formId={FORMULARIO_NATUREZA_ID}
        columnsForCardsToolbar={NATUREZAS_COLUNAS}
        controller={{ ...controller, saving }}
        listErrorMessage={listErrorMessage}
        recordCode={registroAtual?.id && registroAtual?.numero != null ? String(registroAtual.numero) : undefined}
        listBanner={aviso}
        showCreate={podeGravar && acoes.criar}
        showDuplicate={podeGravar && acoes.criar}
        showEdit={podeGravar && acoes.editar}
        showDelete={podeGravar && acoes.editar}
        additionalMoreActions={
          podeReativar
            ? [{ key: "reativar", label: t("finance.reativarNaturezaFinanceira", "Reativar natureza financeira"), onSelect: () => reativarMutation.mutate({ empresaId: /** @type {string} */ (empresaId), id: String(registroAtual.id) }) }]
            : null
        }
        deleteDialog={{
          title: t("finance.inativarNaturezaFinanceira", "Inativar natureza financeira"),
          confirmText: t("finance.inativar", "Inativar"),
          descriptionOne: t("finance.inativarEstaNaturezaFinanceiraNadaEApagado", "Inativar esta natureza financeira? Nada é apagado; ela pode ser reativada. Naturezas com filhas ativas não podem ser inativadas."),
          descriptionMany: (n) => t("finance.inativarNaturezasFinanceirasNadaEApagadoElas", "Inativar {{n}} naturezas financeiras? Nada é apagado; elas podem ser reativadas.", { n }),
        }}
        recordForm={
          <FormularioNatureza
            key={`${registroAtual?.id ?? "natureza-nova"}-${controller.formEpoch}`}
            empresaId={empresaId}
            readOnly={!controller.isEditing}
            initialData={registroAtual}
            onSubmit={controller.handleSubmit}
          />
        }
        listSlot={
          <TabelaNaturezas
            rows={controller.visibleRows}
            onEdit={controller.handleEdit}
            isLoading={controller.isLoading}
            emptyText={empresaId ? t("finance.nenhumaNaturezaFinanceiraEncontrada", "Nenhuma natureza financeira encontrada") : t("finance.selecioneUmaEmpresa", "Selecione uma empresa")}
            showConfigColunas={controller.showConfigColunas}
            setShowConfigColunas={controller.setShowConfigColunas}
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
      </FiltrosDaTelaContext.Provider>
    </AreaPermissaoExplicita>
  );
}
