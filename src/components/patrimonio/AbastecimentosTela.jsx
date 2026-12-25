import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import TabelaAbastecimentos, { ABASTECIMENTOS_CAMPOS_CARD, ABASTECIMENTOS_COLUNAS, ABASTECIMENTOS_STORAGE_KEY, valorDoCampoAbastecimento } from "@/components/patrimonio/TabelaAbastecimentos";
import LancamentoAbastecimento, { FORMULARIO_LANCAMENTO_ID } from "@/components/patrimonio/LancamentoAbastecimento";
import ConsultaAbastecimento from "@/components/patrimonio/ConsultaAbastecimento";
import PainelConsumoBem from "@/components/patrimonio/PainelConsumoBem";
import { DialogoCancelarAbastecimento } from "@/components/patrimonio/DialogosAbastecimento";
import { AvisoGestao } from "@/components/gestao/GestaoFormParts";
import { CampoDia } from "@/components/financeiroGestao/CamposLancamento";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { useAcoesTelaAbastecimento, useEmpresaRealSelecionadaId } from "@/hooks/usePatrimonioSessao";
import { QUERY_RAIZ_ABASTECIMENTOS as QUERY_RAIZ, useFluxoAbastecimento } from "@/hooks/useFluxoAbastecimento";
import { useLancamentoAbastecimento } from "@/hooks/useLancamentoAbastecimento";
import { useCadastroComMaisCampos } from "@/hooks/useMaisCampos";
import { useAuth } from "@/lib/AuthContext";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyWarning } from "@/lib/maikeNotify";
import { hojeNoFuso } from "@/lib/diaCivil";
import { ehNaoEncontradoPatrimonio, mensagemErroAbastecimento } from "@/lib/patrimonioErros";
import { ehExterno, formatarQuantidade, rotuloDoBem, totaisConfirmados } from "@/lib/abastecimentoRegras";
import { listEmpresas } from "@/services/empresaService";
import { detalharAbastecimento, listarAbastecimentosPagina, listarOpcoesAbastecimento } from "@/services/abastecimentoService";
import { excluirDoAparelho, soNoAparelho } from "@/services/lancamentosNoAparelhoService";
import { t, tn } from "@/lib/i18n";
import AreaPermissaoExplicita from "@/components/common/PermissaoExplicita";

/** D-PROD-771: abastecimento não se exclui (sem a ação Vínculos), mas a janela Vínculos dos outros registros o abre aqui. */
const ABERTO_PELOS_VINCULOS = Object.freeze(["AbastecimentoBem"]);

const OPCOES_SITUACAO = [
  { value: "TODOS", get label() { return t("machinery.todasAsSituacoes", "Todas as situações"); } },
  { value: "CONFIRMADO", get label() { return t("machinery.confirmados", "Confirmados"); } },
  { value: "CANCELADO", get label() { return t("machinery.cancelados", "Cancelados"); } },
];

/**
 * Abastecimentos (Patrimônio e Frota P1-02, D-PROD-159; simplificados pela
 * D-PROD-162) — da EMPRESA selecionada.
 *
 * Lista keyset com filtros (bem, produto, situação, período) e busca no
 * servidor (nº, referência); coluna Quantidade = número + unidade do Produto.
 * Novo abastecimento (D-PROD-760): o MESMO lançamento do mapa (`LancamentoAbastecimento`), gravado direto pelo ✓. O registro
 * gravado abre em consulta: quantidade e unidade, custo, lotes, movimento, leitura e consumo; "Corrigir" muda o próprio
 * registro e o cancelamento (ação própria `cancelar`) devolve o combustível aos lotes de origem.
 *
 * Salvaguardas de Gestão: sem empresa real nada é lido; trocar de empresa
 * fecha registro e diálogos e descarta respostas atrasadas.
 */
