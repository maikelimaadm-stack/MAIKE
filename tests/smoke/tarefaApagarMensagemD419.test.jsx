// @vitest-environment jsdom
/**
 * D-PROD-419 — apagar a tarefa explica o motivo quando não pode.
 *
 * Em produção (2026-12-01) o DELETE da tarefa devolveu 409 `TAREFA_COM_EXECUCAO` (a pessoa tentou 5 vezes) e 404
 * numa tarefa que só existia no celular; a tela dizia "Não foi possível concluir a operação.".
 *
 *  TA-01 tarefa com execução no histórico: "Excluir" não chama o servidor; explica e oferece "Cancelar tarefa",
 *        que abre a janela do motivo
 *  TA-02 o servidor recusa com 409 (a tela tinha dados velhos): explica; o toque seguinte não chama de novo
 *  TA-03 404 e a criação da tarefa está na fila do celular: sai da fila (o "Excluir" da sincronização) e avisa
 *  TA-04 404 sem criação na fila: sai da cópia do celular e avisa "já tinha sido apagada"
 *  TA-05 tarefa cancelada: explica sem oferecer "Cancelar"
 *  TA-06 o serviço: a mesma lista de eventos de execução do servidor; outros erros sobem como antes
 * Dados sintéticos.
 */
import React from "react";
import { readFileSync } from "node:fs";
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

