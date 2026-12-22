/**
 * D-PROD-567 (auditoria 07, itens 2, 10 e 15) — Minha conta:
 *  - o dono não consegue mandar "Excluir conta" (o servidor daria 409): a tela mostra o motivo e, no celular, leva a
 *    "Excluir organização";
 *  - antes de excluir a conta ou a organização, a fila de envio é conferida e, com pendências, a pessoa confirma;
 *  - o aviso do único administrador mostra o caminho real (sem "peça ao suporte").
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MobileShellProvider } from "@/lib/mobileShellContext";

const logoutMock = vi.fn();
const rede = { situacao: vi.fn(), conta: vi.fn(), org: vi.fn(), transf: vi.fn() };
const fila = { pendentes: vi.fn(async () => 0) };
const pergunta = { confirmar: vi.fn(async () => false) };

vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { full_name: "Maria" }, logout: logoutMock }) }));
vi.mock("@/services/contaService", async (importOriginal) => ({
  ...(await importOriginal()),
  getSituacaoDaExclusao: (...a) => rede.situacao(...a),
  excluirMinhaConta: (...a) => rede.conta(...a),
  excluirOrganizacao: (...a) => rede.org(...a),
  transferirPropriedade: (...a) => rede.transf(...a),
}));
vi.mock("@/services/sairComPendencias", () => ({ pendentesAoSair: (...a) => fila.pendentes(...a) }));
vi.mock("@/lib/maikeConfirmar", () => ({ confirmar: (...a) => pergunta.confirmar(...a) }));

const { default: MinhaConta, avisoDeExcluirComPendencias } = await import("../../src/pages/MinhaConta");
const { getApiErrorMessage, ApiError, API_ERROR_CODES } = await import("@/apis/_core/ApiError");

const DONO = {
  administrador_fazenda: true,
  ultimo_administrador: true,
  organizacao_nome: "Fazenda Boa",
  dono: { id: "u-maria", nome: "Maria" },
  eh_dono: true,
  usuarios_candidatos: [],
};
const USUARIO = { administrador_fazenda: false, ultimo_administrador: false, organizacao_nome: null, dono: { id: "u-c", nome: "Carlos" }, eh_dono: false, usuarios_candidatos: [] };

const montar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MobileShellProvider>
        <MinhaConta />
      </MobileShellProvider>
    </QueryClientProvider>
  );
};

let midiaOriginal;
const noCelular = () => {
  window.matchMedia = /** @type {any} */ (
    (/** @type {string} */ q) => ({ matches: q.includes("767px"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  );
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  logoutMock.mockReset();
  Object.values(rede).forEach((f) => f.mockReset());
  fila.pendentes.mockReset().mockResolvedValue(0);
  pergunta.confirmar.mockReset().mockResolvedValue(false);
  window.sessionStorage.clear();
  midiaOriginal = window.matchMedia;
});
afterEach(() => {
  cleanup();
  window.matchMedia = midiaOriginal;
});

describe("dono: Excluir conta não fica liberado", () => {
  it("computador: aviso com o motivo, campos e botão desativados", async () => {
    rede.situacao.mockResolvedValue(DONO);
    montar();
    fireEvent.click(await screen.findByRole("tab", { name: /Excluir minha conta/ }));
    expect((await screen.findByTestId("aviso-dono")).textContent).toMatch(/o dono exclui a organização/);
    expect(screen.queryByTestId("aviso-ultimo-admin")).toBeNull();
    expect(screen.getByTestId("marcar-excluir-conta")).toBeDisabled();
    expect(screen.getByTestId("campo-confirmar-conta")).toBeDisabled();
    expect(screen.getByTestId("confirmar-excluir-conta")).toBeDisabled();
  });

  it("celular: a tela Excluir conta mostra o motivo e leva a Excluir organização", async () => {
    noCelular();
    rede.situacao.mockResolvedValue(DONO);
    montar();
    const linha = await screen.findByTestId("botao-excluir-conta");
    await waitFor(() => expect(linha).not.toBeDisabled());
    fireEvent.click(linha);
    expect(await screen.findByTestId("tela-excluir-conta")).toBeInTheDocument();
    expect(screen.getByTestId("aviso-dono")).toBeInTheDocument();
    expect(screen.getByTestId("confirmar-excluir-conta")).toBeDisabled();
    fireEvent.click(screen.getByTestId("ir-excluir-organizacao"));
    expect(await screen.findByTestId("tela-excluir-organizacao")).toBeInTheDocument();
    expect(screen.getByTestId("confirmar-excluir-organizacao")).toBeInTheDocument();
  });
});

describe("fila de envio antes de excluir", () => {
  const prepararConta = async () => {
    rede.situacao.mockResolvedValue(USUARIO);
    montar();
    fireEvent.click(await screen.findByRole("tab", { name: /Excluir minha conta/ }));
    fireEvent.click(await screen.findByTestId("marcar-excluir-conta"));
    fireEvent.change(screen.getByTestId("campo-confirmar-conta"), { target: { value: "EXCLUIR" } });
  };

  it("sem pendências: exclui direto, sem perguntar", async () => {
    rede.conta.mockResolvedValue({ excluida: true });
    await prepararConta();
    fireEvent.click(screen.getByTestId("confirmar-excluir-conta"));
    await waitFor(() => expect(logoutMock).toHaveBeenCalledTimes(1));
    expect(pergunta.confirmar).not.toHaveBeenCalled();
    expect(rede.conta).toHaveBeenCalledWith("EXCLUIR");
  });

  it("com pendências e a pessoa desiste: avisa quantos e não exclui", async () => {
    fila.pendentes.mockResolvedValue(3);
    await prepararConta();
    fireEvent.click(screen.getByTestId("confirmar-excluir-conta"));
    await waitFor(() => expect(pergunta.confirmar).toHaveBeenCalledTimes(1));
    expect(pergunta.confirmar.mock.calls[0][0].descricao).toBe(avisoDeExcluirComPendencias(3));
    expect(pergunta.confirmar.mock.calls[0][0].descricao).toMatch(/3 registros feitos neste aparelho ainda não chegaram/);
    await waitFor(() => expect(screen.getByTestId("confirmar-excluir-conta")).not.toBeDisabled());
    expect(rede.conta).not.toHaveBeenCalled();
    expect(logoutMock).not.toHaveBeenCalled();
  });

  it("com pendências e a pessoa confirma: exclui a organização", async () => {
    fila.pendentes.mockResolvedValue(1);
    pergunta.confirmar.mockResolvedValue(true);
    rede.org.mockResolvedValue({ organizacao_excluida: true });
    rede.situacao.mockResolvedValue(DONO);
    montar();
    fireEvent.click(await screen.findByRole("tab", { name: /Organização/ }));
    fireEvent.click(await screen.findByTestId("marcar-excluir-organizacao"));
    fireEvent.change(screen.getByTestId("campo-nome-organizacao"), { target: { value: "Fazenda Boa" } });
    fireEvent.click(screen.getByTestId("confirmar-excluir-organizacao"));
    await waitFor(() => expect(logoutMock).toHaveBeenCalledTimes(1));
    expect(pergunta.confirmar.mock.calls[0][0].descricao).toMatch(/^1 registro feito neste aparelho ainda não chegou/);
    expect(rede.org).toHaveBeenCalledWith("Fazenda Boa", { guardar30Dias: true });
  });
});

describe("único administrador: caminho real, sem suporte", () => {
  it("o aviso da tela e a mensagem do servidor não mandam pedir ao suporte", async () => {
    rede.situacao.mockResolvedValue({ ...USUARIO, administrador_fazenda: true, ultimo_administrador: true });
    montar();
    fireEvent.click(await screen.findByRole("tab", { name: /Excluir minha conta/ }));
    const aviso = await screen.findByTestId("aviso-ultimo-admin");
    expect(aviso.textContent).toMatch(/peça ao dono da organização/);
    expect(aviso.textContent).not.toMatch(/suporte/);
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.CONTA_ULTIMO_ADMINISTRADOR))).not.toMatch(/suporte/);
  });
});
