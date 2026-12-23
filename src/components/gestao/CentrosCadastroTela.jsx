import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  alterarSituacaoCentro,
  atualizarCentro,
  caminhoDe,
  criarCentro,
  inativarCentros,
  listarCentrosPagina,
  listarOpcoesPai,
} from "@/services/centroService";
import { notifyError, notifyInfo, notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { confirmar } from "@/lib/maikeConfirmar";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import TabelaCentros, { CENTROS_CAMPOS_CARD, CENTROS_COLUNAS, getCentroFieldValue } from "@/components/gestao/TabelaCentros";
import FormularioCentro from "@/components/gestao/FormularioCentro";
import { VinculosCentroCusto, VinculosCentroResultado } from "@/components/gestao/VinculosCentros";
import { AvisoGestao, ativoDoFiltro, filtroSituacaoDaTela } from "@/components/gestao/GestaoFormParts";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { useAcoesTelaGestao, useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { TELAS_GESTAO } from "@/lib/gestaoPermissions";
import { ehNaoEncontradoGestao, mensagemErroGestao } from "@/lib/gestaoErros";
import { t, tn } from "@/lib/i18n";
import AreaPermissaoExplicita from "@/components/common/PermissaoExplicita";

/** Configuração de cada tela (mesma forma, rótulos e chaves próprios). */
export const CONFIG_CENTROS = Object.freeze({
  custo: Object.freeze({
    tipo: /** @type {'custo'} */ ("custo"),
    tela: TELAS_GESTAO.CENTROS_CUSTO,
    entidade: "CentroCusto",
    get titulo() { return t("finance.centrosDeCusto", "Centros de Custo"); },
    get rotulo() { return t("finance.centroDeCusto2", "centro de custo"); },
    get plural() { return t("finance.centrosDeCustoMinusculo", "centros de custo"); },
    storageKey: "colunas_centros_custo_v2",
    droppableId: "colunas-centros-custo",
    formId: "formulario-centro-custo-base1",
    exportFileName: "centros-custo.csv",
  }),
  resultado: Object.freeze({
    tipo: /** @type {'resultado'} */ ("resultado"),
    tela: TELAS_GESTAO.CENTROS_RESULTADO,
    entidade: "CentroResultado",
    get titulo() { return t("finance.centrosDeResultado", "Centros de Resultado"); },
    get rotulo() { return t("finance.centroDeResultado2", "centro de resultado"); },
    get plural() { return t("finance.centrosDeResultadoMinusculo", "centros de resultado"); },
    storageKey: "colunas_centros_resultado_v2",
    droppableId: "colunas-centros-resultado",
    formId: "formulario-centro-resultado-base1",
    exportFileName: "centros-resultado.csv",
  }),
});

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Tela Motor Base1 de Centros (D-PROD-146): lista com hierarquia (caminho e
 * pai), busca, filtro de situação; formulário com pai; inativar com
 * confirmação (sem exclusão física). No Centro de Custo, vínculo N:N com
 * Centros de Resultado; no Centro de Resultado, o vínculo é só leitura.
 *
 * @param {{ tipo: 'custo'|'resultado' }} props
 */
export default function CentrosCadastroTela({ tipo }) {
  const cfg = CONFIG_CENTROS[tipo];
  const queryRaiz = `centros-${tipo}-gestao`;
  const queryClient = useQueryClient();
  const empresaId = useEmpresaRealSelecionadaId();
  const acoes = useAcoesTelaGestao(cfg.tela);
  const [situacao, setSituacao] = useState("ativos");
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));
  const podeGravar = Boolean(empresaId);

  const fetchPage = useCallback(
    ({ limit, cursor, q }) => listarCentrosPagina(tipo, empresaId, { limit, cursor, q: q || undefined, ativo: ativoDoFiltro(situacao) }),
    [tipo, empresaId, situacao],
  );

  const controller = useCadastroBase1Controller({
    storageKey: cfg.storageKey,
    columnIds: CENTROS_CAMPOS_CARD,
    listEnabled: Boolean(empresaId) && acoes.ver,
    queryKey: [queryRaiz, "page", empresaId, situacao],
    fetchPage,
    duplicateLabelField: "nome",
    searchPlaceholder: t("finance.buscar3", "Buscar {{plural}}…", { plural: cfg.plural }),
    exportFileName: cfg.exportFileName,
    exportColumns: CENTROS_COLUNAS,
    getExportFieldValue: getCentroFieldValue,
    getRecordTitle: (item) => (item?.id ? item.nome || capital(cfg.rotulo) : t("finance.novoRotulo", "Novo {{rotulo}}", { rotulo: cfg.rotulo })),
    getRecordCode: (item) => (item?.numero != null ? String(item.numero) : undefined),
    getSearchHaystack: (c) => [c.nome, c.descricao, c.numero, c.pai_nome].filter((v) => v != null).join(" "),
    mapSearchSuggestion: (c) => ({ id: String(c.id), label: c.nome || capital(cfg.rotulo), secondary: c.pai_nome ? t("finance.emPai", "em {{nome}}", { nome: c.pai_nome }) : undefined }),
    matchRowId: (c, id) => String(c.id) === String(id),
    getRowId: (c) => String(c.id),
    findRowById: (rows, id) => rows.find((c) => String(c.id) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: (ids) => deleteRef.current(ids),
  });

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

  const registroAtual = controller.editingItem;
  const proprioId = registroAtual?.id ?? null;
  const editandoForm = controller.showForm && controller.isEditing;

  const opcoesPai = useQuery({
    queryKey: ["centros-gestao", tipo, "pais", empresaId, proprioId],
    queryFn: () => listarOpcoesPai(tipo, empresaId, proprioId),
    enabled: Boolean(empresaId) && editandoForm,
  });

  const rowsComCaminho = useMemo(() => {
    const porId = new Map(controller.lista.items.map((c) => [c.id, c]));
    return controller.visibleRows.map((c) => ({ ...c, caminho: caminhoDe(c, porId) }));
  }, [controller.visibleRows, controller.lista.items]);

  const invalidar = () => {
    queryClient.invalidateQueries({ queryKey: [queryRaiz] });
    queryClient.invalidateQueries({ queryKey: ["centros-gestao"] });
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
    mutationFn: ({ empresaId: emp, data }) => criarCentro(tipo, emp, data),
    onSuccess: (criado, v) => {
      invalidar();
      if (!daEmpresaAtual(v)) return avisarEmpresaAnterior();
      if (criado && typeof criado === "object" && "id" in criado && criado.id) {
        mostrarRegistro(criado);
        controller.recordHelpers.chrome.onSelectionChange([String(criado.id)]);
      } else {
        controller.recordHelpers.closeForm();
      }
      notifySuccess(t("common.sucesso", "Sucesso"), t("finance.criado", "{{rotulo}} criado", { rotulo: capital(cfg.rotulo) }));
    },
    onError: (err, v) => tratarErro(err, t("finance.naoFoiPossivelSalvarO", "Não foi possível salvar o {{rotulo}}.", { rotulo: cfg.rotulo }), v),
  });

  const updateMutation = useMutation({
    /** @param {{ empresaId: string, original: any, data: object }} vars */
    mutationFn: ({ empresaId: emp, original, data }) => atualizarCentro(tipo, emp, original, data),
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
      notifySuccess(t("common.sucesso", "Sucesso"), t("finance.atualizado", "{{rotulo}} atualizado", { rotulo: capital(cfg.rotulo) }));
    },
    onError: (err, v) => tratarErro(err, t("finance.naoFoiPossivelSalvarO", "Não foi possível salvar o {{rotulo}}.", { rotulo: cfg.rotulo }), v),
  });

  const inativarMutation = useMutation({
    /** @param {{ empresaId: string, ids: string[] }} v */
    mutationFn: ({ empresaId: emp, ids }) => inativarCentros(tipo, emp, ids),
    onSuccess: ({ ok, falhas }, v) => {
      invalidar();
      if (!daEmpresaAtual(v)) return avisarEmpresaAnterior();
      controller.chrome.setSelectedIds([]);
      if (controller.showForm && ok.some((id) => String(id) === String(controller.editingItem?.id))) {
        controller.recordHelpers.closeForm();
      }
      if (ok.length) notifySuccess(t("common.sucesso", "Sucesso"), ok.length === 1 ? t("finance.inativado", "{{rotulo}} inativado", { rotulo: capital(cfg.rotulo) }) : t("finance.inativados", "{{nOk}} {{plural}} inativados", { nOk: ok.length, plural: cfg.plural }));
      if (falhas.length) {
        const motivo = mensagemErroGestao(falhas[0].erro, t("finance.naoFoiPossivelInativarO", "Não foi possível inativar o {{rotulo}}.", { rotulo: cfg.rotulo }));
        notifyError(t("common.atencao", "Atenção"), falhas.length === 1 ? motivo : t("finance.naoPuderamSerInativados", "{{nFalhas}} {{plural}} não puderam ser inativados. {{motivo}}", { nFalhas: falhas.length, plural: cfg.plural, motivo }));
      }
    },
    onError: (err, v) => tratarErro(err, t("finance.naoFoiPossivelInativar", "Não foi possível inativar."), v),
  });

  const reativarMutation = useMutation({
    /** @param {{ empresaId: string, id: string }} v */
    mutationFn: ({ empresaId: emp, id }) => alterarSituacaoCentro(tipo, emp, id, true),
    onSuccess: (registro, v) => {
      invalidar();
      if (!daEmpresaAtual(v)) return avisarEmpresaAnterior();
      if (registro && typeof registro === "object") mostrarRegistro(registro);
      notifySuccess(t("common.sucesso", "Sucesso"), t("finance.reativado", "{{rotulo}} reativado", { rotulo: capital(cfg.rotulo) }));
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
          titulo: t("finance.inativar2", "Inativar {{rotulo}}", { rotulo: cfg.rotulo }),
          descricao: t("finance.inativarEsteEleDeixaDeSerOferecido", "Inativar este {{rotulo}}? Ele deixa de ser oferecido para novos vínculos; nada é apagado.", { rotulo: cfg.rotulo }),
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
  const podeReativar = acoes.editar && podeGravar && controller.showForm && registroAtual?.id && registroAtual.ativo === false;

  const listErrorMessage = useMemo(
    () => mensagemErroGestao(controller.listaQueryError, t("finance.naoFoiPossivelCarregarOsVerifiqueSua", "Não foi possível carregar os {{plural}}. Verifique sua conexão e tente novamente.", { plural: cfg.plural })),
    [controller.listaQueryError, cfg.plural],
  );

  let aviso = null;
  if (!empresaId) {
    aviso = <AvisoGestao testId="gestao-sem-empresa">{tn("finance.selecioneUmaEmpresaNoTopoDaTela2", "Selecione uma empresa no topo da tela para ver e gravar {{plural}}.", { plural: cfg.plural })}</AvisoGestao>;
  } else if (!acoes.carregando && !acoes.ver) {
    aviso = <AvisoGestao testId="gestao-sem-permissao">{tn("finance.voceNaoTemPermissaoParaVisualizar", "Você não tem permissão para visualizar {{titulo}}.", { titulo: cfg.titulo })}</AvisoGestao>;
  }

  const vinculos =
    registroAtual?.id && empresaId ? (
      tipo === "custo" ? (
        <VinculosCentroCusto key={`${empresaId}:${registroAtual.id}`} empresaId={empresaId} centroCustoId={String(registroAtual.id)} podeEditar={acoes.editar && registroAtual.ativo !== false} />
      ) : (
        <VinculosCentroResultado key={`${empresaId}:${registroAtual.id}`} empresaId={empresaId} centroResultadoId={String(registroAtual.id)} />
      )
    ) : null;

  const filtrosDaTela = [filtroSituacaoDaTela(situacao, setSituacao)];

  return (
    <AreaPermissaoExplicita>
      <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        permissaoExplicita
        vinculos={cfg.entidade}
        workspaceTitle={cfg.titulo}
        searchPlaceholder={t("finance.buscar3", "Buscar {{plural}}…", { plural: cfg.plural })}
        formId={cfg.formId}
        columnsForCardsToolbar={CENTROS_COLUNAS}
        controller={{ ...controller, saving }}
        listErrorMessage={listErrorMessage}
        recordCode={registroAtual?.numero != null ? String(registroAtual.numero) : undefined}
        listBanner={aviso}
        showCreate={podeGravar && acoes.criar}
        showDuplicate={podeGravar && acoes.criar}
        showEdit={podeGravar && acoes.editar}
        showDelete={podeGravar && acoes.editar}
        additionalMoreActions={
          podeReativar ? [{ key: "reativar", label: t("finance.reativar", "Reativar {{rotulo}}", { rotulo: cfg.rotulo }), onSelect: () => reativarMutation.mutate({ empresaId: /** @type {string} */ (empresaId), id: String(registroAtual.id) }) }] : null
        }
        deleteDialog={{
          title: t("finance.inativar2", "Inativar {{rotulo}}", { rotulo: cfg.rotulo }),
          confirmText: t("finance.inativar", "Inativar"),
          descriptionOne: t("finance.inativarEsteNadaEApagadoElePode", "Inativar este {{rotulo}}? Nada é apagado; ele pode ser reativado. Centros com filhos ativos não podem ser inativados.", { rotulo: cfg.rotulo }),
          descriptionMany: (n) => t("finance.inativarNadaEApagadoElesPodemSer", "Inativar {{n}} {{plural}}? Nada é apagado; eles podem ser reativados.", { n, plural: cfg.plural }),
        }}
        recordForm={
          <>
            <FormularioCentro
              key={`${registroAtual?.id ?? "centro-novo"}-${controller.formEpoch}`}
              formId={cfg.formId}
              rotulo={cfg.rotulo}
              readOnly={!controller.isEditing}
              initialData={registroAtual}
              onSubmit={controller.handleSubmit}
              opcoesPai={/** @type {any[]} */ (opcoesPai.data ?? [])}
              carregandoPais={opcoesPai.isLoading && editandoForm}
              erroPais={
                // D-PROD-567: falha ao carregar os pais aparece no campo (antes ficava vazio, como se não houvesse centros).
                opcoesPai.isError && editandoForm
                  ? t("finance.naoFoiPossivelCarregarOsCentrosPai", "Não foi possível carregar os centros pai. {{mensagem}}", { mensagem: mensagemErroGestao(opcoesPai.error, t("finance.fecheEAbraORegistroParaTentar", "Feche e abra o registro para tentar de novo.")) }).trim()
                  : null
              }
            />
            {vinculos}
          </>
        }
        listSlot={
          <TabelaCentros
            rows={rowsComCaminho}
            storageKey={cfg.storageKey}
            droppableId={cfg.droppableId}
            onEdit={controller.handleEdit}
            isLoading={controller.isLoading}
            emptyText={empresaId ? t("finance.nenhumEncontrado", "Nenhum {{rotulo}} encontrado", { rotulo: cfg.rotulo }) : t("finance.selecioneUmaEmpresa", "Selecione uma empresa")}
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
