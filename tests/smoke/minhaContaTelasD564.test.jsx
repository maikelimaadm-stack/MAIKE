/**
 * D-PROD-564 — as telas da Minha conta.
 *  - computador (D-PROD-729): as guias das telas de cadastro: Dados e senha, Organização (só com dono) e Excluir minha
 *    conta, com os campos à vista (sem janela);
 *  - celular: a lista; cada linha com seta abre a sua tela no lugar da lista e publica o topo (✕, título e, só na
 *    senha, o ✓ do formulário); o ✕ (onBack) volta para a lista; a lista não publica nada;
 *  - os botões de exclusão ficam desativados até a marcação e a palavra (ou o nome);
 *  - o botão diz "Excluir conta"; "Excluir minha conta" é só o nome da guia do computador.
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
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  midiaOriginal = window.matchMedia;
  logoutMock.mockReset();
  Object.values(rede).forEach((f) => f.mockReset());
});
afterEach(() => {
  cleanup();
  window.matchMedia = midiaOriginal;
});

const guia = (/** @type {RegExp} */ nome) => screen.findByRole("tab", { name: nome });
const nomesDasGuias = () => screen.getAllByRole("tab").map((g) => g.textContent);
const painelDe = (/** @type {string} */ testId) => screen.getByTestId(testId).closest("[role='tabpanel']");