vi.mock("@/services/tarefasMapaService", () => ({
  atualizarTarefa: vi.fn(),
  excluirTarefa: (...a) => excluirTarefa(...a),
  enviarAnexo: vi.fn(),
  excluirHistorico: vi.fn(),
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
}));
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
const servico = await import("@/services/exclusaoDeTarefaService");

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
const recusa404 = () =>
  new ApiError(API_ERROR_CODES.ATTACHMENT_OWNER_INVALID, {
    operation: "deleteLancamento",
    resource: "LancamentoTarefa",
    cause: { code: "ATTACHMENT_OWNER_INVALID", message: "o registro não existe", request_id: "r2" },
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

describe("TA-01 tarefa com execução no histórico", () => {
  it("não chama o servidor; explica e oferece 'Cancelar tarefa', que abre a janela do motivo", async () => {
    refreshMapaCacheEntry.mockResolvedValue([INICIO, CRIACAO]);
    const onExcluida = vi.fn();
    montar({ tarefa: { ...TAREFA, status: "Em Andamento" }, onExcluida });
    await esperarEventos();
    await tocarExcluir();
    expect(confirmarExclusao).not.toHaveBeenCalled();
    expect(excluirTarefa).not.toHaveBeenCalled();
    expect(onExcluida).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    const [mensagem, opcoes] = toast.warning.mock.calls[0];
    expect(mensagem).toBe("Essa tarefa já foi feita (tem execução). Ela não pode ser apagada, só cancelada.");
    expect(opcoes.action.label).toBe("Cancelar tarefa");
    await act(async () => { opcoes.action.onClick(); });
    const janela = await screen.findByRole("dialog", { name: "Cancelar tarefa" });
    expect(within(janela).getByText("Motivo")).toBeTruthy();
  });
});

describe("TA-02 o servidor recusa com 409", () => {
  it("explica (sem 'Não foi possível…'); o toque seguinte não chama de novo", async () => {
    excluirTarefa.mockRejectedValue(recusa409());
    const onExcluida = vi.fn();
    montar({ onExcluida });
    await esperarEventos();
    await tocarExcluir();
    await waitFor(() => expect(toast.warning).toHaveBeenCalledTimes(1));
    expect(toast.warning.mock.calls[0][0]).toBe("Essa tarefa já foi feita (tem execução). Ela não pode ser apagada, só cancelada.");
    expect(toast.warning.mock.calls[0][1].action.label).toBe("Cancelar tarefa");
    expect(toast.error).not.toHaveBeenCalled();
    expect(onExcluida).not.toHaveBeenCalled();
    expect(excluirTarefa).toHaveBeenCalledTimes(1);
    await tocarExcluir();
    expect(excluirTarefa).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledTimes(2);
  });
});

describe("TA-03 404 com a criação na fila do celular", () => {
  it("sai da fila pelo mesmo 'Excluir' da sincronização e a tela fecha", async () => {
    excluirTarefa.mockRejectedValue(recusa404());
    fila.itens = [
      { id: 3, entidade: "LancamentoTarefa", operacao: "create", registroId: "outra", situacao: "recusado" },
      { id: 7, entidade: "LancamentoTarefa", operacao: "create", registroId: "t1", situacao: "recusado" },
    ];
    const onExcluida = vi.fn();
    montar({ onExcluida });
    await esperarEventos();
    await tocarExcluir();
    await waitFor(() => expect(onExcluida).toHaveBeenCalledTimes(1));
    expect(descartarRegistroNaoEnviado).toHaveBeenCalledWith("cadastro:7");
    expect(removerRegistroDosCachesOffline).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Essa tarefa ainda não tinha sido enviada. Ela foi apagada do celular.");
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("TA-04 404 sem criação na fila", () => {
  it("sai da cópia do celular e avisa que já tinha sido apagada", async () => {
    excluirTarefa.mockRejectedValue(recusa404());
    const onExcluida = vi.fn();
    montar({ onExcluida });
    await esperarEventos();
    await tocarExcluir();
    await waitFor(() => expect(onExcluida).toHaveBeenCalledTimes(1));
    expect(removerRegistroDosCachesOffline).toHaveBeenCalledWith("LancamentoTarefa", "t1");
    expect(descartarRegistroNaoEnviado).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith("Essa tarefa já tinha sido apagada.");
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("TA-05 tarefa cancelada", () => {
  it("explica sem oferecer 'Cancelar tarefa'", async () => {
    refreshMapaCacheEntry.mockResolvedValue([{ ...INICIO, id: "ht-3", evento: "Cancelamento", descricao: "Não precisa mais." }, CRIACAO]);
    montar({ tarefa: { ...TAREFA, status: "Cancelada" } });
    await esperarEventos();
    await tocarExcluir();
    expect(excluirTarefa).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledWith("Essa tarefa já foi feita (tem execução). Ela não pode ser apagada. Ela já está cancelada.");
  });
});

describe("TA-06 o serviço", () => {
  it("os eventos de execução são os do servidor", () => {
    const regras = readFileSync("backend/src/modules/lancamentosTarefa/tarefaRegras.js", "utf8");
    const doServidor = /EVENTOS_DE_EXECUCAO = Object\.freeze\((\[[^\]]*\])\)/.exec(regras)?.[1];
    expect(doServidor && JSON.parse(doServidor.replace(/'/g, '"'))).toEqual([...servico.EVENTOS_DE_EXECUCAO]);
    expect(servico.tarefaTeveExecucao([{ evento: "Criação" }, { evento: "Mudança de Status" }, { evento: "Edição" }])).toBe(false);
    expect(servico.tarefaTeveExecucao([{ evento: "Criação" }, { evento: "Pausa" }])).toBe(true);
    expect(servico.tarefaTeveExecucao(null)).toBe(false);
  });

  it("sem erro: 'excluida'; outro erro sobe como antes", async () => {
    await expect(servico.apagarTarefa("t1")).resolves.toBe("excluida");
    const semInternet = new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, { operation: "deleteLancamento" });
    excluirTarefa.mockRejectedValueOnce(semInternet);
    await expect(servico.apagarTarefa("t1")).rejects.toBe(semInternet);
    expect(removerRegistroDosCachesOffline).not.toHaveBeenCalled();
  });

  it("a tela não diz mais 'Não foi possível concluir a operação.' nem 'anexo' para estas recusas", async () => {
    excluirTarefa.mockRejectedValueOnce(recusa409());
    await expect(servico.apagarTarefa("t1")).resolves.toBe("com_execucao");
    excluirTarefa.mockRejectedValueOnce(recusa404());
    await expect(servico.apagarTarefa("t1")).resolves.toBe("ja_apagada");
  });
});
