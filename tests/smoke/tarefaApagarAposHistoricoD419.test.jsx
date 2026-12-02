// @vitest-environment jsdom
/**
 * D-PROD-419 (complemento) — apagar a tarefa volta a funcionar quando o histórico de execução some.
 *
 * Depois do 409 `TAREFA_COM_EXECUCAO` a tela guarda a recusa do servidor. Se o administrador apaga, pelo painel de
 * histórico, os eventos de execução, o servidor já deixa apagar — e a tela não pode continuar bloqueando.
 *
 *  TH-01 409 → recusa mostrada → o evento de execução sai pelo histórico → "Excluir" volta a chamar o servidor
 *  TH-02 sobra outro evento de execução no histórico: o "Excluir" continua explicando, sem chamar o servidor
 *  TH-03 apagar um evento que não é de execução não muda a recusa guardada
 * Dados sintéticos.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError, API_ERROR_CODES } from "@/apis/_core/ApiError";

const excluirTarefa = vi.hoisted(() => vi.fn());
const confirmarExclusao = vi.hoisted(() => vi.fn(async () => true));
const getMapaCachedData = vi.hoisted(() => vi.fn());
const refreshMapaCacheEntry = vi.hoisted(() => vi.fn());
const fila = vi.hoisted(() => ({ itens: /** @type {any[]} */ ([]) }));
const descartarRegistroNaoEnviado = vi.hoisted(() => vi.fn(async () => true));
const removerRegistroDosCachesOffline = vi.hoisted(() => vi.fn(async () => 1));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
const acesso = vi.hoisted(() => ({ atual: /** @type {any} */ (null) }));
const excluirHistorico = vi.hoisted(() => vi.fn());

vi.mock("@/services/tarefasMapaService", () => ({
  atualizarTarefa: vi.fn(),
  excluirTarefa: (...a) => excluirTarefa(...a),
  enviarAnexo: vi.fn(),
  excluirHistorico: (...a) => excluirHistorico(...a),
  listarTodosGrupos: vi.fn(async () => []),
  listarTodosTipos: vi.fn(async () => []),
  listarUsuarios: vi.fn(async () => []),
  listarPermissoes: vi.fn(async () => []),
}));
vi.mock("@/lib/tarefas/permissoesDaTarefa", () => ({
  useAcessoATarefas: () => acesso.atual,
  podeAgirNaTarefa: (_t, a) => Boolean(a?.gerencia),
  ehMinhaTarefa: () => false,
}));
vi.mock("@/services/tarefasAcoesService", () => ({
  executarAcaoTarefa: vi.fn(),
  listarComentariosTarefa: vi.fn(async () => []),
  comentarTarefa: vi.fn(),
  excluirAnexoTarefa: vi.fn(),
  acoesAguardandoDaTarefa: vi.fn(async () => []),
  mensagemDoErroDaTarefa: () => "",
}));
vi.mock("@/services/mapaCacheService", () => ({
  getMapaCachedData: (...a) => getMapaCachedData(...a),
  refreshMapaCacheEntry: (...a) => refreshMapaCacheEntry(...a),
  updateMapaCachedData: vi.fn(async () => undefined),
}));
vi.mock("@/hooks/usePodeExcluirEventoTarefa", () => ({ usePodeExcluirEventoTarefa: () => true }));
vi.mock("@/services/sincronizacaoService", async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  descartarRegistroNaoEnviado: (...a) => descartarRegistroNaoEnviado(...a),
}));
vi.mock("@/lib/offline/offlineEntityRuntime", async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  listarItensDaFilaDeEntidades: async () => fila.itens,
  removerRegistroDosCachesOffline: (...a) => removerRegistroDosCachesOffline(...a),
}));
vi.mock("@/lib/maikeConfirmar", async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  confirmarExclusao: (...a) => confirmarExclusao(...a),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/mapa/FormularioTarefaMapa", async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return { ...real, default: () => <div data-testid="formulario-tarefa" /> };
});

const { LancLoteDialogo } = await import("@/components/lotes/LancamentoLoteUi");
const { default: DetalhesTarefaMapa } = await import("@/components/mapa/DetalhesTarefaMapa");

