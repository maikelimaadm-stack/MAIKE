import React, { useCallback, useMemo, useState } from "react";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import { useCelular } from "@/components/common/MobileSheet";
import AbasEstoque from "@/components/estoque/AbasEstoque";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { formatarDia, formatarQtd, semAcento } from "@/lib/estoqueConsultaRegras";
import { listarReservasEstoque } from "@/services/estoqueConsultaService";

const OPCOES_SITUACAO = [
  { value: "TODOS", label: "Todos os insumos" },
  { value: "FALTA", label: "Vai faltar" },
];
const NO_OP = () => {};
const COLUNAS = [
  { id: "produto_nome", label: "Produto" },
  { id: "saldo", label: "Saldo" },
  { id: "reservado", label: "Reservado" },
  { id: "disponivel", label: "Disponível" },
  { id: "falta", label: "Falta" },
  { id: "proxima_data", label: "Próxima etapa" },
];
const temValor = (/** @type {unknown} */ v) => /[1-9]/.test(String(v ?? ""));
/** @param {any} l @param {string} id */
const valorDoCampo = (l, id) => (id === "proxima_data" ? (l.proxima_data ? formatarDia(l.proxima_data) : "") : id === "produto_nome" ? String(l.produto_nome ?? "") : formatarQtd(l[id] ?? "", l.unidade));

/**
 * D-PROD-580 — aba Reservas do Estoque: o que as etapas em aberto do planejamento ainda vão gastar de cada insumo
 * (D-PROD-577), contra o saldo da fazenda. O que vai faltar vem primeiro, em vermelho. Tocar no produto abre as
 * reservas dele (área, etapa e data prevista). Só leitura; a reserva nasce e some com o planejamento.
 * @param {{ empresaId: string|null, aba: string, onAba: (a: any) => void }} props
 */
