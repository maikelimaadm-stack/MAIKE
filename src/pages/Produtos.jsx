import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  listarProdutosPagina,
  listarProdutosDaEmpresa,
  criarProduto,
  atualizarProduto,
  excluirProdutos,
  importarProdutos,
  isProdutoDeleteBlockedError,
  mensagemExclusaoProdutoBloqueada,
  mensagemErroSalvarProduto,
} from "@/services/produtoService";
import {
  BOM_UTF8,
  montarTemplateCsv,
  montarCsvDeProdutos,
  montarCsvDeErros,
  parseCsvDeProdutos,
} from "@/domain/produtos/csvProduto";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { emitDeleteDialog } from "@/lib/deleteDialogBus";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, Upload, FileSpreadsheet, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  notifyError,
  notifyExclusoesEmpilhadas,
  notifySuccess,
  notifyWarning,
} from "@/lib/maikeNotify";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import TabelaProdutos, { PRODUTOS_COLUNAS, getProdutoFieldValue } from "../components/produtos/TabelaProdutos";
import FormularioProduto, { FORMULARIO_PRODUTO_ID } from "../components/produtos/FormularioProduto";
import FichaProduto from "../components/produtos/FichaProduto";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { comMaisColunas, comMaisValores, useMaisCampos } from "@/hooks/useMaisCampos";
import { somarEdicao } from "@/lib/offline/somarEdicao";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { alteradoPorOutraPessoa, versaoVista } from "@/lib/offline/versaoVista";
import { t, tn } from "@/lib/i18n";

const PRODUTOS_STORAGE_KEY = "colunas_produtos_v2";

