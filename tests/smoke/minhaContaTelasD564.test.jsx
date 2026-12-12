/**
 * D-PROD-564 — as telas da Minha conta.
 *  - computador: duas colunas; à esquerda quem está na conta e as quatro seções, à direita a seção escolhida com os
 *    campos à vista (sem janela);
 *  - celular: a lista; cada linha com seta abre a sua tela no lugar da lista e publica o topo (✕, título e, só na
 *    senha, o ✓ do formulário); o ✕ (onBack) volta para a lista; a lista não publica nada;
 *  - os botões de exclusão ficam desativados até a marcação e a palavra (ou o nome);
 *  - "Excluir conta" no lugar de "Excluir minha conta".
 * Página real; só a rede e o AuthContext são dublês.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { MobileShellProvider, useMobileShellState } from "@/lib/mobileShellContext";

const rede = { situacao: vi.fn(), conta: vi.fn(), org: vi.fn(), transf: vi.fn() };
const logoutMock = vi.fn();

vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { full_name: "Maria", email: "maria@exemplo.com" }, logout: logoutMock }) }));
vi.mock("@/services/contaService", async (importOriginal) => ({
  ...(await importOriginal()),
  getSituacaoDaExclusao: (...a) => rede.situacao(...a),
  excluirMinhaConta: (...a) => rede.conta(...a),
  excluirOrganizacao: (...a) => rede.org(...a),
  transferirPropriedade: (...a) => rede.transf(...a),
}));

import MinhaConta from "../../src/pages/MinhaConta";

const SITUACAO_DONO = {
  administrador_fazenda: true,
  ultimo_administrador: false,
  organizacao_nome: "Sítio Boa",
  dono: { id: "u-maria", nome: "Maria" },
  eh_dono: true,
  usuarios_candidatos: [{ id: "u-ana", nome: "Ana", papel_tenant: "usuario" }],
};
/** Administrador que não é o dono: só ele (e quem não é administrador) exclui a própria conta (D-PROD-567). */
const SITUACAO_ADMIN = { ...SITUACAO_DONO, eh_dono: false, organizacao_nome: null, dono: { id: "u-carlos", nome: "Carlos" }, usuarios_candidatos: [] };
const SITUACAO_SEM_DONO = { administrador_fazenda: false, ultimo_administrador: false, organizacao_nome: null };

/** Mostra o que a tela publicou para o topo do celular e deixa tocar no ✕ (o mesmo onBack do Layout). */
function TopoDeTeste() {
  const { listChrome, record } = useMobileShellState();
  return (
    <div data-testid="topo" data-lista={listChrome ? "sim" : "nao"} data-titulo={record?.title ?? ""} data-form={record?.formId ?? ""} data-editando={record?.editing ? "sim" : "nao"}>
      {record ? <button type="button" onClick={() => record.onBack?.()} data-testid="topo-fechar">✕</button> : null}
    </div>
  );
}

const montar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MobileShellProvider>
        <TopoDeTeste />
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

/** Celular: a linha "Excluir conta" só abre depois de a situação chegar (antes fica desativada). */
const abrirExcluirConta = async () => {
  const linha = await screen.findByTestId("botao-excluir-conta");
  await waitFor(() => expect(linha.disabled).toBe(false));
  fireEvent.click(linha);
};

beforeEach(() => {
  midiaOriginal = window.matchMedia;
  logoutMock.mockReset();
  Object.values(rede).forEach((f) => f.mockReset());
});
afterEach(() => {
  cleanup();
  window.matchMedia = midiaOriginal;
});

