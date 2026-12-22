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
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";

const PRODUTOS_STORAGE_KEY = "colunas_produtos_v2";

export default function Produtos() {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaSelecionadaId();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const deleteRef = useRef(/** @type {(ids: string[]) => void} */ (() => {}));
  const importInputRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  const prevEmpresaRef = useRef(empresaId);

  const [fichaProduto, setFichaProduto] = useState(null);
  const [showImportProgress, setShowImportProgress] = useState(false);
  const [importProgress, setImportProgress] = useState({ current: 0, total: 0, errors: 0 });
  const [showErrorDialog, setShowErrorDialog] = useState(false);
  const [importErrors, setImportErrors] = useState([]);
  const [validRecordsToImport, setValidRecordsToImport] = useState([]);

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
    columnIds: PRODUTOS_COLUNAS.map((c) => c.id),
    listEnabled: Boolean(empresaId),
    queryKey: ["produtos", "page", empresaId],
    offlineEntity: "Produto",
    offlineEmpresaId: empresaId,
    fetchPage: fetchProdutosPage,
    duplicateLabelField: "nome_produto",
    searchPlaceholder: "Buscar produtos…",
    exportFileName: "produtos.csv",
    exportColumns: PRODUTOS_COLUNAS,
    getExportFieldValue: getProdutoFieldValue,
    getRecordTitle: (item) => (item?.id ? item.nome_produto || "Produto" : "Novo produto"),
    getRecordCode: (item) => {
      if (item?.codigo_interno) return String(item.codigo_interno);
      if (item?.numero_produto != null) return String(item.numero_produto);
      return undefined;
    },
    getSearchHaystack: (p) =>
      [p.nome_produto, p.codigo_interno, p.categoria, p.marca, p.numero_produto].filter(Boolean).join(" "),
    mapSearchSuggestion: (p) => ({
      id: String(p.id),
      label: p.nome_produto || "Produto",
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
      notifySuccess("Sucesso", "Produto cadastrado");
    },
    onError: (err) =>
      notifyWarning("Atenção", getApiErrorMessage(err, "Não foi possível salvar o produto.")),
  });

  const updateMutation = useMutation({
    /** @param {{ id: string, data: object, oldData?: object }} vars */
    mutationFn: ({ id, data, oldData }) =>
      atualizarProduto({ id, dados: data, oldData, empresaId, produtos: controller.visibleRows }),
    onSuccess: (updated, { id, data }) => {
      queryClient.invalidateQueries({ queryKey: ["produtos"] });
      const merged = {
        ...(controller.editingItem?.id === id ? controller.editingItem : {}),
        id,
        ...data,
        ...(updated && typeof updated === "object" ? updated : {}),
      };
      controller.setEditingItem(merged);
      controller.setIsEditing(false);
      notifySuccess("Sucesso", "Produto atualizado");
    },
    onError: (err) => notifyWarning("Atenção", mensagemErroSalvarProduto(err)),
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
        notifyExclusoesEmpilhadas(excluidas.length, { singular: "Produto excluído" });
      }
      for (const falha of falhas) {
        if (isProdutoDeleteBlockedError(falha.erro)) {
          emitDeleteDialog(mensagemExclusaoProdutoBloqueada(falha.erro));
        } else {
          notifyError(
            "Atenção",
            getApiErrorMessage(falha.erro, "Não foi possível excluir o produto."),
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
      notifyError("Atenção", getApiErrorMessage(err, "Não foi possível excluir o produto."));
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
        "Não foi possível carregar os produtos. Verifique sua conexão e tente novamente.",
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
      baixarCsv(montarCsvDeProdutos(todos), `produtos_${format(new Date(), "yyyy-MM-dd")}.csv`);
      toast.success("Exportado!");
    } catch {
      toast.error("Erro ao exportar!");
    }
  };

  const downloadTemplate = () => {
    baixarCsv(montarTemplateCsv(), "modelo_produtos.csv");
  };

  const downloadErrosImportacao = () => {
    baixarCsv(montarCsvDeErros(importErrors), `erros_produtos_${format(new Date(), "yyyy-MM-dd")}.csv`);
    toast.success("Planilha de erros baixada!");
  };

  const executarImportacao = async (validRecords) => {
    setShowImportProgress(true);
    setImportProgress({ current: 0, total: validRecords.length, errors: 0 });

    const { importados, falhas } = await importarProdutos(validRecords, ({ atual }) => {
      setImportProgress((prev) => ({ ...prev, current: atual }));
    });

    await queryClient.invalidateQueries({ queryKey: ["produtos"] });

    setImportProgress({ current: validRecords.length, total: validRecords.length, errors: falhas });

    setTimeout(() => {
      setShowImportProgress(false);
      toast.success(falhas > 0 ? `${importados} importados! ${falhas} erro(s).` : `${importados} importados!`);
    }, 1000);
  };

  const handleImport = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const { validos, erros } = parseCsvDeProdutos(String(e.target.result ?? ""), {
          empresaId,
        });

        if (erros.length > 0) {
          setImportErrors(erros);
          setValidRecordsToImport(validos);
          setShowErrorDialog(true);
          return;
        }

        if (validos.length === 0) {
          toast.error("Nenhum registro válido!");
          return;
        }

        await executarImportacao(validos);
      } catch (error) {
        console.error("Erro ao importar:", error);
        toast.error("Erro ao importar!");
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
    toast.info("Importação cancelada.");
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
        label: "Atualizar lista",
        icon: <RefreshCw className="h-4 w-4" aria-hidden />,
        onSelect: () => controller.recarregarLista(),
      },
      {
        key: "produtos-export-empresa",
        label: "Exportar todos os produtos da empresa (CSV)",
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
        label: "Baixar modelo CSV",
        icon: <FileSpreadsheet className="h-4 w-4" aria-hidden />,
        hidden: !podeImprimirEExportar(),
        onSelect: downloadTemplate,
      },
      {
        key: "produtos-import",
        label: "Importar CSV",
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
        workspaceTitle="Produtos"
        searchPlaceholder="Buscar produtos…"
        formId={FORMULARIO_PRODUTO_ID}
        columnsForCardsToolbar={PRODUTOS_COLUNAS}
        controller={screenController}
        listErrorMessage={listErrorMessage}
        recordCode={recordCode}
        additionalMoreActions={additionalMoreActions}
        exportCsvLabel="Exportar janela carregada (CSV)"
        onExportCsv={podeImprimirEExportar() ? controller.exportCsv : undefined}
        onPrint={podeImprimirEExportar() ? handlePrintFicha : undefined}
        deleteDialog={{
          title: "Confirmar exclusão",
          descriptionOne: "Excluir este produto? A ação fica registrada na auditoria.",
          descriptionMany: (n) => `Excluir ${n} produtos? A ação fica registrada na auditoria.`,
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
          />
        }
        listSlot={
          <TabelaProdutos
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
        }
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

      <FichaProduto produto={fichaProduto} open={!!fichaProduto} onClose={() => setFichaProduto(null)} />

      {/* D-PROD-568 (R16): as janelas da importação são a janela do sistema (B1Janela), não o diálogo web: título só com
          texto, botões com alvo de 44 pt; a lista de erros continua em tabela. */}
      <B1Janela
        aberto={showErrorDialog}
        onFechar={() => setShowErrorDialog(false)}
        titulo="Erros encontrados na importação"
        testId="produtos-erros-importacao"
        descricao={
          <>
            Foram encontrados {importErrors.length} erro(s) no arquivo.
            {validRecordsToImport.length > 0 && ` ${validRecordsToImport.length} registro(s) estão válidos e podem ser importados.`}
          </>
        }
        rodape={
          <>
            {podeImprimirEExportar() ? (
              <button type="button" className="tb-btn min-h-11" onClick={downloadErrosImportacao}>
                Baixar planilha de erros
              </button>
            ) : null}
            <span className="flex-1" aria-hidden />
            <button type="button" className="tb-btn min-h-11" onClick={cancelarImportacao}>
              Cancelar e corrigir
            </button>
            {validRecordsToImport.length > 0 && (
              <button type="button" className="tb-btn tb-btn-green min-h-11" onClick={confirmarImportacaoComErros}>
                Importar {validRecordsToImport.length} válido(s)
              </button>
            )}
          </>
        }
      >
        <div className="min-h-0 flex-1 overflow-auto rounded-[var(--ds-r-campo)] border border-[var(--ds-linha)]">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-[var(--ds-superficie)]">
              <TableRow>
                <TableHead className="w-20">Linha</TableHead>
                <TableHead>Erro</TableHead>
                <TableHead>Dados</TableHead>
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
              <strong>{validRecordsToImport.length} registro(s) válido(s)</strong> podem ser importados mesmo com os erros acima.
            </p>
          </div>
        )}
      </B1Janela>

      <B1Janela
        aberto={showImportProgress}
        onFechar={() => setShowImportProgress(false)}
        titulo="Importando produtos"
        testId="produtos-importando"
        descricao="Aguarde enquanto importamos os registros…"
      >
        <div className="space-y-2 py-2">
          <div className="flex justify-between text-sm">
            <span className="text-[var(--ds-texto-2)]">Progresso</span>
            <span className="font-semibold text-[var(--ds-texto)]">
              {importProgress.current} de {importProgress.total}
            </span>
          </div>
          <Progress value={progressPercentage} className="h-3" />
          <p className="text-center text-sm font-medium text-[var(--ds-acento-texto)]">{progressPercentage}%</p>
        </div>
      </B1Janela>
    </>
  );
}