describe("D-PROD-729 computador: três guias com os campos à vista", () => {
  it("Dados e senha tem o que é da pessoa; Organização, tudo da organização; Excluir minha conta, só a conta", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    await guia(/Organização/);
    expect(nomesDasGuias()).toEqual(["1. Dados e senha", "2. Organização", "3. Excluir minha conta"]);

    // A primeira guia, aberta: os dados, a senha e os outros aparelhos. Nome e e-mail aparecem uma vez só.
    expect(await guia(/Dados e senha/)).toHaveAttribute("aria-selected", "true");
    const dados = painelDe("form-alterar-senha");
    expect(dados).not.toHaveAttribute("hidden");
    expect(screen.getByTestId("funcao-na-conta")).toHaveValue("Administrador");
    expect(screen.getAllByDisplayValue("maria@exemplo.com")).toHaveLength(1);
    for (const id of ["funcao-na-conta", "campo-senha-atual", "campo-senha-nova", "campo-senha-confirmacao", "confirmar-alterar-senha", "botao-sair-outros-aparelhos"]) {
      expect(painelDe(id), id).toBe(dados);
    }

    fireEvent.click(await guia(/Organização/));
    const organizacao = painelDe("dono-organizacao");
    expect(organizacao).not.toHaveAttribute("hidden");
    expect(dados).toHaveAttribute("hidden");
    expect(screen.getByRole("combobox", { name: "Novo dono" })).toBeTruthy();
    for (const id of ["campo-nome-transferencia", "botao-transferir-propriedade", "bloco-excluir-organizacao", "confirmar-excluir-organizacao"]) {
      expect(painelDe(id), id).toBe(organizacao);
    }
    // D-PROD-735: a organização abre em "Guardar por 30 dias"; o "não pode ser desfeita" é só da exclusão sem volta.
    expect(screen.getByTestId("bloco-excluir-organizacao").textContent).toContain("Por 30 dias, você pode restaurar a organização com todos os registros");
    expect(screen.getByTestId("bloco-excluir-organizacao").textContent).not.toContain("Esta ação não pode ser desfeita.");

    fireEvent.click(await guia(/Excluir minha conta/));
    const excluir = painelDe("confirmar-excluir-conta");
    expect(excluir).not.toHaveAttribute("hidden");
    expect(excluir).not.toBe(organizacao);
    expect(excluir?.querySelector("[data-testid='bloco-excluir-organizacao']")).toBeNull();
    expect(screen.getByTestId("bloco-excluir-conta").textContent).toContain("Usuário removido");

    // Sem janelas, sem linhas de abrir telas e sem publicar topo do celular.
    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(screen.queryByTestId("botao-alterar-senha")).toBeNull();
    expect(screen.getByTestId("topo")).toHaveAttribute("data-lista", "nao");
  });

  it("sem dono, a guia Organização não aparece", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_SEM_DONO);
    montar();
    await waitFor(() => expect(screen.getByTestId("funcao-na-conta")).toHaveValue("Usuário"));
    expect(nomesDasGuias()).toEqual(["1. Dados e senha", "2. Excluir minha conta"]);
  });

  it("quem não é o dono vê só o nome dele em Organização: sem transferir e sem excluir", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_ADMIN);
    montar();
    fireEvent.click(await guia(/Organização/));
    expect(screen.getByTestId("dono-organizacao")).toHaveValue("Carlos");
    for (const id of ["voce-e-dono", "botao-transferir-propriedade", "confirmar-excluir-organizacao"]) expect(screen.queryByTestId(id), id).toBeNull();
  });

  it("cada botão chama só a ação dele, depois da confirmação", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    rede.transf.mockResolvedValue({ dono: { id: "u-ana", nome: "Ana" } });
    rede.org.mockResolvedValue({ organizacao_excluida: true });
    rede.conta.mockResolvedValue({ excluida: true });
    montar();
    fireEvent.click(await guia(/Organização/));
    const novoDono = screen.getByRole("combobox", { name: "Novo dono" });
    novoDono.focus();
    fireEvent.keyDown(novoDono, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "Ana" }));
    fireEvent.change(screen.getByTestId("campo-nome-transferencia"), { target: { value: "Sítio Boa" } });
    // O Enter no campo não envia nada: só o botão, e depois a confirmação.
    fireEvent.submit(/** @type {HTMLFormElement} */ (screen.getByTestId("campo-nome-transferencia").closest("form")));
    fireEvent.click(screen.getByTestId("botao-transferir-propriedade"));
    expect(rede.transf).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("confirmar-transferir-propriedade"));
    await waitFor(() => expect(rede.transf).toHaveBeenCalledWith("u-ana", "Sítio Boa"));
    expect(rede.org).not.toHaveBeenCalled();
    expect(rede.conta).not.toHaveBeenCalled();
    await screen.findByTestId("sucesso-transferencia");

    fireEvent.click(screen.getByTestId("marcar-excluir-organizacao"));
    fireEvent.change(screen.getByTestId("campo-nome-organizacao"), { target: { value: "Sítio Boa" } });
    fireEvent.submit(screen.getByTestId("bloco-excluir-organizacao"));
    expect(rede.org).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("confirmar-excluir-organizacao"));
    await waitFor(() => expect(rede.org).toHaveBeenCalledWith("Sítio Boa", { guardar30Dias: true }));
    expect(rede.conta).not.toHaveBeenCalled();
    expect(rede.transf).toHaveBeenCalledTimes(1);
    cleanup();

    rede.org.mockClear();
    rede.situacao.mockResolvedValue(SITUACAO_ADMIN);
    montar();
    fireEvent.click(await guia(/Excluir minha conta/));
    await waitFor(() => expect(screen.getByTestId("dono-organizacao")).toHaveValue("Carlos"));
    fireEvent.click(screen.getByTestId("marcar-excluir-conta"));
    fireEvent.change(screen.getByTestId("campo-confirmar-conta"), { target: { value: "EXCLUIR" } });
    fireEvent.click(screen.getByTestId("confirmar-excluir-conta"));
    await waitFor(() => expect(rede.conta).toHaveBeenCalledWith("EXCLUIR"));
    expect(rede.org).not.toHaveBeenCalled();
  });

  it("trocar de guia limpa o que ficou pela metade, inclusive a senha digitada", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    fireEvent.change(await screen.findByTestId("campo-senha-atual"), { target: { value: "segredo-1" } });
    fireEvent.click(await guia(/Organização/));
    fireEvent.click(screen.getByTestId("marcar-excluir-organizacao"));
    fireEvent.change(screen.getByTestId("campo-nome-organizacao"), { target: { value: "Sítio Boa" } });
    expect(screen.getByTestId("confirmar-excluir-organizacao").disabled).toBe(false);
    fireEvent.click(await guia(/Dados e senha/));
    expect(screen.getByTestId("campo-senha-atual")).toHaveValue("");
    fireEvent.click(await guia(/Organização/));
    expect(screen.getByTestId("campo-nome-organizacao")).toHaveValue("");
    expect(screen.getByTestId("confirmar-excluir-organizacao").disabled).toBe(true);
  });

  it("o dono, em Excluir minha conta, vai direto para a guia Organização", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    await guia(/Organização/);
    fireEvent.click(await guia(/Excluir minha conta/));
    fireEvent.click(screen.getByTestId("ir-excluir-organizacao"));
    expect(await guia(/Organização/)).toHaveAttribute("aria-selected", "true");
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
    expect(screen.queryByRole("tab")).toBeNull();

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
    fireEvent.click(await guia(/Excluir minha conta/));
    await conferirConta();
    cleanup();
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    fireEvent.click(await guia(/Organização/));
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
  it("o botão diz 'Excluir conta' nas duas larguras; 'Excluir minha conta' é só o nome da guia do computador", async () => {
    rede.situacao.mockResolvedValue(SITUACAO_DONO);
    montar();
    fireEvent.click(await guia(/Excluir minha conta/));
    expect(screen.getByTestId("confirmar-excluir-conta").textContent).toBe("Excluir conta");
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