describe("D-PROD-564 computador: duas colunas com os campos à vista", () => {
  it("à esquerda, quem está na conta e só as quatro seções; a seção escolhida mostra os campos sem janela", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    await screen.findByTestId("secao-organizacao");
    const menu = screen.getByRole("navigation", { name: "Seções da conta" });
    expect(menu.textContent).toContain("Maria");
    expect(menu.textContent).toContain("maria@exemplo.com");
    expect([...menu.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Perfil", "Senha e segurança", "Organização", "Excluir"]);

    // Perfil (a primeira): nome, e-mail e função.
    expect(screen.getByTestId("secao-perfil")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("funcao-na-conta").textContent).toContain("Administrador");

    fireEvent.click(screen.getByTestId("secao-senha"));
    expect(screen.getByTestId("campo-senha-atual")).toBeTruthy();
    expect(screen.getByTestId("campo-senha-nova")).toBeTruthy();
    expect(screen.getByTestId("campo-senha-confirmacao")).toBeTruthy();
    expect(screen.getByTestId("confirmar-alterar-senha")).toBeTruthy();
    expect(screen.queryByTestId("funcao-na-conta")).toBeNull();

    fireEvent.click(screen.getByTestId("secao-organizacao"));
    expect(screen.getByTestId("bloco-dono")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Novo dono" })).toBeTruthy();
    expect(screen.getByTestId("campo-nome-transferencia")).toBeTruthy();

    fireEvent.click(screen.getByTestId("secao-excluir"));
    expect(screen.getByTestId("bloco-excluir-organizacao").textContent).toContain("Esta ação não pode ser desfeita.");
    expect(screen.getByTestId("bloco-excluir-conta").textContent).toContain("Usuário removido");
    expect(screen.getByTestId("bloco-excluir-organizacao").textContent).toContain("Os registros da organização não são apagados agora.");

    // Sem janelas, sem linhas de abrir telas e sem publicar topo do celular.
    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(screen.queryByTestId("botao-alterar-senha")).toBeNull();
    expect(screen.getByTestId("topo")).toHaveAttribute("data-lista", "nao");

    // O main do Layout não rola: a própria conta rola, para as confirmações de baixo não ficarem cortadas.
    expect(screen.getByTestId("minha-conta").parentElement).toHaveClass("mk-conta-rolagem");
  });

  it("sem dono, a seção Organização não aparece", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_SEM_DONO);
    montar();
    await waitFor(() => expect(rede.situacao).toHaveBeenCalled());
    const menu = screen.getByRole("navigation", { name: "Seções da conta" });
    expect([...menu.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Perfil", "Senha e segurança", "Excluir"]);
  });
});

describe("D-PROD-564 celular: a lista e uma tela para cada linha", () => {
  const TELAS = [
    { linha: "botao-alterar-senha", tela: "tela-senha", titulo: "Alterar senha", form: "form-alterar-senha" },
    { linha: "botao-sair-outros-aparelhos", tela: "tela-sair", titulo: "Sair dos outros aparelhos", form: "" },
    { linha: "linha-transferir-propriedade", tela: "tela-transferir", titulo: "Transferir propriedade", form: "" },
    { linha: "botao-excluir-organizacao", tela: "tela-excluir-organizacao", titulo: "Excluir organização", form: "" },
    { linha: "botao-excluir-conta", tela: "tela-excluir-conta", titulo: "Excluir conta", form: "" },
  ];

  it("a lista não publica topo; cada linha abre a sua tela no lugar da lista, com o título no topo; o ✕ volta", async () => {
    noCelular();
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    await screen.findByTestId("voce-e-dono");
    expect(screen.getByTestId("topo")).toHaveAttribute("data-lista", "nao");
    expect(screen.queryByTestId("topo-fechar")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Seções da conta" })).toBeNull();

    for (const { linha, tela, titulo, form } of TELAS) {
      fireEvent.click(screen.getByTestId(linha));
      expect(await screen.findByTestId(tela)).toBeTruthy();
      // A tela fica no lugar da lista (não embaixo dela, nem numa janela).
      expect(screen.queryByTestId("bloco-senha-seguranca")).toBeNull();
      expect(screen.queryByTestId(linha)).toBeNull();
      expect(document.querySelector("[role='dialog']")).toBeNull();
      const topo = screen.getByTestId("topo");
      expect(topo).toHaveAttribute("data-titulo", titulo);
      expect(topo).toHaveAttribute("data-editando", "sim");
      expect(topo).toHaveAttribute("data-form", form);

      fireEvent.click(screen.getByTestId("topo-fechar"));
      expect(await screen.findByTestId("bloco-senha-seguranca")).toBeTruthy();
      expect(screen.queryByTestId(tela)).toBeNull();
      expect(screen.queryByTestId("topo-fechar")).toBeNull();
    }
  });

  it("a tela da senha não tem botão embaixo (o ✓ do topo envia o formulário); as outras têm a ação no corpo", async () => {
    noCelular();
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    fireEvent.click(await screen.findByTestId("botao-alterar-senha"));
    const telaSenha = await screen.findByTestId("tela-senha");
    expect(telaSenha.querySelector("button[type='submit']")).toBeNull();
    expect(screen.getByTestId("form-alterar-senha").id).toBe(screen.getByTestId("topo").getAttribute("data-form"));
    fireEvent.click(screen.getByTestId("topo-fechar"));

    fireEvent.click(await screen.findByTestId("botao-sair-outros-aparelhos"));
    expect((await screen.findByTestId("confirmar-sair-outros")).closest(".mk-conta__acoes--largas")).toBeTruthy();
    fireEvent.click(screen.getByTestId("topo-fechar"));

    fireEvent.click(await screen.findByTestId("linha-transferir-propriedade"));
    expect((await screen.findByTestId("botao-transferir-propriedade")).closest(".mk-conta__acoes--largas")).toBeTruthy();
  });

  it("sair de uma tela pela metade limpa o que foi digitado e marcado", async () => {
    noCelular();
    rede.situacao.mockResolvedValue(SITUACAO_ADMIN);
    montar();
    await abrirExcluirConta();
    fireEvent.click(await screen.findByTestId("marcar-excluir-conta"));
    fireEvent.change(screen.getByTestId("campo-confirmar-conta"), { target: { value: "EXCLUIR" } });
    expect(screen.getByTestId("confirmar-excluir-conta").disabled).toBe(false);
    fireEvent.click(screen.getByTestId("topo-fechar"));
    await abrirExcluirConta();
    expect(screen.getByTestId("campo-confirmar-conta")).toHaveValue("");
    expect(screen.getByTestId("marcar-excluir-conta")).toHaveAttribute("data-state", "unchecked");
    expect(screen.getByTestId("confirmar-excluir-conta").disabled).toBe(true);
  });
});

describe("D-PROD-564 exclusões: desativadas até a marcação e a confirmação", () => {
  const conferirConta = async () => {
    const botao = await screen.findByTestId("confirmar-excluir-conta");
    expect(botao.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("campo-confirmar-conta"), { target: { value: "EXCLUIR" } });
    expect(botao.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("marcar-excluir-conta"));
    expect(botao.disabled).toBe(false);
    fireEvent.change(screen.getByTestId("campo-confirmar-conta"), { target: { value: "EXCLUI" } });
    expect(botao.disabled).toBe(true);
  };
  const conferirOrganizacao = async () => {
    const botao = await screen.findByTestId("confirmar-excluir-organizacao");
    expect(botao.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("marcar-excluir-organizacao"));
    expect(botao.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("campo-nome-organizacao"), { target: { value: "Sítio Boa" } });
    expect(botao.disabled).toBe(false);
  };

  it("computador", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_ADMIN);
    montar();
    fireEvent.click(await screen.findByTestId("secao-excluir"));
    await conferirConta();
    cleanup();
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    fireEvent.click(await screen.findByTestId("secao-excluir"));
    await conferirOrganizacao();
    expect(rede.conta).not.toHaveBeenCalled();
    expect(rede.org).not.toHaveBeenCalled();
  });

  it("celular", async () => {
    noCelular();
    rede.situacao.mockResolvedValue(SITUACAO_ADMIN);
    montar();
    await abrirExcluirConta();
    await conferirConta();
    cleanup();
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    fireEvent.click(await screen.findByTestId("botao-excluir-organizacao"));
    await conferirOrganizacao();
    expect(rede.conta).not.toHaveBeenCalled();
    expect(rede.org).not.toHaveBeenCalled();
  });
});

describe("D-PROD-564 nome do botão", () => {
  it("'Excluir conta' aparece e 'Excluir minha conta' não, nas duas larguras", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    fireEvent.click(await screen.findByTestId("secao-excluir"));
    expect(screen.getByTestId("confirmar-excluir-conta").textContent).toBe("Excluir conta");
    expect(document.body.textContent).not.toMatch(/Excluir minha conta/i);
    cleanup();

    noCelular();
    montar();
    expect((await screen.findByTestId("botao-excluir-conta")).textContent).toBe("Excluir conta");
    expect(document.body.textContent).not.toMatch(/Excluir minha conta/i);
    await abrirExcluirConta();
    expect(screen.getByTestId("topo")).toHaveAttribute("data-titulo", "Excluir conta");
    expect(screen.getByTestId("confirmar-excluir-conta").textContent).toBe("Excluir conta");
    expect(document.body.textContent).not.toMatch(/Excluir minha conta/i);
  });
});