const largura = (w) => {
  window.matchMedia = /** @type {any} */ ((q) => {
    const min = /min-width:\s*(\d+)px/.exec(q);
    const max = /max-width:\s*(\d+)px/.exec(q);
    const matches = (!min || w >= Number(min[1])) && (!max || w <= Number(max[1]));
    return { matches, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
};
const original = window.matchMedia;

const TAREFA = Object.freeze({
  id: "t1",
  empresa_id: "emp-1",
  titulo: "Consertar cerca",
  tipo: "Manutenção",
  status: "Pendente",
  prioridade: "Alta",
  area_nome: "Pasto 04",
  data_pedido: "2026-11-10",
  data_prevista: "2026-11-18",
});
const CRIACAO = { id: "ht-1", empresa_id: "emp-1", tarefa_id: "t1", evento: "Criação", descricao: "Tarefa criada.", data_evento: "2026-11-10T12:00:00.000Z" };
const INICIO = { id: "ht-2", empresa_id: "emp-1", tarefa_id: "t1", evento: "Início", descricao: "Começou.", data_evento: "2026-11-12T12:00:00.000Z" };

/** Como o cliente HTTP entrega a recusa do servidor: o código dele em `cause.code`. */
const recusa409 = () =>
  new ApiError(API_ERROR_CODES.OPERATION_FAILED, {
    operation: "deleteLancamento",
    resource: "LancamentoTarefa",
    cause: { code: "TAREFA_COM_EXECUCAO", message: "esta tarefa já teve execução", request_id: "r1" },
  });

let qc;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  largura(1280);
  getMapaCachedData.mockResolvedValue([]);
  refreshMapaCacheEntry.mockResolvedValue([CRIACAO]);
  acesso.atual = { usuarioId: "u-chefe", nomeUsuario: "Chefe", gerencia: true, podeCriar: true, podeExcluir: true };
  fila.itens = [];
  excluirTarefa.mockReset();
  excluirTarefa.mockResolvedValue(undefined);
  excluirHistorico.mockReset();
  descartarRegistroNaoEnviado.mockClear();
  removerRegistroDosCachesOffline.mockClear();
  confirmarExclusao.mockClear();
  Object.values(toast).forEach((f) => f.mockReset());
});
afterEach(() => {
  cleanup();
  window.matchMedia = original;
});

const montar = (props = {}) =>
  render(
    <QueryClientProvider client={qc}>
      <LancLoteDialogo open onOpenChange={() => {}} titulo="Detalhes da tarefa" largo somenteLeitura popupDesde="tablet">
        <DetalhesTarefaMapa tarefa={TAREFA} hoje="2026-11-15" {...props} />
      </LancLoteDialogo>
    </QueryClientProvider>,
  );
const esperarEventos = () => screen.findByRole("list", { name: "Últimos eventos da tarefa" });
const excluir = () => within(screen.getByRole("group", { name: "Ações da tarefa" })).getByRole("button", { name: "Excluir" });
const tocarExcluir = () => act(async () => { fireEvent.click(excluir()); });

const PAUSA = { id: "ht-3", empresa_id: "emp-1", tarefa_id: "t1", evento: "Pausa", descricao: "Parou.", data_evento: "2026-11-13T12:00:00.000Z" };
const EDICAO = { id: "ht-4", empresa_id: "emp-1", tarefa_id: "t1", evento: "Edição", descricao: "Mudou o prazo.", data_evento: "2026-11-14T12:00:00.000Z" };
const COM_EXECUCAO = "Essa tarefa já foi feita (tem execução). Ela não pode ser apagada, só cancelada.";

/** O servidor recusa e, ao reler, o histórico dele mostra `doServidor` (a tela tinha uma cópia velha). */
const servidorRecusaComHistorico = (doServidor) => {
  excluirTarefa.mockImplementationOnce(async () => {
    refreshMapaCacheEntry.mockResolvedValue(doServidor);
    throw recusa409();
  });
};
/** Apagar um evento pelo painel: o servidor passa a devolver `depois`. */
const apagarEventoDevolve = (depois) => {
  excluirHistorico.mockImplementationOnce(async () => {
    refreshMapaCacheEntry.mockResolvedValue(depois);
  });
};
const recusaMostrada = async () => {
  await tocarExcluir();
  await waitFor(() => expect(toast.warning).toHaveBeenCalledTimes(1));
  expect(toast.warning.mock.calls[0][0]).toBe(COM_EXECUCAO);
  expect(excluirTarefa).toHaveBeenCalledTimes(1);
};
const abrirHistorico = async () => {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Ver histórico" })); });
  return screen.findByRole("dialog", { name: /Histórico da tarefa/i });
};
const apagarUltimoEvento = async (janela, evento) => {
  await within(janela).findByText(evento);
  const [primeiro] = within(janela).getAllByRole("button", { name: "Excluir" });
  await act(async () => { fireEvent.click(primeiro); });
  await waitFor(() => expect(within(janela).queryByText(evento)).toBeNull());
  // Fecha o histórico e volta ao detalhe da tarefa (o mesmo detalhe, sem reabrir).
  await act(async () => { fireEvent.click(within(janela).getAllByRole("button", { name: "Fechar" })[0]); });
  await waitFor(() => expect(screen.queryByRole("dialog", { name: /Histórico da tarefa/i })).toBeNull());
};

describe("TH-01 o histórico de execução foi apagado", () => {
  it("depois da recusa, o 'Excluir' volta a perguntar ao servidor e a tarefa sai", async () => {
    servidorRecusaComHistorico([INICIO, CRIACAO]);
    apagarEventoDevolve([CRIACAO]);
    const onExcluida = vi.fn();
    montar({ onExcluida });
    await esperarEventos();
    await recusaMostrada();
    const janela = await abrirHistorico();
    await apagarUltimoEvento(janela, "Início");
    expect(excluirHistorico).toHaveBeenCalledWith("ht-2");
    await tocarExcluir();
    await waitFor(() => expect(excluirTarefa).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onExcluida).toHaveBeenCalledTimes(1));
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("Tarefa excluída.");
  });
});

describe("TH-02 ainda sobra execução no histórico", () => {
  it("o 'Excluir' continua explicando sem chamar o servidor", async () => {
    servidorRecusaComHistorico([PAUSA, INICIO, CRIACAO]);
    apagarEventoDevolve([INICIO, CRIACAO]);
    montar();
    await esperarEventos();
    await recusaMostrada();
    const janela = await abrirHistorico();
    await apagarUltimoEvento(janela, "Pausa");
    await tocarExcluir();
    expect(excluirTarefa).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledTimes(2);
    expect(toast.warning.mock.calls[1][0]).toBe(COM_EXECUCAO);
  });
});

describe("TH-03 o evento apagado não é de execução", () => {
  it("a recusa guardada continua", async () => {
    servidorRecusaComHistorico([EDICAO, CRIACAO]);
    apagarEventoDevolve([CRIACAO]);
    montar();
    await esperarEventos();
    await recusaMostrada();
    const janela = await abrirHistorico();
    await apagarUltimoEvento(janela, "Edição");
    await tocarExcluir();
    expect(excluirTarefa).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledTimes(2);
  });
});
