/**
 * D-PROD-534 — senha e segurança.
 *  - Usuários: o administrador abre outra conta e, em "Mais opções", redefine a senha (nova duas vezes). Na própria
 *    conta o item não aparece. As senhas não ficam na ficha, nos caches nem nos avisos.
 *  - Minha conta: grupo "Senha e segurança" com "Alterar senha" (atual + nova duas vezes) e "Sair dos outros
 *    aparelhos". Este aparelho continua conectado; sem token novo, entra de novo.
 *    D-PROD-564: no computador o formulário e a confirmação ficam na própria seção (sem janela); no celular cada
 *    ação abre a sua tela, e o ✓ do topo envia o formulário (aqui, o envio do formulário).
 * Páginas reais; só a rede (serviços) e o AuthContext são dublês.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ApiError, API_ERROR_CODES } from "@/apis/_core/ApiError";
import { validarNovaSenhaDigitada } from "@/components/usuarios/DialogoNovaSenha";

const SENHA_ATUAL = "Senha-Atual-Secreta-1";
const SENHA_NOVA = "Senha-Nova-Secreta-2";

const rede = { pagina: vi.fn(), redefinir: vi.fn(), alterar: vi.fn(), sair: vi.fn(), situacao: vi.fn() };
const logoutMock = vi.fn();
const authAtual = { clienteId: "cliente-a", user: { id: "u-eu", login: "eu", full_name: "Eu Mesmo" }, logout: logoutMock };
const toastMock = { success: vi.fn(), error: vi.fn(), message: vi.fn() };

vi.mock("@/lib/AuthContext", () => ({ useAuth: () => authAtual }));
vi.mock("sonner", () => ({
  toast: {
    success: (...a) => toastMock.success(...a),
    error: (...a) => toastMock.error(...a),
    message: (...a) => toastMock.message(...a),
  },
}));
vi.mock("@/services/usuarioAdminService", async (importOriginal) => ({
  ...(await importOriginal()),
  listarContasAcessoPagina: (...a) => rede.pagina(...a),
  redefinirSenhaContaAcesso: (...a) => rede.redefinir(...a),
}));
vi.mock("@/services/sessionService", async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: async () => ({ login: "eu", email: "eu" }),
  alterarMinhaSenha: (...a) => rede.alterar(...a),
  sairDosOutrosAparelhos: (...a) => rede.sair(...a),
}));
vi.mock("@/services/contaService", async (importOriginal) => ({
  ...(await importOriginal()),
  getSituacaoDaExclusao: (...a) => rede.situacao(...a),
}));
vi.mock("../../src/components/usuarios/TabelaContasAcesso", () => ({
  CONTAS_ACESSO_COLUNAS: [{ id: "nome", label: "Nome" }],
  getContaAcessoFieldValue: (item, id) => item[id] ?? "",
  default: ({ contas, onEdit }) => (
    <div data-testid="tabela">
      {contas.map((c) => (
        <button key={c.id} type="button" onClick={() => onEdit(c)}>{`abrir-${c.id}`}</button>
      ))}
    </div>
  ),
}));

import Usuarios from "../../src/pages/Usuarios";
import MinhaConta from "../../src/pages/MinhaConta";

const EU = { id: "u-eu", nome: "Eu Mesmo", login: "eu", email: "eu", ativo: true };
const OUTRO = { id: "u-outro", nome: "Outro", login: "outro", email: "outro", ativo: true };
const pagina = (items) => ({ items, next_cursor: null, has_more: false, total: items.length, limit: 100 });

const PAGINAS = { usuarios: Usuarios, minhaConta: MinhaConta };

const montar = async (qual) => {
  const Pagina = PAGINAS[qual];
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <Pagina />
    </QueryClientProvider>
  );
  return qc;
};

const digitar = (prefixo, { atual, nova, confirmacao }) => {
  if (atual !== undefined) fireEvent.change(screen.getByTestId(`${prefixo}-atual`), { target: { value: atual } });
  fireEvent.change(screen.getByTestId(`${prefixo}-nova`), { target: { value: nova } });
  fireEvent.change(screen.getByTestId(`${prefixo}-confirmacao`), { target: { value: confirmacao } });
  fireEvent.click(screen.getByTestId(`${prefixo}-confirmar`));
};

/** Minha conta: os campos de senha da própria seção (D-PROD-564). Sem `enviar`, o celular usa o ✓ do topo (submit do form). */
const digitarSenha = ({ atual, nova, confirmacao }, { celular = false } = {}) => {
  fireEvent.change(screen.getByTestId("campo-senha-atual"), { target: { value: atual } });
  fireEvent.change(screen.getByTestId("campo-senha-nova"), { target: { value: nova } });
  fireEvent.change(screen.getByTestId("campo-senha-confirmacao"), { target: { value: confirmacao } });
  if (celular) fireEvent.submit(screen.getByTestId("form-alterar-senha"));
  else fireEvent.click(screen.getByTestId("confirmar-alterar-senha"));
};

