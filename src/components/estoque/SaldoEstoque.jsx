import React, { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { B1MenuAcoesDaLinha } from "@/components/cadastro/base1/B1AcoesDaLinha";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import AbasEstoque from "@/components/estoque/AbasEstoque";
import ImpressaoEstoqueAtual from "@/components/estoque/ImpressaoEstoqueAtual";
import JanelaLotesSaldo from "@/components/estoque/JanelaLotesSaldo";
import TabelaSaldoEstoque, {
  SALDO_ESTOQUE_CAMPOS_CARD,
  SALDO_ESTOQUE_COLUNAS,
  SALDO_ESTOQUE_STORAGE_KEY,
  textoBuscaSaldo,
  valorDoCampoSaldo,
} from "@/components/estoque/TabelaSaldoEstoque";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { listarDepositosDoFiltro, listarSaldoEstoque, obterRelatorioEstoqueAtual } from "@/services/estoqueConsultaService";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { t } from "@/lib/i18n";

const OPCOES_SALDO = [
  { value: "COM", get label() { return t("inventory.comSaldo", "Com saldo"); } },
  { value: "TODOS", get label() { return t("inventory.comESemSaldo", "Com e sem saldo"); } },
];

/** Opções do filtro de depósito: "Todos" + os depósitos. @param {Array<{ id: string, nome: string }>} depositos */
export const opcoesDeDeposito = (depositos) => [{ value: "", label: t("inventory.todosOsDepositos", "Todos os depósitos") }, ...depositos.map((d) => ({ value: d.id, label: d.nome }))];

const NO_OP = () => {};

/**
 * Aba Saldo (D-PROD-255): produto × depósito, derivado das camadas disponíveis. Lista Base1 keyset, filtros na faixa
 * (depósito; com saldo) e busca no servidor. Clicar numa linha abre os Movimentos daquele produto e depósito.
 * D-PROD-388: o "Imprimir" (Mais opções) imprime a folha "Estoque atual" COM OS FILTROS DA TABELA (depósito, saldo e a
 * busca aplicada): por categoria principal, com a subcategoria, o resumo por categoria e o total.
 * @param {{ empresaId: string|null, aba: string, onAba: (a: any) => void,
 *   onAbrirMovimentos: (alvo: { produto: { id: string, nome: string }, deposito: { id: string, nome: string } }) => void }} props
 */
export default function SaldoEstoque({ empresaId, aba, onAba, onAbrirMovimentos }) {
  const [depositoId, setDepositoId] = useState("");
  const [saldoFiltro, setSaldoFiltro] = useState("COM");
  // D-PROD-282: o detalhe por lote (produto que controla lote).
  const [lotesDe, setLotesDe] = useState(/** @type {any} */ (null));

  const depositosQuery = useQuery({ queryKey: ["estoque", "filtro-depositos"], queryFn: () => listarDepositosDoFiltro(), staleTime: 60 * 1000, enabled: Boolean(empresaId) });
  const depositos = depositosQuery.data ?? [];

  const fetchPage = useCallback(
    async ({ limit, cursor, q }) => {
      const pagina = await listarSaldoEstoque(empresaId, {
        limit,
        cursor,
        q,
        localId: depositoId || null,
        somenteComSaldo: saldoFiltro !== "TODOS",
      });
      return { ...pagina, items: pagina.items.map((i) => ({ ...i, id: String(i.chave) })) };
    },
    [empresaId, depositoId, saldoFiltro],
  );

  const controller = useCadastroBase1Controller({
    storageKey: SALDO_ESTOQUE_STORAGE_KEY,
    columnIds: SALDO_ESTOQUE_CAMPOS_CARD,
    listEnabled: Boolean(empresaId),
    queryKey: ["estoque", "saldo", empresaId, depositoId, saldoFiltro],
    fetchPage,
    duplicateLabelField: "produto_nome",
    searchPlaceholder: t("inventory.buscarSaldos", "Buscar saldos…"),
    exportFileName: "estoque-saldo.csv",
    exportColumns: SALDO_ESTOQUE_COLUNAS,
    getExportFieldValue: valorDoCampoSaldo,
    getRecordTitle: (item) => String(item?.produto_nome ?? t("inventory.saldo", "Saldo")),
    getRecordCode: () => undefined,
    getSearchHaystack: (item) => textoBuscaSaldo(item),
    mapSearchSuggestion: (item) => ({ id: String(item.id), label: String(item.produto_nome ?? ""), secondary: String(item.local_estoque_nome ?? "") }),
    matchRowId: (item, id) => String(item.id) === String(id),
    getRowId: (item) => String(item.id),
    findRowById: (rows, id) => rows.find((r) => String(r.id) === String(id)),
    onSubmitRecord: NO_OP,
    onRequestDeleteMutation: NO_OP,
  });

  /** Clique na linha: Movimentos do produto naquele depósito. @param {any} linha */
  const abrir = (linha) =>
    onAbrirMovimentos({
      produto: { id: String(linha.produto_id), nome: String(linha.produto_nome ?? "") },
      deposito: { id: String(linha.local_estoque_id), nome: String(linha.local_estoque_nome ?? "") },
    });

  /** O ⚡ da linha (grade e cards). @param {any} linha */
  const renderAcoesDaLinha = (linha) => (
    <B1MenuAcoesDaLinha
      rotulo={t("inventory.acoesDoSaldoDeEm", "Ações do saldo de {{produto_nome}} em {{local_estoque_nome}}", { produto_nome: linha.produto_nome, local_estoque_nome: linha.local_estoque_nome })}
      titulo={String(linha.produto_nome ?? "")}
      subtitulo={String(linha.local_estoque_nome ?? "")}
      grupos={[[
        { key: "movimentos", label: t("inventory.verMovimentos", "Ver movimentos"), onSelect: () => abrir(linha) },
        ...(linha.controla_lote ? [{ key: "lotes", label: t("inventory.verLotesEValidade", "Ver lotes e validade"), onSelect: () => setLotesDe(linha) }] : []),
      ]]}
      testId={`saldo-acoes-${linha.id}`}
    />
  );

  const filtrosDaTela = useMemo(
    () => [
      { id: "deposito", rotulo: t("inventory.deposito", "Depósito"), nome: t("inventory.filtrarPorDeposito", "Filtrar por depósito"), opcoes: opcoesDeDeposito(depositos), valor: depositoId, padrao: "", onChange: setDepositoId, coluna: "deposito" },
      { id: "saldo", rotulo: t("inventory.saldo", "Saldo"), nome: t("inventory.filtrarPorSaldo", "Filtrar por saldo"), opcoes: OPCOES_SALDO, valor: saldoFiltro, padrao: "COM", onChange: setSaldoFiltro },
    ],
    [depositos, depositoId, saldoFiltro],
  );

  // D-PROD-388: a folha a imprimir (montada só enquanto a impressão está aberta).
  const [impressao, setImpressao] = useState(/** @type {any} */ (null));
  const [gerando, setGerando] = useState(false);
  const busca = controller.chrome.appliedSearch;
  const imprimir = async () => {
    if (gerando || !empresaId) return;
    setGerando(true);
    try {
      setImpressao(await obterRelatorioEstoqueAtual(empresaId, { q: busca, localId: depositoId || null, somenteComSaldo: saldoFiltro !== "TODOS" }));
    } catch (erro) {
      toast.error(getApiErrorMessage(erro, t("inventory.naoFoiPossivelGerarORelatorioPara", "Não foi possível gerar o relatório para imprimir. Verifique sua conexão e tente novamente.")));
    } finally {
      setGerando(false);
    }
  };
  const fimDaImpressao = useCallback(() => setImpressao(null), []);

  const listErrorMessage = useMemo(
    () => getApiErrorMessage(controller.listaQueryError, t("inventory.naoFoiPossivelCarregarOSaldoDo", "Não foi possível carregar o saldo do estoque. Verifique sua conexão e tente novamente.")),
    [controller.listaQueryError],
  );

  return (
    <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        workspaceTitle={t("common.estoque", "Estoque")}
        searchPlaceholder={t("inventory.buscarSaldos", "Buscar saldos…")}
        columnsForCardsToolbar={SALDO_ESTOQUE_COLUNAS}
        controller={{ ...controller, saving: false }}
        listErrorMessage={listErrorMessage}
        listBanner={<AbasEstoque aba={aba} onChange={onAba} />}
        onPrint={podeImprimirEExportar() ? () => void imprimir() : undefined}
        showCreate={false}
        showEdit={false}
        showDuplicate={false}
        showDelete={false}
        deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
        recordForm={null}
        listSlot={
          <TabelaSaldoEstoque
            rows={controller.visibleRows}
            emptyText={empresaId ? t("inventory.nenhumSaldoEncontradoComEstesFiltros", "Nenhum saldo encontrado com estes filtros.") : t("common.selecioneUmaFazenda", "Selecione uma fazenda")}
            onOpen={abrir}
            renderAcoesDaLinha={renderAcoesDaLinha}
            isLoading={controller.isLoading}
            temMais={Boolean(controller.chromeFooter?.hasMore)}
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
      <JanelaLotesSaldo empresaId={empresaId} alvo={lotesDe} onFechar={() => setLotesDe(null)} />
      {impressao ? <ImpressaoEstoqueAtual relatorio={impressao} onFim={fimDaImpressao} /> : null}
    </FiltrosDaTelaContext.Provider>
  );
}