export default function ReservasEstoque({ empresaId, aba, onAba }) {
  const celular = useCelular();
  const [situacao, setSituacao] = useState("TODOS");
  const [aberto, setAberto] = useState(/** @type {any} */ (null));

  const fetchPage = useCallback(async (/** @type {{ q?: string }} */ { q } = {}) => {
    const r = await listarReservasEstoque(empresaId);
    const busca = semAcento(q);
    const items = r.items
      .map((i) => ({ ...i, id: String(i.produto_id) }))
      .filter((i) => (situacao === "FALTA" ? temValor(i.falta) : true))
      .filter((i) => !busca || semAcento(`${i.produto_nome ?? ""} ${i.produto_codigo ?? ""}`).includes(busca));
    return { items, next_cursor: null, has_more: false, total: items.length, limit: items.length };
  }, [empresaId, situacao]);

  const controller = useCadastroBase1Controller({
    storageKey: "estoque-reservas-v1",
    columnIds: COLUNAS.map((c) => c.id),
    listEnabled: Boolean(empresaId),
    queryKey: ["estoque", "reservas", empresaId, situacao],
    fetchPage,
    duplicateLabelField: "produto_nome",
    searchPlaceholder: "Buscar insumo…",
    exportFileName: "estoque-reservas.csv",
    exportColumns: COLUNAS,
    getExportFieldValue: valorDoCampo,
    getRecordTitle: (item) => String(item?.produto_nome ?? "Reserva"),
    getRecordCode: () => undefined,
    getSearchHaystack: (item) => `${item?.produto_nome ?? ""} ${item?.produto_codigo ?? ""}`,
    mapSearchSuggestion: (item) => ({ id: String(item.id), label: String(item.produto_nome ?? ""), secondary: String(item.produto_codigo ?? "") }),
    matchRowId: (item, id) => String(item.id) === String(id),
    getRowId: (item) => String(item.id),
    findRowById: (rows, id) => rows.find((r) => String(r.id) === String(id)),
    onSubmitRecord: NO_OP,
    onRequestDeleteMutation: NO_OP,
  });

  const filtrosDaTela = useMemo(
    () => [{ id: "situacao", rotulo: "Situação", nome: "Filtrar pela situação", opcoes: OPCOES_SITUACAO, valor: situacao, padrao: "TODOS", onChange: setSituacao }],
    [situacao],
  );
  const linhas = (controller.visibleRows ?? []).filter((/** @type {any} */ l) => controller.matchesSearch(l));
  const listErrorMessage = useMemo(
    () => getApiErrorMessage(controller.listaQueryError, "Não foi possível carregar as reservas. Verifique sua conexão e tente novamente."),
    [controller.listaQueryError],
  );

  const lista = (
    <div className="min-w-0 px-1 py-2 text-[13px]" data-testid="reservas-lista">
      {controller.isLoading ? <p>Carregando…</p> : null}
      {!controller.isLoading && !linhas.length ? (
        <p className="text-[var(--ds-texto-2)]" data-testid="reservas-vazia">
          {empresaId ? (situacao === "FALTA" ? "Nenhum insumo vai faltar para o planejamento." : "Nenhum insumo reservado: o planejamento não tem etapas em aberto com produto.") : "Selecione uma fazenda"}
        </p>
      ) : null}
      <ul className={linhas.length ? "divide-y divide-[var(--ds-linha)] rounded-[var(--ds-r-campo)] bg-[var(--ds-bg)] px-3" : ""}>
        {linhas.map((/** @type {any} */ l) => (
          <li key={l.id} data-testid={`reservas-linha-${l.id}`}>
            <button type="button" className="block w-full min-w-0 py-2.5 text-left" onClick={() => setAberto(l)} data-testid={`reservas-abrir-${l.id}`}>
              <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                <span className="min-w-0 truncate">{l.produto_nome}</span>
                <span className="tabular-nums">Disponível {formatarQtd(l.disponivel, l.unidade)}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2 text-[12px] text-[var(--ds-texto-2)]">
                <span>Saldo {formatarQtd(l.saldo, l.unidade)} · reservado {formatarQtd(l.reservado, l.unidade)}</span>
                <span>{l.proxima_data ? `Próxima etapa ${formatarDia(l.proxima_data)}` : ""}</span>
              </div>
              {temValor(l.falta) ? (
                <p className="mt-1 text-[12px] font-semibold text-[var(--ds-erro)]" data-testid={`reservas-falta-${l.id}`}>
                  Vai faltar {formatarQtd(l.falta, l.unidade)}
                </p>
              ) : null}
              {l.linhas_sem_conversao ? (
                <p className="mt-1 text-[12px] text-[var(--ds-aviso-texto)]">
                  {l.linhas_sem_conversao === 1 ? "1 etapa" : `${l.linhas_sem_conversao} etapas`} com dose numa unidade sem conversão para o estoque (fora da conta).
                </p>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        workspaceTitle="Estoque"
        searchPlaceholder="Buscar insumo…"
        columnsForCardsToolbar={COLUNAS}
        controller={{ ...controller, saving: false }}
        listErrorMessage={listErrorMessage}
        listBanner={<AbasEstoque aba={aba} onChange={onAba} />}
        showCreate={false}
        showEdit={false}
        showDuplicate={false}
        showDelete={false}
        deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
        recordForm={null}
        listSlot={lista}
      />
      <B1Janela
        aberto={Boolean(aberto)}
        onFechar={() => setAberto(null)}
        titulo={aberto ? `Reservas — ${aberto.produto_nome}` : "Reservas"}
        testId="janela-reservas-produto"
        className={celular ? "b1-janela--tela-cheia" : ""}
        contentProps={{ className: celular ? "b1-janela__camada--tela-cheia" : "" }}
      >
        {aberto ? (
          <div className="min-w-0 text-[13px]" data-testid="reservas-detalhe">
            <p className="mb-2 text-[12px] text-[var(--ds-texto-2)]">
              Saldo {formatarQtd(aberto.saldo, aberto.unidade)} · reservado {formatarQtd(aberto.reservado, aberto.unidade)} · disponível {formatarQtd(aberto.disponivel, aberto.unidade)}
            </p>
            <ul className="divide-y divide-[var(--ds-linha)] rounded-[var(--ds-r-campo)] bg-[var(--ds-bg)] px-3">
              {(aberto.reservas ?? []).map((/** @type {any} */ r) => (
                <li key={`${r.etapa_id}-${r.processo_area_id}`} className="py-2.5" data-testid={`reserva-${r.etapa_id}`}>
                  <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                    <span className="min-w-0 truncate">{r.area_nome}</span>
                    <span className="tabular-nums">{r.sem_conversao ? "Sem conversão" : formatarQtd(r.reservado, aberto.unidade)}</span>
                  </div>
                  <div className="flex flex-wrap justify-between gap-x-2 text-[12px] text-[var(--ds-texto-2)]">
                    <span>{[r.tipo_atividade_nome, r.modelo_processo_nome].filter(Boolean).join(" · ")}</span>
                    <span>{r.data_prevista ? formatarDia(r.data_prevista) : "Sem data"}</span>
                  </div>
                  {r.atrasada ? <p className="mt-1 text-[12px] font-semibold text-[var(--ds-erro)]">Etapa atrasada</p> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </B1Janela>
    </FiltrosDaTelaContext.Provider>
  );
}
