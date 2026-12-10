import React, { useCallback, useMemo, useState } from "react";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";
import { BOTAO_TOQUE, formatarData } from "@/components/processos-area/opcoesProcessoArea";
import FluxoLancarAtividade from "@/components/lancar-atividade/FluxoLancarAtividade";
import TabelaAtividades, { ATIVIDADES_COLUNAS, getAtividadeFieldValue } from "@/components/lancar-atividade/TabelaAtividades";
import { useLancarAtividadeDados } from "@/components/lancar-atividade/useLancarAtividadeDados";

const BOTAO = `tb-btn ${BOTAO_TOQUE}`;
const RAIZ = "lancar-atividade";

/**
 * ATIVIDADES-G1 (D-PROD-510) — "Atividades" (menu Manejo): a lista dos lançamentos (do planejamento e sem planejamento)
 * no padrão Base1, com busca e filtro por coluna. "+ Nova" pergunta "Do planejamento" ou "Sem planejamento" e abre o
 * MESMO formulário de lançar (`FluxoLancarAtividade`). Tocar numa linha abre Editar ou Excluir.
 * Tudo só com internet, pelos mesmos serviços das telas do Planejamento e da Atividade avulsa.
 */
export default function LancarAtividade() {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const dados = useLancarAtividadeDados(fazenda);
  const [novaAberta, setNovaAberta] = useState(false);
  const [edicao, setEdicao] = useState(/** @type {any} */ (null));
  const [acaoItem, setAcaoItem] = useState(/** @type {any} */ (null));

  const { buscarHistorico } = dados;
  const fetchAll = useCallback(() => buscarHistorico(), [buscarHistorico]);

  const controller = useCadastroBase1FullListController({
    storageKey: "colunas_largura_atividades",
    columnIds: ATIVIDADES_COLUNAS.map((c) => c.id),
    listEnabled: Boolean(fazenda),
    queryKey: [RAIZ, "lista", fazenda],
    fetchAll,
    duplicateLabelField: "tipo_nome",
    exportFileName: "atividades.csv",
    exportColumns: ATIVIDADES_COLUNAS,
    getExportFieldValue: getAtividadeFieldValue,
    getRecordTitle: (/** @type {any} */ item) => item?.tipo_nome || "Atividade",
    getRecordCode: () => undefined,
    getSearchHaystack: (/** @type {any} */ item) =>
      [item.area_nome, item.tipo_nome, formatarData(item.data), getAtividadeFieldValue(item, "funcionarios"), getAtividadeFieldValue(item, "maquinas")]
        .filter(Boolean)
        .join(" "),
    mapSearchSuggestion: (/** @type {any} */ item) => ({
      id: String(item.chave),
      label: `${item.tipo_nome || "Atividade"} · ${item.area_nome || "—"}`,
      secondary: formatarData(item.data) || undefined,
    }),
    matchRowId: (/** @type {any} */ item, id) => String(item.chave) === String(id),
    getRowId: (/** @type {any} */ item) => String(item.chave),
    findRowById: (/** @type {any} */ rows, id) => rows.find((i) => String(i.chave) === String(id)),
    // A lista não grava pela ficha: o lançamento abre no fluxo, e a exclusão pela ação da linha.
    onSubmitRecord: () => {},
    onRequestDeleteMutation: () => {},
  });

  const mostrarCusto = dados.mostrarCusto;
  const listErrorMessage = useMemo(
    () => getApiErrorMessage(controller.listaQueryError, "Não foi possível carregar as atividades. Verifique sua conexão e tente novamente."),
    [controller.listaQueryError],
  );

  if (!fazenda) {
    return (
      <div className="p-4 text-[14px]" data-testid="lancar-atividade-sem-fazenda">
        Escolha uma fazenda para lançar atividades.
      </div>
    );
  }

  const screenController = { ...controller, saving: false };

  const editarItem = (/** @type {any} */ item) => {
    setAcaoItem(null);
    setEdicao(item);
  };

  return (
    <div data-testid="lancar-atividade">
      <CadastroBase1Screen
        workspaceTitle="Atividades"
        searchPlaceholder="Buscar atividades…"
        createLabel="Nova"
        columnsForCardsToolbar={ATIVIDADES_COLUNAS}
        controller={screenController}
        listErrorMessage={listErrorMessage}
        recordForm={null}
        onCreate={() => setNovaAberta(true)}
        showEdit={false}
        showDuplicate={false}
        showDelete={false}
        deleteDialog={{
          title: "Confirmar exclusão",
          descriptionOne: "Deseja realmente excluir este lançamento?",
          descriptionMany: (n) => `Deseja realmente excluir ${n} lançamentos selecionados?`,
        }}
        listSlot={
          <TabelaAtividades
            itens={controller.visibleRows}
            mostrarCusto={mostrarCusto}
            onEdit={(item) => setAcaoItem(item)}
            isLoading={controller.isLoading}
            showConfigColunas={controller.showConfigColunas}
            setShowConfigColunas={controller.setShowConfigColunas}
            resetFiltersKey={controller.chrome.resetFiltersKey}
            configureColumnsAnchorRef={controller.configureColumnsAnchorRef}
            onSelectionChange={controller.chrome.onSelectionChange}
            onFiltersActiveChange={controller.chrome.setFiltersActive}
            viewMode={controller.chrome.viewMode === "cards" ? "cards" : "table"}
            cardFields={controller.cardsPrefs.cardFields}
            cardsPerRow={controller.cardsPrefs.cardsPerRow}
            matchesSearch={controller.matchesSearch}
          />
        }
      />

      {novaAberta ? <FluxoLancarAtividade onFechar={() => setNovaAberta(false)} /> : null}
      {edicao ? <FluxoLancarAtividade edicao={edicao} onFechar={() => setEdicao(null)} /> : null}

      <B1Janela
        aberto={Boolean(acaoItem)}
        onFechar={() => !dados.excluir.isPending && setAcaoItem(null)}
        titulo="Lançamento"
        descricao={acaoItem ? `${String(acaoItem.area_nome || "").toUpperCase()} · ${String(acaoItem.tipo_nome || "").toUpperCase()}` : ""}
        testId="lancar-historico-acao"
        rodape={
          <>
            <button type="button" className={BOTAO} onClick={() => setAcaoItem(null)} disabled={dados.excluir.isPending}>
              Voltar
            </button>
            <button
              type="button"
              className={`${BOTAO} ds-botao--perigo`}
              onClick={() => dados.excluir.mutate(acaoItem, { onSuccess: () => setAcaoItem(null) })}
              disabled={dados.excluir.isPending}
              data-testid="lancar-historico-excluir"
            >
              Excluir
            </button>
            <button type="button" className={`${BOTAO} tb-btn-green`} onClick={() => editarItem(acaoItem)} disabled={dados.excluir.isPending} data-testid="lancar-historico-editar">
              Editar
            </button>
          </>
        }
      >
        <p className="text-[13px]">A exclusão é lógica: o lançamento some das telas e das contas, e o estoque volta ao que era.</p>
      </B1Janela>
    </div>
  );
}
