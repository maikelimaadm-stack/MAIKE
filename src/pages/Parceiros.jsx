import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  alterarSituacaoParceiro,
  atualizarParceiro,
  criarParceiro,
  inativarParceiros,
  listarParceirosPagina,
} from "@/services/parceiroService";
import { notifyError, notifyInfo, notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { confirmar } from "@/lib/maikeConfirmar";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import TabelaParceiros, {
  PARCEIROS_COLUNAS,
  PARCEIROS_CAMPOS_CARD,
  PARCEIROS_STORAGE_KEY,
  getParceiroFieldValue,
} from "@/components/gestao/TabelaParceiros";
import FormularioParceiro, { FORMULARIO_PARCEIRO_ID } from "@/components/gestao/FormularioParceiro";
import { AvisoGestao, ativoDoFiltro, filtroSituacaoDaTela } from "@/components/gestao/GestaoFormParts";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { useAcoesTelaGestao, useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { TELAS_GESTAO } from "@/lib/gestaoPermissions";
import { ehNaoEncontradoGestao, mensagemErroGestao } from "@/lib/gestaoErros";
import { useDiaCivil } from "@/hooks/useDiaCivil";
import { useCadastroComMaisCampos } from "@/hooks/useMaisCampos";
import { criarSemDuplicar } from "@/lib/offline/tentativaDeCriacao";
import { useTentativaDeCriacao } from "@/hooks/useTentativaDeCriacao";
import { listEmpresas } from "@/services/empresaService";
import { t } from "@/lib/i18n";
import AreaPermissaoExplicita from "@/components/common/PermissaoExplicita";

const QUERY_RAIZ = "parceiros-gestao";

/**
 * Parceiros (D-PROD-146) — pessoa física/jurídica com papéis múltiplos, sobre o
 * cadastro de Fornecedor do servidor (mesmo id e número). Sem exclusão física:
 * "Excluir" = inativar, com confirmação. Online só.
 */
export default function Parceiros() {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaRealSelecionadaId();
  const acoes = useAcoesTelaGestao(TELAS_GESTAO.PARCEIROS);
  const [situacao, setSituacao] = useState("ativos");
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));

  // D-PROD-567: hoje da fazenda (mesma lista e mesmo dia do mapa), limite da data de nascimento.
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
  const podeGravar = Boolean(empresaId);
  // D-PROD-774: os campos que a pessoa criou no MAK Studio entram na ficha, na tabela, nos filtros e na exportação.
  const { pronto: colunasProntas, mais, colunas, valor: valorDaColuna } = useCadastroComMaisCampos("parceiro", PARCEIROS_COLUNAS, getParceiroFieldValue);

  const fetchPage = useCallback(
    ({ limit, cursor, q }) =>
      listarParceirosPagina(empresaId, { limit, cursor, q: q || undefined, ativo: ativoDoFiltro(situacao) }),
    [empresaId, situacao],
  );

  const controller = useCadastroBase1Controller({
    storageKey: PARCEIROS_STORAGE_KEY,
    columnIds: PARCEIROS_CAMPOS_CARD,
    listEnabled: Boolean(empresaId) && acoes.ver,
    queryKey: [QUERY_RAIZ, "page", empresaId, situacao],
    fetchPage,
    duplicateLabelField: "nome",
    searchPlaceholder: t("finance.buscarParceiros", "Buscar parceiros…"),
    exportFileName: "parceiros.csv",
    exportColumns: colunas,
    getExportFieldValue: valorDaColuna,
    getRecordTitle: (item) => (item?.id ? item.nome || t("finance.parceiro", "Parceiro") : t("inventory.novoParceiro", "Novo parceiro")),
    getRecordCode: (item) => (item?.numero_cadastro ? String(item.numero_cadastro) : undefined),
    getSearchHaystack: (p) => [p.nome, p.razao_social, p.numero_cadastro, p.cpf, p.cnpj, p.cidade].filter(Boolean).join(" "),
    mapSearchSuggestion: (p) => ({
      id: String(p.id),
      label: p.nome || t("finance.parceiro", "Parceiro"),
      secondary: p.numero_cadastro ? `Nº ${p.numero_cadastro}` : undefined,
    }),
    matchRowId: (p, id) => String(p.id) === String(id),
    getRowId: (p) => String(p.id),
    findRowById: (rows, id) => rows.find((p) => String(p.id) === String(id)),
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
  // R2 (revisão): resposta de gravação que chega depois de trocar a empresa não
  // mexe no registro aberto da empresa nova — só relê as listas.
  const empresaAtual = useRef(empresaId);
  empresaAtual.current = empresaId;
  /** @param {{ empresaId?: string|null } | undefined} v */
  const daEmpresaAtual = (v) => Boolean(v) && v.empresaId === empresaAtual.current;
  const avisarEmpresaAnterior = () => notifyInfo(t("common.gravacaoConcluida", "Gravação concluída"), t("finance.aGravacaoFeitaNaEmpresaAnteriorFoi", "A gravação feita na empresa anterior foi concluída."));

  const tratarErro = (err, fallback, v) => {
    if (ehNaoEncontradoGestao(err) && daEmpresaAtual(v)) {
      queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ] });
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

  const tentativa = useTentativaDeCriacao(controller.formEpoch);
  const createMutation = useMutation({
    /** @param {{ empresaId: string, data: object, tentativa: import("@/lib/offline/tentativaDeCriacao").TentativaDeCriacao }} v */
    mutationFn: ({ empresaId: emp, data, tentativa }) =>
      criarSemDuplicar(tentativa, data, (id) => criarParceiro(emp, data, id), async (criado, mudou) => (await atualizarParceiro(emp, criado, mudou)).registro),
    onSuccess: (criado, v) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ] });
      if (!daEmpresaAtual(v)) return avisarEmpresaAnterior();
      if (criado && typeof criado === "object" && "id" in criado && criado.id) {
        mostrarRegistro(criado);
        controller.recordHelpers.chrome.onSelectionChange([String(criado.id)]);
      } else {
        controller.recordHelpers.closeForm();
      }
      notifySuccess(t("common.sucesso", "Sucesso"), t("finance.parceiroCriado", "Parceiro criado"));
    },
    onError: (err, v) => tratarErro(err, t("finance.naoFoiPossivelSalvarOParceiro", "Não foi possível salvar o parceiro."), v),
  });

  const updateMutation = useMutation({
    /** @param {{ empresaId: string, original: any, data: object }} vars */
    mutationFn: ({ empresaId: emp, original, data }) => atualizarParceiro(emp, original, data),
    onSuccess: ({ alterado, registro }, v) => {
      if (!daEmpresaAtual(v)) {
        avisarEmpresaAnterior();
        queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ] });
        return;
      }
      if (!alterado) {
        controller.setIsEditing(false);
        notifyInfo(t("finance.semAlteracoes", "Sem alterações"), t("finance.nadaFoiAlterado", "Nada foi alterado."));
        return;
      }
      queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ] });
      mostrarRegistro(registro);
      notifySuccess(t("common.sucesso", "Sucesso"), t("finance.parceiroAtualizado", "Parceiro atualizado"));
    },
    onError: (err, v) => tratarErro(err, t("finance.naoFoiPossivelSalvarOParceiro", "Não foi possível salvar o parceiro."), v),
  });

  const inativarMutation = useMutation({
    /** @param {{ empresaId: string, ids: string[] }} v */
    mutationFn: ({ empresaId: emp, ids }) => inativarParceiros(emp, ids),
    onSuccess: ({ ok, falhas }, v) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ] });
      if (!daEmpresaAtual(v)) return avisarEmpresaAnterior();
      controller.chrome.setSelectedIds([]);
      if (controller.showForm && ok.some((id) => String(id) === String(controller.editingItem?.id))) {
        controller.recordHelpers.closeForm();
      }
      if (ok.length) notifySuccess(t("common.sucesso", "Sucesso"), ok.length === 1 ? t("finance.parceiroInativado", "Parceiro inativado") : t("finance.parceirosInativados", "{{nOk}} parceiros inativados", { nOk: ok.length }));
      if (falhas.length) {
        notifyError(t("common.atencao", "Atenção"), falhas.length === 1 ? mensagemErroGestao(falhas[0].erro, t("finance.naoFoiPossivelInativarOParceiro", "Não foi possível inativar o parceiro.")) : t("finance.parceirosNaoPuderamSerInativados", "{{n}} parceiros não puderam ser inativados. {{motivo}}", { n: falhas.length, motivo: mensagemErroGestao(falhas[0].erro, "") }).trim());
      }
    },
    onError: (err, v) => tratarErro(err, t("finance.naoFoiPossivelInativar", "Não foi possível inativar."), v),
  });

  const reativarMutation = useMutation({
    /** @param {{ empresaId: string, id: string }} v */
    mutationFn: ({ empresaId: emp, id }) => alterarSituacaoParceiro(emp, id, true),
    onSuccess: (registro, v) => {
      queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ] });
      if (!daEmpresaAtual(v)) return avisarEmpresaAnterior();
      if (registro && typeof registro === "object") mostrarRegistro(registro);
      notifySuccess(t("common.sucesso", "Sucesso"), t("finance.parceiroReativado", "Parceiro reativado"));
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
          titulo: t("finance.inativarParceiro", "Inativar parceiro"),
          descricao: t("finance.inativarEsteParceiroEleDeixaDeSer", "Inativar este parceiro? Ele deixa de ser oferecido para novos vínculos; o histórico continua."),
          textoConfirmar: t("finance.inativar", "Inativar"),
          perigo: true,
        });
        if (!ok) return;
      }
      updateMutation.mutate({ empresaId: /** @type {string} */ (empresaId), original, data });
    } else {
      if (!acoes.criar) return;
      createMutation.mutate({ empresaId: /** @type {string} */ (empresaId), data, tentativa });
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
    () => mensagemErroGestao(controller.listaQueryError, t("finance.naoFoiPossivelCarregarOsParceirosVerifique", "Não foi possível carregar os parceiros. Verifique sua conexão e tente novamente.")),
    [controller.listaQueryError],
  );

  let aviso = null;
  if (!empresaId) {
    aviso = (
      <AvisoGestao testId="gestao-sem-empresa">
        {t("finance.selecioneUmaEmpresaNoTopoDaTela4", "Selecione uma empresa no topo da tela para ver e gravar parceiros.")}
      </AvisoGestao>
    );
  } else if (!acoes.carregando && !acoes.ver) {
    aviso = <AvisoGestao testId="gestao-sem-permissao">{t("finance.voceNaoTemPermissaoParaVisualizarParceiros", "Você não tem permissão para visualizar Parceiros.")}</AvisoGestao>;
  }

  const filtrosDaTela = [filtroSituacaoDaTela(situacao, setSituacao)];

  return (
    // A visibilidade dos botões já segue a regra EXATA do servidor (editar OU
    // salvar; novo OU salvar) — a heurística de texto do Layout não se aplica.
    <AreaPermissaoExplicita>
      <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        permissaoExplicita
        vinculos="Fornecedor"
        workspaceTitle={t("finance.parceiros", "Parceiros")}
        searchPlaceholder={t("finance.buscarParceiros", "Buscar parceiros…")}
        formId={FORMULARIO_PARCEIRO_ID}
        columnsForCardsToolbar={colunas}
        controller={{ ...controller, saving }}
        listErrorMessage={listErrorMessage}
        recordCode={registroAtual?.numero_cadastro ? String(registroAtual.numero_cadastro) : undefined}
        listBanner={aviso}
        showCreate={podeGravar && acoes.criar}
        showDuplicate={podeGravar && acoes.criar}
        showEdit={podeGravar && acoes.editar}
        showDelete={podeGravar && acoes.editar}
        additionalMoreActions={
          podeReativar
            ? [{ key: "reativar", label: t("finance.reativarParceiro", "Reativar parceiro"), onSelect: () => reativarMutation.mutate({ empresaId: /** @type {string} */ (empresaId), id: String(registroAtual.id) }) }]
            : null
        }
        deleteDialog={{
          title: t("finance.inativarParceiro", "Inativar parceiro"),
          confirmText: t("finance.inativar", "Inativar"),
          descriptionOne: t("finance.inativarEsteParceiroNadaEApagadoEle", "Inativar este parceiro? Nada é apagado: ele sai das novas escolhas e pode ser reativado."),
          descriptionMany: (n) => t("finance.inativarParceirosNadaEApagadoElesSaem", "Inativar {{n}} parceiros? Nada é apagado: eles saem das novas escolhas e podem ser reativados.", { n }),
        }}
        recordForm={
          <FormularioParceiro
            key={`${registroAtual?.id ?? "parceiro-novo"}-${controller.formEpoch}`}
            variant="embedded"
            readOnly={!controller.isEditing}
            initialData={registroAtual}
            onSubmit={controller.handleSubmit}
            hoje={hoje}
            mais={mais}
          />
        }
        listSlot={colunasProntas ? (
          <TabelaParceiros
            mais={mais}
            rows={controller.visibleRows}
            onEdit={controller.handleEdit}
            isLoading={controller.isLoading}
            emptyText={empresaId ? t("finance.nenhumParceiroEncontrado", "Nenhum parceiro encontrado") : t("finance.selecioneUmaEmpresa", "Selecione uma empresa")}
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
        ) : null}
      />
      </FiltrosDaTelaContext.Provider>
    </AreaPermissaoExplicita>
  );
}