export default function Produtos() {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaSelecionadaId();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));
  const importInputRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  const prevEmpresaRef = useRef(empresaId);

  // D-PROD-749: os campos que a pessoa criou no MAK Studio entram na ficha, na tabela, nos filtros e nas planilhas.
  const { pronto: colunasProntas, mais } = useMaisCampos("produto");
  const colunas = useMemo(() => comMaisColunas(PRODUTOS_COLUNAS, mais), [mais]);
  const valorDaColuna = useMemo(() => comMaisValores(getProdutoFieldValue, mais), [mais]);

  const [fichaProduto, setFichaProduto] = useState(null);
  const [showImportProgress, setShowImportProgress] = useState(false);
  const [importProgress, setImportProgress] = useState({ current: 0, total: 0, errors: 0 });
  const [showErrorDialog, setShowErrorDialog] = useState(false);
  const [importErrors, setImportErrors] = useState([]);
  const [validRecordsToImport, setValidRecordsToImport] = useState([]);
  /** A linha da planilha de cada registro válido, para a recusa do servidor dizer qual foi. */
  const origensDaImportacao = useRef(/** @type {Array<{ linha: number, dados: string }>} */ ([]));

  const fetchProdutosPage = useCallback(
    ({ limit, cursor, q }) =>
      listarProdutosPagina(empresaId, {
        limit,
        cursor,
        q: q || undefined,
      }),
    [empresaId],
  );

  const controller = useCadastroBase1Controller({
    storageKey: PRODUTOS_STORAGE_KEY,
    columnIds: colunas.map((c) => c.id),
    listEnabled: Boolean(empresaId),
    queryKey: ["produtos", "page", empresaId],
    offlineEntity: "Produto",
    offlineEmpresaId: empresaId,
    fetchPage: fetchProdutosPage,
    duplicateLabelField: "nome_produto",
    searchPlaceholder: t("inventory.buscarProdutos", "Buscar produtos…"),
    exportFileName: "produtos.csv",
    exportColumns: colunas,
    getExportFieldValue: valorDaColuna,
    getRecordTitle: (item) => (item?.id ? item.nome_produto || t("inventory.produto", "Produto") : t("inventory.novoProduto2", "Novo produto")),
    getRecordCode: (item) => {
      if (item?.codigo_interno) return String(item.codigo_interno);
      if (item?.numero_produto != null) return String(item.numero_produto);
      return undefined;
    },
    getSearchHaystack: (p) =>
      [p.nome_produto, p.codigo_interno, p.categoria, p.marca, p.numero_produto].filter(Boolean).join(" "),
    mapSearchSuggestion: (p) => ({
      id: String(p.id),
      label: p.nome_produto || t("inventory.produto", "Produto"),
      secondary: p.numero_produto ? `Nº ${p.numero_produto}` : p.codigo_interno || undefined,
    }),
    matchRowId: (p, id) => String(p.id) === String(id),
    getRowId: (p) => String(p.id),
    findRowById: (rows, id) => rows.find((p) => String(p.id) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: (ids) => deleteRef.current(ids),
  });

  useEffect(() => {
    if (prevEmpresaRef.current === empresaId) return;
    prevEmpresaRef.current = empresaId;
    controller.recordHelpers.closeForm();
    controller.chrome.setSelectedIds([]);
    controller.handleClearFilters();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- troca de empresa apenas
  }, [empresaId]);

  const createMutation = useMutation({
    /** @param {object} data */
    mutationFn: (data) => criarProduto({ dados: data, empresaId, produtos: controller.visibleRows }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["produtos"] });
      controller.recordHelpers.recordBeforeNewRef.current = null;
      if (created && typeof created === "object" && created.id) {
        controller.recordHelpers.setEditingItem(created);
        controller.recordHelpers.setIsEditing(false);
        controller.recordHelpers.setShowForm(true);
        controller.recordHelpers.chrome.setViewMode("record");
        controller.recordHelpers.chrome.onSelectionChange([String(created.id)]);
      } else {
        controller.recordHelpers.closeForm();
      }
      notifySuccess(t("common.sucesso", "Sucesso"), t("inventory.produtoCadastrado", "Produto cadastrado"));
    },
    onError: (err) =>
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("inventory.naoFoiPossivelSalvarOProduto", "Não foi possível salvar o produto."))),
  });

  const updateMutation = useMutation({
    /** @param {{ id: string, data: object, oldData?: object }} vars */
    mutationFn: ({ id, data, oldData }) =>
      atualizarProduto({ id, dados: { ...data, ...versaoVista(oldData) }, oldData, empresaId, produtos: controller.visibleRows }),
    onSuccess: (updated, { id, data }) => {
      queryClient.invalidateQueries({ queryKey: ["produtos"] });
      const antes = { ...somarEdicao(controller.editingItem?.id === id ? controller.editingItem : {}, data), id };
      // O que o servidor devolve vem inteiro; o que ficou no aparelho pode trazer só o que mudou.
      const merged = updated && typeof updated === "object" ? (updated._isOffline ? somarEdicao(antes, updated) : { ...antes, ...updated }) : antes;
      controller.setEditingItem(merged);
      controller.setIsEditing(false);
      notifySuccess(t("common.sucesso", "Sucesso"), t("inventory.produtoAtualizado", "Produto atualizado"));
    },
    onError: (err) => {
      // Relê a lista: abrir de novo já traz o que a outra pessoa gravou.
      if (alteradoPorOutraPessoa(err)) queryClient.invalidateQueries({ queryKey: ["produtos"] });
      notifyWarning(t("common.atencao", "Atenção"), mensagemErroSalvarProduto(err));
    },
  });

  const deleteMutation = useMutation({
    /** @param {string[]} ids */
    mutationFn: (ids) => excluirProdutos(ids),
    onSuccess: ({ excluidas, falhas }) => {
      queryClient.invalidateQueries({ queryKey: ["produtos"] });
      controller.chrome.setSelectedIds([]);
      if (
        controller.showForm &&
        controller.editingItem?.id &&
        excluidas.some((id) => String(id) === String(controller.editingItem.id))
      ) {
        controller.recordHelpers.closeForm();
      }
      if (excluidas.length) {
        notifyExclusoesEmpilhadas(excluidas.length, { singular: t("inventory.produtoExcluido", "Produto excluído") });
      }
      for (const falha of falhas) {
        if (isProdutoDeleteBlockedError(falha.erro)) {
          emitDeleteDialog(mensagemExclusaoProdutoBloqueada(falha.erro));
        } else {
          notifyError(
            t("common.atencao", "Atenção"),
            getApiErrorMessage(falha.erro, t("inventory.naoFoiPossivelExcluirOProduto", "Não foi possível excluir o produto.")),
          );
        }
      }
    },
    onError: (err) => {
      controller.setDeleteState({ open: false, ids: [] });
      if (isProdutoDeleteBlockedError(err)) {
        emitDeleteDialog(mensagemExclusaoProdutoBloqueada(err));
        return;
      }
      notifyError(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("inventory.naoFoiPossivelExcluirOProduto", "Não foi possível excluir o produto.")));
    },
  });

  submitRef.current = (data) => {
    if (controller.editingItem?.id) {
      updateMutation.mutate({
        id: controller.editingItem.id,
        data,
        oldData: controller.editingItem,
      });
    } else {
      createMutation.mutate(data);
    }
  };
  deleteRef.current = (ids) => deleteMutation.mutate(ids);

  const saving = createMutation.isPending || updateMutation.isPending;

  const listErrorMessage = useMemo(
    () =>
      getApiErrorMessage(
        controller.listaQueryError,
        t("inventory.naoFoiPossivelCarregarOsProdutosVerifique", "Não foi possível carregar os produtos. Verifique sua conexão e tente novamente."),
      ),
    [controller.listaQueryError],
  );

  const baixarCsv = (conteudo, nomeArquivo) => {
    const blob = new Blob([BOM_UTF8 + conteudo], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = nomeArquivo;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleExportEmpresaCompleta = async () => {
    if (!empresaId) return;
    try {
      const todos = await listarProdutosDaEmpresa(empresaId);
      baixarCsv(montarCsvDeProdutos(todos, mais), `produtos_${format(new Date(), "yyyy-MM-dd")}.csv`);
      toast.success(t("inventory.exportado", "Exportado!"));
    } catch {
      toast.error(t("inventory.erroAoExportar", "Erro ao exportar!"));
    }
  };

  const downloadTemplate = () => {
    baixarCsv(montarTemplateCsv(), "modelo_produtos.csv");
  };

  const downloadErrosImportacao = () => {
    baixarCsv(montarCsvDeErros(importErrors), `erros_produtos_${format(new Date(), "yyyy-MM-dd")}.csv`);
    toast.success(t("inventory.planilhaDeErrosBaixada", "Planilha de erros baixada!"));
  };

  const executarImportacao = async (validRecords) => {
    setShowImportProgress(true);
    setImportProgress({ current: 0, total: validRecords.length, errors: 0 });

    const { importados, falhas, recusados } = await importarProdutos(validRecords, ({ atual }) => {
      setImportProgress((prev) => ({ ...prev, current: atual }));
    });

    await queryClient.invalidateQueries({ queryKey: ["produtos"] });

    setImportProgress({ current: validRecords.length, total: validRecords.length, errors: falhas });

    setTimeout(() => {
      setShowImportProgress(false);
      if (falhas > 0) {
        // A mesma janela dos erros do arquivo: a linha e o motivo de cada recusa.
        setImportErrors(recusados.map(({ indice, erro }) => ({ ...origensDaImportacao.current[indice], erro })));
        setValidRecordsToImport([]);
        setShowErrorDialog(true);
      }
      toast.success(falhas > 0 ? t("inventory.importadosErroS", "{{importados}} importados! {{falhas}} erro(s).", { importados, falhas }) : t("inventory.importados", "{{importados}} importados!", { importados }));
    }, 1000);
  };

  const handleImport = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const { validos, origens, erros } = parseCsvDeProdutos(String(e.target.result ?? ""), {
          empresaId,
        });
        origensDaImportacao.current = origens;

        if (erros.length > 0) {
          setImportErrors(erros);
          setValidRecordsToImport(validos);
          setShowErrorDialog(true);
          return;
        }

        if (validos.length === 0) {
          toast.error(t("inventory.nenhumRegistroValido", "Nenhum registro válido!"));
          return;
        }

        await executarImportacao(validos);
      } catch (error) {
        console.error("Erro ao importar:", error);
        toast.error(t("inventory.erroAoImportar", "Erro ao importar!"));
      }
    };
    reader.readAsText(file, "UTF-8");
    event.target.value = "";
  };

  const confirmarImportacaoComErros = async () => {
    setShowErrorDialog(false);
    await executarImportacao(validRecordsToImport);
  };

  const cancelarImportacao = () => {
    setShowErrorDialog(false);
    setImportErrors([]);
    setValidRecordsToImport([]);
    toast.info(t("inventory.importacaoCancelada", "Importação cancelada."));
  };

  const handlePrintFicha = () => {
    const id = controller.chrome.selectedIds[0];
    const row = id
      ? controller.visibleRows.find((p) => String(p.id) === String(id))
      : controller.editingItem;
    if (row) setFichaProduto(row);
    else window.print();
  };

  const progressPercentage =
    importProgress.total > 0 ? Math.round((importProgress.current / importProgress.total) * 100) : 0;

  const additionalMoreActions = useMemo(
    () => [
      {
        key: "produtos-refresh",
        label: t("inventory.atualizarLista", "Atualizar lista"),
        icon: <RefreshCw className="h-4 w-4" aria-hidden />,
        onSelect: () => controller.recarregarLista(),
      },
      {
        key: "produtos-export-empresa",
        label: t("inventory.exportarTodosOsProdutosDaEmpresaCsv", "Exportar todos os produtos da empresa (CSV)"),
        icon: <Download className="h-4 w-4" aria-hidden />,
        disabled: !empresaId,
        // D-PROD-567: o app do aparelho não baixa arquivo; só no site.
        hidden: !podeImprimirEExportar(),
        onSelect: () => {
          void handleExportEmpresaCompleta();
        },
      },
      {
        key: "produtos-template",
        label: t("inventory.baixarModeloCsv", "Baixar modelo CSV"),
        icon: <FileSpreadsheet className="h-4 w-4" aria-hidden />,
        hidden: !podeImprimirEExportar(),
        onSelect: downloadTemplate,
      },
      {
        key: "produtos-import",
        label: t("inventory.importarCsv", "Importar CSV"),
        icon: <Upload className="h-4 w-4" aria-hidden />,
        disabled: showImportProgress,
        onSelect: () => importInputRef.current?.click(),
      },
    ],
    [controller, empresaId, showImportProgress],
  );

  const recordCode = controller.editingItem?.codigo_interno
    ? String(controller.editingItem.codigo_interno)
    : controller.editingItem?.numero_produto != null
      ? String(controller.editingItem.numero_produto)
      : undefined;

  const screenController = { ...controller, saving };

  return (
    <>
      <CadastroBase1Screen
        vinculos="Produto"
        workspaceTitle={t("inventory.produtos", "Produtos")}
        searchPlaceholder={t("inventory.buscarProdutos", "Buscar produtos…")}
        formId={FORMULARIO_PRODUTO_ID}
        columnsForCardsToolbar={colunas}
        controller={screenController}
        listErrorMessage={listErrorMessage}
        recordCode={recordCode}
        additionalMoreActions={additionalMoreActions}
        exportCsvLabel="Exportar janela carregada (CSV)"
        onExportCsv={podeImprimirEExportar() ? controller.exportCsv : undefined}
        onPrint={podeImprimirEExportar() ? handlePrintFicha : undefined}
        deleteDialog={{
          title: t("common.confirmarExclusao", "Confirmar exclusão"),
          descriptionOne: t("inventory.excluirEsteProdutoAAcaoFicaRegistrada", "Excluir este produto? A ação fica registrada na auditoria."),
          descriptionMany: (n) => t("inventory.excluirProdutosAAcaoFicaRegistradaNa", "Excluir {{n}} produtos? A ação fica registrada na auditoria.", { n }),
        }}
        recordForm={
          <FormularioProduto
            key={`${controller.editingItem?.id ?? "produto-nova"}-${controller.formEpoch}`}
            variant="embedded"
            toolbarActions
            readOnly={!controller.isEditing}
            isSubmitting={saving}
            initialData={controller.editingItem}
            isEditing={!!controller.editingItem?.id}
            onSubmit={controller.handleSubmit}
            onCancel={controller.cancelForm}
            mais={mais}
          />
        }
        listSlot={colunasProntas ? (
          <TabelaProdutos
            mais={mais}
            produtos={controller.visibleRows}
            onEdit={controller.handleEdit}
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
        ) : null}
      />

      <input
        ref={importInputRef}
        type="file"
        accept=".csv"
        onChange={handleImport}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        disabled={showImportProgress}
      />

      <FichaProduto mais={mais} produto={fichaProduto} open={!!fichaProduto} onClose={() => setFichaProduto(null)} />

      {/* D-PROD-568 (R16): as janelas da importação são a janela do sistema (B1Janela), não o diálogo web: título só com
          texto, botões com alvo de 44 pt; a lista de erros continua em tabela. */}
      <B1Janela
        aberto={showErrorDialog}
        onFechar={() => setShowErrorDialog(false)}
        titulo={t("inventory.errosEncontradosNaImportacao", "Erros encontrados na importação")}
        testId="produtos-erros-importacao"
        descricao={
          <>
            {tn("inventory.foramEncontradosErroSNoArquivo", "Foram encontrados {{nImportErrors}} erro(s) no arquivo.", { nImportErrors: importErrors.length })}
            {validRecordsToImport.length > 0 && t("inventory.registroSEstaoValidosEPodemSer", " {{nValidRecordsToImport}} registro(s) estão válidos e podem ser importados.", { nValidRecordsToImport: validRecordsToImport.length })}
          </>
        }
        rodape={
          <>
            {podeImprimirEExportar() ? (
              <button type="button" className="tb-btn min-h-11" onClick={downloadErrosImportacao}>
                {t("inventory.baixarPlanilhaDeErros", "Baixar planilha de erros")}
              </button>
            ) : null}
            <span className="flex-1" aria-hidden />
            <button type="button" className="tb-btn min-h-11" onClick={cancelarImportacao}>
              {t("inventory.cancelarECorrigir", "Cancelar e corrigir")}
            </button>
            {validRecordsToImport.length > 0 && (
              <button type="button" className="tb-btn tb-btn-green min-h-11" onClick={confirmarImportacaoComErros}>
                {tn("inventory.importarValidoS", "Importar {{nValidRecordsToImport}} válido(s)", { nValidRecordsToImport: validRecordsToImport.length })}
              </button>
            )}
          </>
        }
      >
        <div className="min-h-0 flex-1 overflow-auto rounded-[var(--ds-r-campo)] border border-[var(--ds-linha)]">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-[var(--ds-superficie)]">
              <TableRow>
                <TableHead className="w-20">{t("inventory.linha2", "Linha")}</TableHead>
                <TableHead>{t("inventory.erro", "Erro")}</TableHead>
                <TableHead>{t("inventory.dados", "Dados")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {importErrors.map((erro, idx) => (
                <TableRow key={idx}>
                  <TableCell className="font-semibold text-[var(--ds-aviso-texto)]">{erro.linha}</TableCell>
                  <TableCell className="text-[var(--ds-erro)]">{erro.erro}</TableCell>
                  <TableCell className="font-mono text-xs text-[var(--ds-texto-2)]">{erro.dados}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {validRecordsToImport.length > 0 && (
          <div className="rounded-[var(--ds-r-campo)] border border-[var(--ds-info-borda)] bg-[var(--ds-info-fundo)] p-3">
            <p className="text-sm text-[var(--ds-texto)]">
              <strong>{tn("inventory.registroSValidoS", "{{nValidRecordsToImport}} registro(s) válido(s)", { nValidRecordsToImport: validRecordsToImport.length })}</strong> {t("inventory.podemSerImportadosMesmoComOsErros", "podem ser importados mesmo com os erros acima.")}
            </p>
          </div>
        )}
      </B1Janela>

      <B1Janela
        aberto={showImportProgress}
        onFechar={() => setShowImportProgress(false)}
        titulo={t("inventory.importandoProdutos", "Importando produtos")}
        testId="produtos-importando"
        descricao={t("inventory.aguardeEnquantoImportamosOsRegistros", "Aguarde enquanto importamos os registros…")}
      >
        <div className="space-y-2 py-2">
          <div className="flex justify-between text-sm">
            <span className="text-[var(--ds-texto-2)]">{t("inventory.progresso", "Progresso")}</span>
            <span className="font-semibold text-[var(--ds-texto)]">
              {tn("inventory.de2", "{{current}} de {{total}}", { current: importProgress.current, total: importProgress.total })}
            </span>
          </div>
          <Progress value={progressPercentage} className="h-3" />
          <p className="text-center text-sm font-medium text-[var(--ds-acento-texto)]">{progressPercentage}%</p>
        </div>
      </B1Janela>
    </>
  );
}