export default function AbastecimentosTela() {
  const queryClient = useQueryClient();
  const { clienteId } = useAuth();
  const empresaId = useEmpresaRealSelecionadaId();
  const acoes = useAcoesTelaAbastecimento();
  const escopo = `${clienteId || "sem-tenant"}:${acoes.login || "sem-login"}`;

  const [bemFiltro, setBemFiltro] = useState(/** @type {{ id: string, rotulo: string } | null} */ (null));
  const [produtoFiltro, setProdutoFiltro] = useState(/** @type {{ id: string, rotulo: string } | null} */ (null));
  const [statusFiltro, setStatusFiltro] = useState("TODOS");
  const [dataDe, setDataDe] = useState("");
  const [dataAte, setDataAte] = useState("");
  const periodoInvertido = Boolean(dataDe && dataAte && dataDe > dataAte);

  // Fuso da FAZENDA (o "hoje" do abastecimento): mesmo resumo de empresas do Layout.
  const empresasQuery = useQuery({
    queryKey: ["empresas"],
    queryFn: () => listEmpresas(),
    enabled: Boolean(empresaId),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const fuso = useMemo(() => {
    const empresa = (Array.isArray(empresasQuery.data) ? empresasQuery.data : []).find((e) => String(e?.id) === String(empresaId));
    return typeof empresa?.fuso_horario === "string" && empresa.fuso_horario ? empresa.fuso_horario : null;
  }, [empresasQuery.data, empresaId]);
  const fusoOk = Boolean(fuso);
  const semFuso = Boolean(empresaId) && empresasQuery.isSuccess && !fuso;
  const hoje = hojeNoFuso(fuso);

  const [consumoBem, setConsumoBem] = useState(/** @type {any} */ (null));

  const listEnabled = Boolean(empresaId) && acoes.ver && !periodoInvertido;
  // D-PROD-875: os campos que a pessoa criou no MAK Studio entram no lançamento, na consulta, na tabela, nos filtros e na exportação.
  const { pronto: colunasProntas, mais, colunas, valor: valorDaColuna } = useCadastroComMaisCampos("abastecimento", ABASTECIMENTOS_COLUNAS, valorDoCampoAbastecimento);

  const fetchPage = useCallback(
    ({ limit, cursor, q }) =>
      listarAbastecimentosPagina(empresaId, {
        limit,
        cursor,
        q: q || undefined,
        bemId: bemFiltro?.id ?? null,
        produtoId: produtoFiltro?.id ?? null,
        status: statusFiltro !== "TODOS" ? statusFiltro : null,
        dataDe: dataDe || null,
        dataAte: dataAte || null,
      }),
    [empresaId, bemFiltro, produtoFiltro, statusFiltro, dataDe, dataAte],
  );

  const controller = useCadastroBase1Controller({
    storageKey: ABASTECIMENTOS_STORAGE_KEY,
    columnIds: ABASTECIMENTOS_CAMPOS_CARD,
    listEnabled,
    queryKey: [QUERY_RAIZ, "page", empresaId, bemFiltro?.id ?? null, produtoFiltro?.id ?? null, statusFiltro, dataDe, dataAte],
    fetchPage,
    duplicateLabelField: "numero",
    searchPlaceholder: t("machinery.buscarNOuReferencia", "Buscar nº ou referência…"),
    exportFileName: "abastecimentos.csv",
    exportColumns: colunas,
    getExportFieldValue: valorDaColuna,
    getRecordTitle: (item) => (item?.id ? t("machinery.abastecimentoN", "Abastecimento nº {{numero}}", { numero: item.numero ?? "" }) : t("machinery.novoAbastecimento", "Novo abastecimento")),
    getRecordCode: (item) => (item?.id && item?.numero != null ? String(item.numero) : undefined),
    getSearchHaystack: (a) => [a.numero, a.referencia_externa, rotuloDoBem(a.bem), a.produto?.nome].filter((v) => v != null).join(" "),
    mapSearchSuggestion: (a) => ({ id: String(a.id), label: `Nº ${a.numero ?? ""} — ${rotuloDoBem(a.bem)}`, secondary: a.referencia_externa || undefined }),
    matchRowId: (a, id) => String(a.id) === String(id),
    getRowId: (a) => String(a.id),
    findRowById: (rows, id) => rows.find((a) => String(a.id) === String(id)),
    // Quem grava é o próprio formulário do lançamento (`useLancamentoAbastecimento`).
    onSubmitRecord: () => {},
    // Abastecimento não se apaga: cancela com estorno (ação própria).
    onRequestDeleteMutation: () => {},
  });

  const fluxo = useFluxoAbastecimento({
    empresaId,
    escopo,
    // Cancelado com a fazenda ainda selecionada: abre a consulta do registro devolvido.
    onConcluido: (registro, emp) => abrirRegistro(registro, emp),
    onNaoEncontrado: () => controller.closeForm(),
  });
  const { cancelando, setCancelando } = fluxo;
  const [gravando, setGravando] = useState(false);

  // Troca de empresa: nada da empresa anterior continua na tela.
  const empresaAnterior = useRef(empresaId);
  const trocandoEmpresa = empresaAnterior.current !== empresaId;
  const { closeForm } = controller;
  useEffect(() => {
    if (empresaAnterior.current === empresaId) return;
    empresaAnterior.current = empresaId;
    closeForm();
    fluxo.reiniciar();
    setConsumoBem(null);
    setBemFiltro(null);
    setProdutoFiltro(null);
  }, [empresaId, closeForm]);
  const empresaAtual = useRef(empresaId);
  empresaAtual.current = empresaId;
  /** @param {string|null} emp */
  const daEmpresaAtual = (emp) => Boolean(emp) && emp === empresaAtual.current;

  // Registro aberto: a lista traz o RESUMO; a consulta usa o DETALHE.
  const registroLista = controller.editingItem;
  const idAberto = controller.showForm && registroLista?.id ? String(registroLista.id) : null;
  /** Corrigindo o abastecimento aberto (D-PROD-760): a edição do próprio motor, com ✓ e ✕ na barra. */
  const corrigindo = Boolean(idAberto && controller.isEditing);
  const detalheQuery = useQuery({
    queryKey: [QUERY_RAIZ, "detalhe", empresaId, idAberto],
    queryFn: () => detalharAbastecimento(empresaId, /** @type {string} */ (idAberto)),
    enabled: Boolean(empresaId && idAberto && !soNoAparelho(idAberto) && acoes.ver && !trocandoEmpresa),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });
  const detalhe = /** @type {any} */ (detalheQuery.data ?? null);
  useEffect(() => {
    if (!detalheQuery.error) return;
    if (ehNaoEncontradoPatrimonio(detalheQuery.error)) {
      queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ, "page"] });
      closeForm();
    }
    notifyWarning(t("common.atencao", "Atenção"), mensagemErroAbastecimento(detalheQuery.error, t("machinery.naoFoiPossivelAbrirOAbastecimento", "Não foi possível abrir o abastecimento.")));
  }, [detalheQuery.error]);

  /** Mostra o detalhe devolvido pelo servidor (somente leitura). @param {any} registro @param {string} emp */
  const abrirRegistro = (registro, emp) => {
    if (!registro || typeof registro !== "object" || !registro.id) return;
    queryClient.setQueryData([QUERY_RAIZ, "detalhe", emp, String(registro.id)], registro);
    if (!daEmpresaAtual(emp)) return;
    controller.recordHelpers.recordBeforeNewRef.current = null;
    controller.setEditingItem(registro);
    controller.setIsEditing(false);
    controller.recordHelpers.setShowForm(true);
    controller.recordHelpers.bumpFormEpoch();
    controller.recordHelpers.chrome.onSelectionChange([String(registro.id)]);
  };

  /** D-PROD-691: o que só está neste aparelho não tem consulta no servidor; dá para tirar da fila. @param {any} item */
  const abrirDaLista = async (item) => {
    if (!soNoAparelho(item?.id)) {
      controller.handleEdit(item);
      return;
    }
    const excluir = await confirmar({
      titulo: t("machinery.aguardandoEnvio", "Aguardando envio"),
      descricao: t("machinery.esteAbastecimentoEstaGuardadoNesteAparelhoE", "Este abastecimento está guardado neste aparelho e sobe quando a internet voltar. Quer excluir?"),
      textoConfirmar: t("common.excluir", "Excluir"),
      textoCancelar: t("machinery.manter", "Manter"),
      perigo: true,
    });
    if (!excluir) return;
    await excluirDoAparelho(String(item.id)).catch((e) => notifyWarning(t("common.atencao", "Atenção"), e.message));
    queryClient.invalidateQueries({ queryKey: [QUERY_RAIZ, "page"] });
  };

  // ─── Avisos e filtros ───────────────────────────────────────────────
  const listErrorMessage = useMemo(
    () => mensagemErroAbastecimento(controller.listaQueryError, t("machinery.naoFoiPossivelCarregarOsAbastecimentosVerifique", "Não foi possível carregar os abastecimentos. Verifique sua conexão e tente novamente.")),
    [controller.listaQueryError],
  );

  let aviso = null;
  if (!empresaId) {
    aviso = <AvisoGestao testId="abastecimento-sem-empresa">{t("machinery.selecioneUmaFazendaParaVerELancar", "Selecione uma fazenda para ver e lançar abastecimentos.")}</AvisoGestao>;
  } else if (acoes.carregando) {
    aviso = (
      <AvisoGestao tone="blue" testId="abastecimento-carregando">
        {t("machinery.carregandoPermissoes", "Carregando permissões…")}
      </AvisoGestao>
    );
  } else if (!acoes.ver) {
    aviso = <AvisoGestao testId="abastecimento-sem-permissao">{t("machinery.voceNaoTemPermissaoParaVerOs", "Você não tem permissão para ver os abastecimentos desta fazenda.")}</AvisoGestao>;
  }

  const filtros =
    empresaId && acoes.ver && !controller.showForm ? (
      <div className="cadastro-b1 mg-card mb-2 p-2" data-testid="abastecimento-filtros">
        <div className="mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2">
          <SeletorPaginadoGestao
            rotulo={t("machinery.bem", "Bem")}
            testId="abastecimento-filtro-bem"
            chave={["patrimonio", "abastecimento", "bens-filtro", empresaId]}
            buscar={({ q, cursor, limit }) => listarOpcoesAbastecimento("bens", empresaId, { q, cursor, limit, uso: "filtro" })}
            value={bemFiltro}
            onChange={(o) => setBemFiltro(o ? { id: String(o.id), rotulo: rotuloDoBem(o) } : null)}
            rotuloDaOpcao={rotuloDoBem}
            permitirLimpar
            textoVazio={t("machinery.todosOsBens", "Todos os bens")}
            span={3}
            maiusculas={false}
          />
          <SeletorPaginadoGestao
            rotulo={t("machinery.produto", "Produto")}
            testId="abastecimento-filtro-produto"
            chave={["patrimonio", "abastecimento", "produtos-filtro", empresaId]}
            buscar={({ q, cursor, limit }) => listarOpcoesAbastecimento("produtos-filtro", empresaId, { q, cursor, limit })}
            value={produtoFiltro}
            onChange={(o) => setProdutoFiltro(o ? { id: String(o.id), rotulo: String(o.nome ?? "") } : null)}
            permitirLimpar
            textoVazio={t("machinery.todosOsProdutos", "Todos os produtos")}
            span={3}
            maiusculas={false}
          />
          <CampoDia label={t("common.de", "De")} value={dataDe} onChange={setDataDe} span={3} testId="abastecimento-filtro-de" />
          <CampoDia label={t("common.ate", "Até")} value={dataAte} onChange={setDataAte} span={3} testId="abastecimento-filtro-ate" />
        </div>
        {periodoInvertido ? (
          <p role="alert" className="mt-1 text-[12px] text-[var(--ds-erro)]" data-testid="abastecimento-periodo-invertido">
            {t("common.aDataFinalDoPeriodoEAnterior", "A data final do período é anterior à inicial.")}
          </p>
        ) : null}
      </div>
    ) : null;

  const listaVazia = listEnabled && !controller.showForm && !controller.isLoading && !controller.listaErro && controller.visibleRows.length === 0;
  // D-PROD-567: o total vem do servidor (todos os confirmados com estes filtros, não só as páginas carregadas);
  // linha escolhida na busca ou servidor sem o campo: soma o que está na lista.
  const totaisDoServidor = /** @type {any} */ (controller.lista)?.primeiraPagina?.totais ?? null;
  const umaLinhaEscolhida = controller.visibleRows.length !== (/** @type {any} */ (controller.lista)?.items?.length ?? 0);
  const totais =
    !controller.showForm && controller.visibleRows.length
      ? totaisDoServidor && !umaLinhaEscolhida
        ? totaisDoServidor
        : totaisConfirmados(controller.visibleRows)
      : null;

  const banner = (
    <>
      {aviso}
      {semFuso && acoes.ver ? (
        <AvisoGestao testId="abastecimento-sem-fuso">
          {t("machinery.configureOFusoHorarioDaFazendaEmpresa", "Configure o fuso horário da fazenda (Empresa → Fuso horário) antes de lançar abastecimentos.")}
        </AvisoGestao>
      ) : null}
      {filtros}
      {listaVazia ? <AvisoGestao testId="abastecimento-lista-vazia">{t("machinery.nenhumAbastecimentoEncontradoComEstesFiltros", "Nenhum abastecimento encontrado com estes filtros.")}</AvisoGestao> : null}
      {totais && totais.quantidade ? (
        <p className="mb-2 text-[12px] text-[var(--ds-texto-2)]" data-testid="abastecimento-totais">
          {tn("machinery.confirmadosNaLista", "Confirmados na lista: {{quantidade}}", { quantidade: totais.quantidade })}
          {totais.totais.map((t) => ` · ${formatarQuantidade(t.total, t.unidade)}`).join("")}
        </p>
      ) : null}
    </>
  );

  // ─── Conteúdo do registro ───────────────────────────────────────────
  let conteudoRegistro = null;
  if (controller.showForm) {
    if (idAberto) {
      conteudoRegistro = detalhe && corrigindo ? (
        <FormularioDoAbastecimento
          key={`corrigir-${idAberto}-${detalhe.versao ?? 0}`}
          empresaId={/** @type {string} */ (empresaId)}
          hoje={hoje}
          registro={detalhe}
          onGravando={setGravando}
          onGravado={(registro) => abrirRegistro(registro, String(empresaId))}
          onGuardado={() => controller.closeForm()}
        />
      ) : detalhe ? (
        <ConsultaAbastecimento
          key={`${idAberto}-${detalhe.versao ?? 0}-${controller.formEpoch}`}
          detalhe={detalhe}
          mais={mais}
          fuso={fuso}
          podeCancelar={acoes.cancelar}
          onCancelar={() => setCancelando(detalhe)}
          onCorrigir={acoes.cancelar && detalhe.status === "CONFIRMADO" && !ehExterno(detalhe) ? () => controller.setIsEditing(true) : null}
          onVerConsumo={() => setConsumoBem(detalhe.bem ?? null)}
        />
      ) : (
        <p className="p-3 text-[13px] text-[var(--ds-texto-2)]" data-testid="abastecimento-detalhe-carregando" role="status">
          {soNoAparelho(idAberto) ? t("machinery.esteAbastecimentoEstaGuardadoNoAparelhoAguardando", "Este abastecimento está guardado no aparelho, aguardando envio.") : detalheQuery.isError ? t("machinery.naoFoiPossivelAbrirOAbastecimento", "Não foi possível abrir o abastecimento.") : t("machinery.carregandoAbastecimento", "Carregando abastecimento…")}
        </p>
      );
    } else if (empresaId && acoes.criar) {
      conteudoRegistro = (
        <FormularioDoAbastecimento
          key={`novo-${controller.formEpoch}`}
          empresaId={empresaId}
          hoje={hoje}
          onGravando={setGravando}
          onGravado={(registro) => abrirRegistro(registro, empresaId)}
          onGuardado={() => controller.closeForm()}
        />
      );
    }
  }

  const registroAtual = idAberto ? (detalhe ?? registroLista) : null;

  // Filtro da consulta como pílula na faixa do motor, não na barra (D-PROD-172).
  const filtrosDaTela =
    empresaId && acoes.ver
      ? [{ id: "status", rotulo: t("common.situacao", "Situação"), nome: t("machinery.filtrarPorSituacao", "Filtrar por situação"), opcoes: OPCOES_SITUACAO, valor: statusFiltro, padrao: "TODOS", onChange: setStatusFiltro, coluna: "status" }]
      : [];

  return (
    // Os botões seguem a regra EXATA do servidor (novo|salvar, cancelar):
    // a heurística de texto do Layout não se aplica ("Confirmar
    // abastecimento" não exige `salvar`).
    <AreaPermissaoExplicita>
      <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        permissaoExplicita
        registroPorTipo={ABERTO_PELOS_VINCULOS}
        workspaceTitle={t("machinery.abastecimentos", "Abastecimentos")}
        searchPlaceholder={t("machinery.buscarNOuReferencia", "Buscar nº ou referência…")}
        createLabel={t("machinery.novoAbastecimento", "Novo abastecimento")}
        formId={idAberto && !corrigindo ? undefined : FORMULARIO_LANCAMENTO_ID}
        columnsForCardsToolbar={colunas}
        controller={{ ...controller, saving: gravando }}
        listErrorMessage={listErrorMessage}
        recordCode={registroAtual?.numero != null ? String(registroAtual.numero) : undefined}
        listBanner={banner}
        showCreate={Boolean(empresaId) && acoes.criar && fusoOk}
        showEdit={false}
        showDuplicate={false}
        showDelete={false}
        deleteDialog={{
          title: t("machinery.cancelarAbastecimento", "Cancelar abastecimento"),
          confirmText: t("common.cancelar", "Cancelar"),
          descriptionOne: t("machinery.abastecimentoNaoSeExcluiUseCancelarAbastecimento", "Abastecimento não se exclui: use Cancelar abastecimento."),
          descriptionMany: () => t("machinery.abastecimentoNaoSeExcluiUseCancelarAbastecimento", "Abastecimento não se exclui: use Cancelar abastecimento."),
        }}
        recordForm={conteudoRegistro}
        listSlot={colunasProntas ? (
          <TabelaAbastecimentos
            mais={mais}
            rows={controller.visibleRows}
            onEdit={abrirDaLista}
            isLoading={controller.isLoading}
            emptyText={empresaId ? t("machinery.nenhumAbastecimentoEncontradoComEstesFiltros", "Nenhum abastecimento encontrado com estes filtros.") : t("common.selecioneUmaFazenda", "Selecione uma fazenda")}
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

      {cancelando ? (
        <DialogoCancelarAbastecimento
          key={`cancelar-${cancelando.id}-${cancelando.versao}`}
          aberto
          registro={cancelando}
          onFechar={() => setCancelando(null)}
          onEnviar={fluxo.enviarCancelamento}
          onConsultar={fluxo.consultarCancelamento}
        />
      ) : null}

      <PainelConsumoBem aberto={Boolean(consumoBem)} empresaId={empresaId} bem={consumoBem} onFechar={() => setConsumoBem(null)} />
      </FiltrosDaTelaContext.Provider>
    </AreaPermissaoExplicita>
  );
}

/**
 * O lançamento único dentro da tela (novo ou corrigir).
 * @param {{ empresaId: string, hoje: string, registro?: any, onGravando: (v: boolean) => void, onGravado: (registro: any) => void, onGuardado: () => void }} props
 */
function FormularioDoAbastecimento({ empresaId, hoje, registro = null, onGravando, onGravado, onGuardado }) {
  const lancamento = useLancamentoAbastecimento({ empresaId, hoje, registro, onGravado, onGuardado });
  const { gravando } = lancamento;
  useEffect(() => {
    onGravando(gravando);
    return () => onGravando(false);
  }, [gravando, onGravando]);
  return <LancamentoAbastecimento lancamento={lancamento} empresaId={empresaId} hoje={hoje} />;
}