let midiaOriginal;
const noCelular = () => {
  window.matchMedia = /** @type {any} */ (
    (/** @type {string} */ q) => ({ matches: q.includes("767px"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  );
};

/** Computador (D-PROD-729): a senha e os outros aparelhos ficam na primeira guia. */
const abrirSeguranca = async () => fireEvent.click(await screen.findByRole("tab", { name: /Dados e senha/ }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  midiaOriginal = window.matchMedia;
  Object.values(rede).forEach((f) => f.mockReset());
  Object.values(toastMock).forEach((f) => f.mockReset());
  logoutMock.mockReset();
  rede.pagina.mockResolvedValue(pagina([EU, OUTRO]));
  rede.situacao.mockResolvedValue({ administrador_fazenda: false, ultimo_administrador: false, organizacao_nome: null });
});
afterEach(() => {
  cleanup();
  window.matchMedia = midiaOriginal;
});

describe("D-PROD-534 validação local da senha nova", () => {
  it("exige 8 caracteres, confirmação igual e, com a atual, nova diferente da atual", () => {
    expect(validarNovaSenhaDigitada({ nova: "curta", confirmacao: "curta" })).toMatch(/8 caracteres/);
    expect(validarNovaSenhaDigitada({ nova: SENHA_NOVA, confirmacao: `${SENHA_NOVA}x` })).toMatch(/confirmação/);
    expect(validarNovaSenhaDigitada({ nova: SENHA_NOVA, confirmacao: SENHA_NOVA })).toBeNull();
    expect(validarNovaSenhaDigitada({ pedirAtual: true, atual: "", nova: SENHA_NOVA, confirmacao: SENHA_NOVA })).toMatch(/senha atual/);
    expect(validarNovaSenhaDigitada({ pedirAtual: true, atual: SENHA_NOVA, nova: SENHA_NOVA, confirmacao: SENHA_NOVA })).toMatch(/diferente/);
  });
});

describe("D-PROD-534 Usuários: o administrador redefine a senha", () => {
  it("outra conta: Mais opções › Redefinir senha, nova duas vezes, chama o servidor e não guarda a senha", async () => {
    rede.redefinir.mockResolvedValue({ senha_redefinida: true, sessoes_encerradas: true });
    const qc = await montar("usuarios");
    fireEvent.click(await screen.findByRole("button", { name: "abrir-u-outro" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mais opções" }));
    fireEvent.click(await screen.findByText("Redefinir senha"));
    await screen.findByTestId("dialogo-redefinir-senha");

    digitar("dialogo-redefinir-senha", { nova: SENHA_NOVA, confirmacao: "outra-coisa-9" });
    expect(await screen.findByTestId("dialogo-redefinir-senha-erro")).toHaveTextContent(/confirmação/);
    expect(rede.redefinir).not.toHaveBeenCalled();

    digitar("dialogo-redefinir-senha", { nova: SENHA_NOVA, confirmacao: SENHA_NOVA });
    await waitFor(() => expect(rede.redefinir).toHaveBeenCalledTimes(1));
    expect(rede.redefinir).toHaveBeenCalledWith("u-outro", { nova_senha: SENHA_NOVA, confirmacao_senha: SENHA_NOVA });
    await waitFor(() => expect(screen.queryByTestId("dialogo-redefinir-senha")).toBeNull());
    expect(toastMock.success).toHaveBeenCalledTimes(1);
    expect(logoutMock).not.toHaveBeenCalled();

    const guardado = JSON.stringify({
      queries: qc.getQueryCache().getAll().map((q) => q.state.data ?? null),
      mutacoes: qc.getMutationCache().getAll().map((m) => m.state.variables ?? null),
      toasts: [...toastMock.success.mock.calls, ...toastMock.error.mock.calls],
    });
    expect(guardado).not.toContain(SENHA_NOVA);
  });

  it("erro do servidor aparece no diálogo e não fecha", async () => {
    rede.redefinir.mockRejectedValue(new ApiError(API_ERROR_CODES.TENANT_ADMIN_REQUIRED, { operation: "redefinirSenhaUsuario", resource: "Usuarios" }));
    await montar("usuarios");
    fireEvent.click(await screen.findByRole("button", { name: "abrir-u-outro" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mais opções" }));
    fireEvent.click(await screen.findByText("Redefinir senha"));
    digitar("dialogo-redefinir-senha", { nova: SENHA_NOVA, confirmacao: SENHA_NOVA });
    expect(await screen.findByTestId("dialogo-redefinir-senha-erro")).toBeTruthy();
    expect(screen.getByTestId("dialogo-redefinir-senha")).toBeTruthy();
  });

  it("a própria conta não tem Redefinir senha (troca em Minha conta)", async () => {
    await montar("usuarios");
    fireEvent.click(await screen.findByRole("button", { name: "abrir-u-eu" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mais opções" }));
    await screen.findByText("Imprimir");
    expect(screen.queryByText("Redefinir senha")).toBeNull();
  });
});

describe("D-PROD-534 Minha conta: Senha e segurança", () => {
  it("computador: a seção mostra o formulário e 'Sair dos outros aparelhos' à vista, para qualquer usuário", async () => {
    await montar("minhaConta");
    await abrirSeguranca();
    expect(await screen.findByTestId("bloco-senha-seguranca")).toBeTruthy();
    expect(screen.getByTestId("campo-senha-atual")).toHaveAttribute("type", "password");
    expect(screen.getByTestId("confirmar-alterar-senha")).toHaveTextContent("Alterar senha");
    expect(screen.getByTestId("botao-sair-outros-aparelhos")).toHaveTextContent("Sair dos outros aparelhos");
    expect(document.querySelector("[role='dialog']")).toBeNull();
  });

  it("celular: o grupo aparece com as duas linhas", async () => {
    noCelular();
    await montar("minhaConta");
    expect(await screen.findByTestId("bloco-senha-seguranca")).toBeTruthy();
    expect(screen.getByTestId("botao-alterar-senha")).toHaveTextContent("Alterar senha");
    expect(screen.getByTestId("botao-sair-outros-aparelhos")).toHaveTextContent("Sair dos outros aparelhos");
  });

  it("Alterar senha: atual + nova duas vezes; este aparelho continua (sem logout), o aviso aparece e os campos ficam limpos", async () => {
    rede.alterar.mockResolvedValue({ tokenTrocado: true });
    await montar("minhaConta");
    await abrirSeguranca();
    digitarSenha({ atual: SENHA_ATUAL, nova: SENHA_NOVA, confirmacao: "diferente-123" });
    expect(await screen.findByTestId("erro-alterar-senha")).toHaveTextContent(/confirmação/);
    expect(rede.alterar).not.toHaveBeenCalled();

    digitarSenha({ atual: SENHA_ATUAL, nova: SENHA_NOVA, confirmacao: SENHA_NOVA });
    await waitFor(() => expect(rede.alterar).toHaveBeenCalledWith({ senhaAtual: SENHA_ATUAL, novaSenha: SENHA_NOVA, confirmacao: SENHA_NOVA }));
    expect(await screen.findByTestId("aviso-seguranca")).toHaveTextContent(/outros aparelhos foram desconectados/);
    expect(logoutMock).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain(SENHA_NOVA);
    for (const id of ["campo-senha-atual", "campo-senha-nova", "campo-senha-confirmacao"]) {
      expect(screen.getByTestId(id)).toHaveValue("");
    }
  });

  it("celular: Alterar senha abre a sua tela sem botão embaixo; o envio do formulário (✓ do topo) troca a senha e volta para a lista", async () => {
    noCelular();
    rede.alterar.mockResolvedValue({ tokenTrocado: true });
    await montar("minhaConta");
    fireEvent.click(await screen.findByTestId("botao-alterar-senha"));
    expect(await screen.findByTestId("tela-senha")).toBeTruthy();
    expect(screen.queryByTestId("confirmar-alterar-senha")).toBeNull();
    expect(screen.getByTestId("form-alterar-senha")).toHaveAttribute("id", "form-alterar-senha");
    digitarSenha({ atual: SENHA_ATUAL, nova: SENHA_NOVA, confirmacao: SENHA_NOVA }, { celular: true });
    await waitFor(() => expect(rede.alterar).toHaveBeenCalledWith({ senhaAtual: SENHA_ATUAL, novaSenha: SENHA_NOVA, confirmacao: SENHA_NOVA }));
    expect(await screen.findByTestId("aviso-seguranca")).toHaveTextContent(/outros aparelhos foram desconectados/);
    expect(screen.queryByTestId("tela-senha")).toBeNull();
    expect(screen.getByTestId("botao-alterar-senha")).toBeTruthy();
  });

  it("Alterar senha com a atual errada: a mensagem do servidor fica no bloco", async () => {
    rede.alterar.mockRejectedValue(new ApiError(API_ERROR_CODES.USUARIO_SENHA_ATUAL_INVALIDA, { operation: "alterarSenha", resource: "SessaoNativa" }));
    await montar("minhaConta");
    await abrirSeguranca();
    digitarSenha({ atual: "errada-123", nova: SENHA_NOVA, confirmacao: SENHA_NOVA });
    expect(await screen.findByTestId("erro-alterar-senha")).toHaveTextContent(/senha atual/);
    expect(logoutMock).not.toHaveBeenCalled();
  });

  it("sem token novo para este aparelho, entra de novo (logout)", async () => {
    rede.alterar.mockResolvedValue({ tokenTrocado: false });
    await montar("minhaConta");
    await abrirSeguranca();
    digitarSenha({ atual: SENHA_ATUAL, nova: SENHA_NOVA, confirmacao: SENHA_NOVA });
    await waitFor(() => expect(logoutMock).toHaveBeenCalledTimes(1));
  });

  it("Sair dos outros aparelhos (computador): confirma no próprio bloco, chama o servidor e mantém este aparelho", async () => {
    rede.sair.mockResolvedValue({ tokenTrocado: true });
    await montar("minhaConta");
    await abrirSeguranca();
    fireEvent.click(await screen.findByTestId("botao-sair-outros-aparelhos"));
    expect(screen.getByTestId("confirmacao-sair-outros")).toHaveTextContent(/Este continua conectado/);
    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(rede.sair).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("confirmar-sair-outros"));
    await waitFor(() => expect(rede.sair).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("aviso-seguranca")).toHaveTextContent(/este continua conectado/);
    expect(logoutMock).not.toHaveBeenCalled();
  });

  it("Sair dos outros aparelhos (computador): Cancelar volta sem chamar o servidor", async () => {
    await montar("minhaConta");
    await abrirSeguranca();
    fireEvent.click(await screen.findByTestId("botao-sair-outros-aparelhos"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByTestId("confirmacao-sair-outros")).toBeNull();
    expect(rede.sair).not.toHaveBeenCalled();
  });

  it("Sair dos outros aparelhos (celular): a tela tem a ação num botão largo; o erro do servidor fica na tela", async () => {
    noCelular();
    rede.sair.mockRejectedValue(new Error("falha"));
    await montar("minhaConta");
    fireEvent.click(await screen.findByTestId("botao-sair-outros-aparelhos"));
    expect(await screen.findByTestId("tela-sair")).toBeTruthy();
    fireEvent.click(screen.getByTestId("confirmar-sair-outros"));
    expect(await screen.findByTestId("erro-sair-outros")).toBeTruthy();
    expect(screen.getByTestId("tela-sair")).toBeTruthy();
    expect(logoutMock).not.toHaveBeenCalled();
  });
});
