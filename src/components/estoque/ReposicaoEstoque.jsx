import React, { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { B1MenuAcoesDaLinha } from "@/components/cadastro/base1/B1AcoesDaLinha";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import AbasEstoque from "@/components/estoque/AbasEstoque";
import JanelaPontoReposicao from "@/components/estoque/JanelaPontoReposicao";
import { opcoesDeDeposito } from "@/components/estoque/SaldoEstoque";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { formatarQtd, semAcento } from "@/lib/estoqueConsultaRegras";
import { confirmar } from "@/lib/maikeConfirmar";
import { excluirReposicaoEstoque, listarDepositosDoFiltro, listarReposicaoEstoque } from "@/services/estoqueConsultaService";

const OPCOES_SITUACAO = [
  { value: "TODOS", label: "Todos os pontos" },
  { value: "PEDINDO", label: "Pedindo reposição" },
];
const NO_OP = () => {};
const COLUNAS = [
  { id: "produto_nome", label: "Produto" },
  { id: "local_nome", label: "Depósito" },
  { id: "saldo", label: "Saldo" },
  { id: "ponto_reposicao", label: "Ponto" },
  { id: "estoque_maximo", label: "Máximo" },
  { id: "repor", label: "Repor" },
];
/** @param {any} l @param {string} id */
const valorDoCampo = (l, id) => (["saldo", "ponto_reposicao", "estoque_maximo", "repor"].includes(id) ? formatarQtd(l[id] ?? "", l.unidade) : String(l[id] ?? ""));

/**
 * D-PROD-580 — aba Reposição do Estoque: o ponto de reposição de cada produto em cada depósito (D-PROD-578), com o
 * saldo. Os que pedem reposição vêm primeiro, com quanto repor. Lista agrupada do sistema (fundo cinza, linha suave),
 * que cabe em 390 px; filtros de depósito e situação na faixa. "Novo ponto", editar e tirar pedem a ação `ajuste`.
 * @param {{ empresaId: string|null, aba: string, onAba: (a: any) => void, podeAjuste: boolean }} props
 */
export default function ReposicaoEstoque({ empresaId, aba, onAba, podeAjuste }) {
  const queryClient = useQueryClient();
  const [depositoId, setDepositoId] = useState("");
  const [situacao, setSituacao] = useState("TODOS");
  const [janela, setJanela] = useState(/** @type {null | { novo: true } | { linha: any }} */ (null));

  const depositosQuery = useQuery({ queryKey: ["estoque", "filtro-depositos"], queryFn: () => listarDepositosDoFiltro(), staleTime: 60 * 1000, enabled: Boolean(empresaId) });
  const depositos = depositosQuery.data ?? [];

  // A lista vem inteira (um ponto por produto × depósito); a busca filtra aqui pelo produto e pelo depósito.
  const fetchPage = useCallback(async (/** @type {{ q?: string }} */ { q } = {}) => {
    const r = await listarReposicaoEstoque(empresaId, { soPedindo: situacao === "PEDINDO", localId: depositoId || null });
    const busca = semAcento(q);
    const items = r.items.map((i) => ({ ...i, id: String(i.id) })).filter((i) => !busca || semAcento(`${i.produto_nome ?? ""} ${i.local_nome ?? ""}`).includes(busca));
    return { items, next_cursor: null, has_more: false, total: items.length, limit: items.length };
  }, [empresaId, depositoId, situacao]);

  const controller = useCadastroBase1Controller({
    storageKey: "estoque-reposicao-v1",
    columnIds: COLUNAS.map((c) => c.id),
    listEnabled: Boolean(empresaId),
    queryKey: ["estoque", "reposicao", empresaId, depositoId, situacao],
    fetchPage,
    duplicateLabelField: "produto_nome",
    searchPlaceholder: "Buscar produto…",
    exportFileName: "estoque-reposicao.csv",
    exportColumns: COLUNAS,
    getExportFieldValue: valorDoCampo,
    getRecordTitle: (item) => String(item?.produto_nome ?? "Reposição"),
    getRecordCode: () => undefined,
    getSearchHaystack: (item) => `${item?.produto_nome ?? ""} ${item?.local_nome ?? ""}`,
    mapSearchSuggestion: (item) => ({ id: String(item.id), label: String(item.produto_nome ?? ""), secondary: String(item.local_nome ?? "") }),
    matchRowId: (item, id) => String(item.id) === String(id),
    getRowId: (item) => String(item.id),
    findRowById: (rows, id) => rows.find((r) => String(r.id) === String(id)),
    onSubmitRecord: NO_OP,
    onRequestDeleteMutation: NO_OP,
  });

  const tirar = async (/** @type {any} */ linha) => {
    const ok = await confirmar({
      titulo: "Tirar o ponto de reposição?",
      descricao: `${linha.produto_nome} em ${linha.local_nome} deixa de pedir reposição. O estoque não muda.`,
      textoConfirmar: "Tirar",
      perigo: true,
    });
    if (!ok || !empresaId) return;
    try {
      await excluirReposicaoEstoque(empresaId, String(linha.id));
      await queryClient.invalidateQueries({ queryKey: ["estoque", "reposicao"] });
    } catch (erro) {
      toast.error(getApiErrorMessage(erro, "Não foi possível tirar o ponto de reposição."));
    }
  };

  const filtrosDaTela = useMemo(
    () => [
      { id: "deposito", rotulo: "Depósito", nome: "Filtrar por depósito", opcoes: opcoesDeDeposito(depositos), valor: depositoId, padrao: "", onChange: setDepositoId },
      { id: "situacao", rotulo: "Situação", nome: "Filtrar pela situação", opcoes: OPCOES_SITUACAO, valor: situacao, padrao: "TODOS", onChange: setSituacao },
    ],
    [depositos, depositoId, situacao],
  );

  const linhas = (controller.visibleRows ?? []).filter((/** @type {any} */ l) => controller.matchesSearch(l));
  const listErrorMessage = useMemo(
    () => getApiErrorMessage(controller.listaQueryError, "Não foi possível carregar os pontos de reposição. Verifique sua conexão e tente novamente."),
    [controller.listaQueryError],
  );

  const lista = (
    <div className="min-w-0 px-1 py-2 text-[13px]" data-testid="reposicao-lista">
      {controller.isLoading ? <p>Carregando…</p> : null}
      {!controller.isLoading && !linhas.length ? (
        <p className="text-[var(--ds-texto-2)]" data-testid="reposicao-vazia">
          {empresaId ? (situacao === "PEDINDO" ? "Nenhum produto pedindo reposição." : "Nenhum ponto de reposição. Use “Novo ponto” para avisar quando um produto estiver acabando.") : "Selecione uma fazenda"}
        </p>
      ) : null}
      <ul className={linhas.length ? "divide-y divide-[var(--ds-linha)] rounded-[var(--ds-r-campo)] bg-[var(--ds-bg)] px-3" : ""}>
        {linhas.map((/** @type {any} */ l) => (
          <li key={l.id} className="flex min-w-0 items-start gap-2 py-2.5" data-testid={`reposicao-linha-${l.id}`}>
            <button
              type="button"
              className="min-w-0 flex-1 text-left"
              onClick={podeAjuste ? () => setJanela({ linha: l }) : undefined}
              disabled={!podeAjuste}
              data-testid={`reposicao-abrir-${l.id}`}
            >
              <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                <span className="min-w-0 truncate">{l.produto_nome}</span>
                <span className="tabular-nums">{formatarQtd(l.saldo, l.unidade)}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2 text-[12px] text-[var(--ds-texto-2)]">
                <span>{l.local_nome}</span>
                <span>
                  Ponto {formatarQtd(l.ponto_reposicao, l.unidade)}
                  {l.estoque_maximo ? ` · máx. ${formatarQtd(l.estoque_maximo, l.unidade)}` : ""}
                </span>
              </div>
              {l.pede_reposicao ? (
                <p className="mt-1 text-[12px] font-semibold text-[var(--ds-aviso-texto)]" data-testid={`reposicao-pede-${l.id}`}>
                  Pede reposição{/[1-9]/.test(String(l.repor ?? "")) ? `: repor ${formatarQtd(l.repor, l.unidade)}` : ""}
                </p>
              ) : null}
            </button>
            {podeAjuste ? (
              <B1MenuAcoesDaLinha
                rotulo={`Ações do ponto de ${l.produto_nome} em ${l.local_nome}`}
                titulo={String(l.produto_nome ?? "")}
                subtitulo={String(l.local_nome ?? "")}
                grupos={[[
                  { key: "editar", label: "Editar", onSelect: () => setJanela({ linha: l }) },
                  { key: "tirar", label: "Tirar o ponto", onSelect: () => void tirar(l) },
                ]]}
                testId={`reposicao-acoes-${l.id}`}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        workspaceTitle="Estoque"
        searchPlaceholder="Buscar produto…"
        columnsForCardsToolbar={COLUNAS}
        controller={{ ...controller, saving: false }}
        listErrorMessage={listErrorMessage}
        listBanner={<AbasEstoque aba={aba} onChange={onAba} />}
        createLabel="Novo ponto"
        showCreate={podeAjuste}
        onCreate={() => setJanela({ novo: true })}
        showEdit={false}
        showDuplicate={false}
        showDelete={false}
        deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
        recordForm={null}
        listSlot={lista}
      />
      <JanelaPontoReposicao empresaId={empresaId} alvo={janela} onFechar={() => setJanela(null)} />
    </FiltrosDaTelaContext.Provider>
  );
}
