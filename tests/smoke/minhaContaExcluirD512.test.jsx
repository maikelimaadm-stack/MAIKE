/**
 * D-PROD-512 — Minha conta: excluir a própria conta, excluir a organização e transferir a propriedade (dono).
 * Página real; só a rede (serviço de conta) e o AuthContext são dublês.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";

import { ApiError, API_ERROR_CODES } from "@/apis/_core/ApiError";

const logoutMock = vi.fn();
const rede = { situacao: vi.fn(), conta: vi.fn(), org: vi.fn(), transf: vi.fn() };

vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { full_name: "Maria" }, logout: logoutMock }) }));
vi.mock("@/services/contaService", async (importOriginal) => ({
  ...(await importOriginal()),
  getSituacaoDaExclusao: (...a) => rede.situacao(...a),
  excluirMinhaConta: (...a) => rede.conta(...a),
  excluirOrganizacao: (...a) => rede.org(...a),
  transferirPropriedade: (...a) => rede.transf(...a),
}));

import MinhaConta from "../../src/pages/MinhaConta";

const DONO = { id: "u-dono", nome: "Carlos" };
const CANDIDATOS = [
  { id: "u-ana", nome: "Ana", papel_tenant: "usuario" },
  { id: "u-beto", nome: "Beto", papel_tenant: "administrador" },
];
/** Situação de quem NÃO é dono (administrador ou usuário comum). */
const situacaoNaoDono = (extra = {}) => ({
  administrador_fazenda: true,
  ultimo_administrador: false,
  organizacao_nome: null,
  dono: DONO,
  eh_dono: false,
  usuarios_candidatos: [],
  ...extra,
});
/** Situação de quem é o dono da organização. */
const situacaoDono = (extra = {}) => ({
  administrador_fazenda: true,
  ultimo_administrador: false,
  organizacao_nome: "Fazenda Boa",
  dono: { id: "u-maria", nome: "Maria" },
  eh_dono: true,
  usuarios_candidatos: CANDIDATOS,
  ...extra,
});

const montar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MinhaConta />
    </QueryClientProvider>
  );
};

/** D-PROD-564: jsdom não tem matchMedia (= computador). No celular, só a consulta de 767px casa. */
let midiaOriginal;
const noCelular = () => {
  window.matchMedia = /** @type {any} */ (
    (/** @type {string} */ q) => ({ matches: q.includes("767px"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  );
};

/** Computador (D-PROD-729): abre uma das guias. */
const GUIAS = { dados: /Dados e senha/, organizacao: /Organização/, excluir: /Excluir minha conta/ };
const irPara = async (/** @type {keyof typeof GUIAS} */ guia) => fireEvent.click(await screen.findByRole("tab", { name: GUIAS[guia] }));

/** Marca "Entendo e quero excluir" e digita a confirmação da conta. */
const prepararExclusaoDaConta = async (texto) => {
  fireEvent.click(await screen.findByTestId("marcar-excluir-conta"));
  fireEvent.change(screen.getByTestId("campo-confirmar-conta"), { target: { value: texto } });
};

/** Escolhe o novo dono e digita o nome da organização (computador). */
const escolherDestino = async (nomeDestino) => {
  const campo = await screen.findByRole("combobox", { name: "Novo dono" });
  campo.focus();
  fireEvent.keyDown(campo, { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("option", { name: nomeDestino }));
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  logoutMock.mockReset();
  Object.values(rede).forEach((f) => f.mockReset());
  window.sessionStorage.clear();
  midiaOriginal = window.matchMedia;
});
afterEach(() => {
  cleanup();
  window.matchMedia = midiaOriginal;
});

describe("Minha conta (D-PROD-512)", () => {
  it("o botão aparece para usuário sem permissão nenhuma (nem administrador) e não há bloco de organização", async () => {
    rede.situacao.mockResolvedValue({ administrador_fazenda: false, ultimo_administrador: false, organizacao_nome: null, dono: DONO, eh_dono: false, usuarios_candidatos: [] });
    montar();
    await irPara("excluir");
    expect(await screen.findByTestId("bloco-excluir-conta")).toBeTruthy();
    expect(screen.queryByTestId("bloco-excluir-organizacao")).toBeNull();
    await irPara("organizacao");
    expect(screen.queryByTestId("botao-transferir-propriedade")).toBeNull();
  });

  it("celular: a linha 'Excluir conta' abre a tela; sem organização para quem não é dono", async () => {
    noCelular();
    rede.situacao.mockResolvedValue({ administrador_fazenda: false, ultimo_administrador: false, organizacao_nome: null, dono: DONO, eh_dono: false, usuarios_candidatos: [] });
    montar();
    const linha = await screen.findByTestId("botao-excluir-conta");
    await waitFor(() => expect(linha.disabled).toBe(false));
    expect(screen.queryByTestId("botao-excluir-organizacao")).toBeNull();
    expect(screen.queryByTestId("linha-transferir-propriedade")).toBeNull();
    fireEvent.click(linha);
    expect(await screen.findByTestId("tela-excluir-conta")).toBeTruthy();
    expect(screen.getByTestId("confirmar-excluir-conta").disabled).toBe(true);
  });

  it("exige a marcação e a palavra, chama o servidor e sai como o Sair", async () => {
    rede.situacao.mockResolvedValue({ administrador_fazenda: false, ultimo_administrador: false, organizacao_nome: null });
    rede.conta.mockResolvedValue({ excluida: true });
    montar();
    await irPara("excluir");
    const confirmar = await screen.findByTestId("confirmar-excluir-conta");
    expect(confirmar.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("campo-confirmar-conta"), { target: { value: "excluir" } });
    await waitFor(() => expect(rede.situacao).toHaveBeenCalled());
    expect(confirmar.disabled).toBe(true); // falta marcar
    fireEvent.click(screen.getByTestId("marcar-excluir-conta"));
    await waitFor(() => expect(confirmar.disabled).toBe(false));
    fireEvent.click(confirmar);
    await waitFor(() => expect(logoutMock).toHaveBeenCalledTimes(1));
    expect(rede.conta).toHaveBeenCalledWith("excluir");
    expect(window.sessionStorage.getItem("maike_aviso_login")).toMatch(/conta foi excluída/);
  });

  it("último administrador: explica, bloqueia o botão e não chama o servidor", async () => {
    rede.situacao.mockResolvedValue(situacaoNaoDono({ ultimo_administrador: true, organizacao_nome: null, eh_dono: false }));
    montar();
    await irPara("excluir");
    expect(await screen.findByTestId("aviso-ultimo-admin")).toBeTruthy();
    await prepararExclusaoDaConta("EXCLUIR");
    const confirmar = screen.getByTestId("confirmar-excluir-conta");
    expect(confirmar.disabled).toBe(true);
    fireEvent.click(confirmar);
    expect(rede.conta).not.toHaveBeenCalled();
  });

  it("último administrador no celular: o aviso fica na lista e a linha 'Excluir conta' fica desativada", async () => {
    noCelular();
    rede.situacao.mockResolvedValue(situacaoNaoDono({ ultimo_administrador: true }));
    montar();
    expect(await screen.findByTestId("aviso-ultimo-admin")).toBeTruthy();
    expect(screen.getByTestId("botao-excluir-conta").disabled).toBe(true);
  });

  it("erro do servidor (409) aparece na tela e não faz logout", async () => {
    rede.situacao.mockResolvedValue({ administrador_fazenda: false, ultimo_administrador: false, organizacao_nome: null });
    rede.conta.mockRejectedValue(new ApiError(API_ERROR_CODES.CONTA_ULTIMO_ADMINISTRADOR));
    montar();
    await irPara("excluir");
    await prepararExclusaoDaConta("EXCLUIR");
    const confirmar = screen.getByTestId("confirmar-excluir-conta");
    await waitFor(() => expect(confirmar.disabled).toBe(false));
    fireEvent.click(confirmar);
    expect((await screen.findByTestId("erro-exclusao")).textContent).toMatch(/único administrador/);
    expect(logoutMock).not.toHaveBeenCalled();
  });

  it("organização: só o dono vê; marcação e nome obrigatórios; com os dois exclui e sai", async () => {
    rede.situacao.mockResolvedValue(situacaoDono());
    rede.org.mockResolvedValue({ organizacao_excluida: true });
    montar();
    await irPara("organizacao");
    const confirmar = await screen.findByTestId("confirmar-excluir-organizacao");
    expect(confirmar.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("campo-nome-organizacao"), { target: { value: "Fazenda Boa" } });
    expect(confirmar.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("marcar-excluir-organizacao"));
    expect(confirmar.disabled).toBe(false);
    fireEvent.click(confirmar);
    await waitFor(() => expect(logoutMock).toHaveBeenCalledTimes(1));
    // D-PROD-735: sem mexer na escolha, a organização fica guardada por 30 dias.
    expect(rede.org).toHaveBeenCalledWith("Fazenda Boa", { guardar30Dias: true });
    expect(window.sessionStorage.getItem("maike_aviso_login")).toMatch(/restaurar, entre aqui em até 30 dias/);
  });

  it("organização sem volta: a escolha troca os avisos, desmarca o 'Entendo' e não promete a volta", async () => {
    rede.situacao.mockResolvedValue(situacaoDono());
    rede.org.mockResolvedValue({ organizacao_excluida: true });
    montar();
    await irPara("organizacao");
    const bloco = await screen.findByTestId("bloco-excluir-organizacao");
    expect(bloco.textContent).toContain("Por 30 dias, você pode restaurar a organização");
    expect(bloco.textContent).not.toContain("não pode ser desfeita");
    fireEvent.change(screen.getByTestId("campo-nome-organizacao"), { target: { value: "Fazenda Boa" } });
    fireEvent.click(screen.getByTestId("marcar-excluir-organizacao"));
    const escolha = screen.getByRole("combobox", { name: "Se precisar voltar atrás" });
    escolha.focus();
    fireEvent.keyDown(escolha, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "Excluir agora, sem volta" }));
    expect(bloco.textContent).toContain("Esta ação não pode ser desfeita.");
    expect(bloco.textContent).not.toContain("você pode restaurar");
    const confirmar = screen.getByTestId("confirmar-excluir-organizacao");
    expect(confirmar.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("marcar-excluir-organizacao"));
    fireEvent.click(confirmar);
    await waitFor(() => expect(logoutMock).toHaveBeenCalledTimes(1));
    expect(rede.org).toHaveBeenCalledWith("Fazenda Boa", { guardar30Dias: false });
    expect(window.sessionStorage.getItem("maike_aviso_login")).not.toMatch(/30 dias/);
  });

  it("dono vê o dono, 'Você é o dono', transferir e excluir organização", async () => {
    rede.situacao.mockResolvedValue(situacaoDono());
    montar();
    await irPara("organizacao");
    expect(await screen.findByTestId("dono-organizacao")).toHaveValue("Maria");
    expect(screen.getByTestId("voce-e-dono").textContent).toBe("Você é o dono");
    expect(screen.getByTestId("botao-transferir-propriedade")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Novo dono" })).toBeTruthy();
    // D-PROD-729: a exclusão da organização fica junto do que é da organização, e não junto da exclusão da conta.
    expect(screen.getByTestId("confirmar-excluir-organizacao").closest("[data-b1-painel]")?.getAttribute("data-b1-painel")).toBe("organizacao");
    expect(screen.getByTestId("confirmar-excluir-conta").closest("[data-b1-painel]")?.getAttribute("data-b1-painel")).toBe("excluir");
  });

  it("admin não-dono não vê excluir organização nem transferir, mas vê quem é o dono", async () => {
    rede.situacao.mockResolvedValue(situacaoNaoDono());
    montar();
    await irPara("organizacao");
    expect(await screen.findByTestId("dono-organizacao")).toHaveValue("Carlos");
    expect(screen.queryByTestId("voce-e-dono")).toBeNull();
    expect(screen.queryByTestId("botao-transferir-propriedade")).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Novo dono" })).toBeNull();
    await irPara("excluir");
    expect(screen.queryByTestId("confirmar-excluir-organizacao")).toBeNull();
  });

  it("dono: a exclusão da própria conta não fica liberada (D-PROD-567): mostra o motivo e não chama o servidor", async () => {
    rede.situacao.mockResolvedValue(situacaoDono());
    montar();
    await irPara("excluir");
    expect((await screen.findByTestId("aviso-dono")).textContent).toMatch(/Excluir organização/);
    expect(screen.queryByTestId("aviso-ultimo-admin")).toBeNull();
    expect(screen.getByTestId("campo-confirmar-conta").disabled).toBe(true);
    fireEvent.change(screen.getByTestId("campo-confirmar-conta"), { target: { value: "EXCLUIR" } });
    const confirmar = screen.getByTestId("confirmar-excluir-conta");
    expect(confirmar.disabled).toBe(true);
    fireEvent.click(confirmar);
    expect(rede.conta).not.toHaveBeenCalled();
    expect(logoutMock).not.toHaveBeenCalled();
  });

  it("transferência: avisa que o destino vira administrador, exige o nome, confirma no bloco, chama o servidor e recarrega", async () => {
    rede.situacao.mockResolvedValueOnce(situacaoDono());
    rede.situacao.mockResolvedValueOnce(situacaoNaoDono({ dono: { id: "u-ana", nome: "Ana" } }));
    rede.transf.mockResolvedValue({ transferida: true, dono: { id: "u-ana", nome: "Ana" }, destino_promovido_a_administrador: true });
    montar();
    await irPara("organizacao");
    const botao = await screen.findByTestId("botao-transferir-propriedade");
    expect(botao.disabled).toBe(true);

    await escolherDestino("Ana");
    expect(screen.getByTestId("aviso-vira-administrador").textContent).toMatch(/Ana não é administrador/);
    expect(botao.disabled).toBe(true);

    fireEvent.change(screen.getByTestId("campo-nome-transferencia"), { target: { value: "Fazenda Boa" } });
    expect(botao.disabled).toBe(false);
    fireEvent.click(botao);
    // Primeiro clique: confirma no próprio bloco, sem janela e sem chamar o servidor.
    expect(screen.getByTestId("confirmacao-transferencia").textContent).toMatch(/para Ana/);
    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(rede.transf).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("confirmar-transferir-propriedade"));

    await waitFor(() => expect(rede.transf).toHaveBeenCalledWith("u-ana", "Fazenda Boa"));
    expect((await screen.findByTestId("sucesso-transferencia")).textContent).toMatch(/transferida para Ana/);
    expect(rede.situacao).toHaveBeenCalledTimes(2); // recarregou depois da troca
    await waitFor(() => expect(screen.queryByTestId("botao-transferir-propriedade")).toBeNull());
  });

  it("transferência recusada (destino inválido) mostra o erro e mantém a tela", async () => {
    rede.situacao.mockResolvedValue(situacaoDono());
    rede.transf.mockRejectedValue(new ApiError(API_ERROR_CODES.CONTA_DESTINO_INVALIDO));
    montar();
    await irPara("organizacao");
    await escolherDestino("Beto");
    fireEvent.change(screen.getByTestId("campo-nome-transferencia"), { target: { value: "Fazenda Boa" } });
    fireEvent.click(screen.getByTestId("botao-transferir-propriedade"));
    fireEvent.click(screen.getByTestId("confirmar-transferir-propriedade"));
    expect((await screen.findByTestId("erro-transferencia")).textContent).toMatch(/Escolha outro usuário ativo/);
    expect(screen.queryByTestId("sucesso-transferencia")).toBeNull();
    expect(screen.getByTestId("botao-transferir-propriedade")).toBeTruthy();
  });

  it("D-PROD-529/563: no celular, a lista em grupos — quem está na conta no meio, o perfil, a segurança, a organização e as duas exclusões em vermelho num cartão só, com seta", async () => {
    noCelular();
    rede.situacao.mockResolvedValue(situacaoDono());
    montar();
    await screen.findByTestId("voce-e-dono");
    const tela = screen.getByTestId("minha-conta");
    expect(tela.querySelector(".mk-fm__quem--centro .mk-fm__quem-nome")?.textContent).toBe("Maria");
    expect([...tela.querySelectorAll(".mk-fm__secao")].map((s) => s.getAttribute("aria-label"))).toEqual([
      "Perfil",
      // D-PROD-534: Alterar senha e Sair dos outros aparelhos, logo depois do Perfil.
      "Senha e segurança",
      "Organização",
      "Excluir",
    ]);
    expect(screen.getByTestId("funcao-na-conta").querySelector(".mk-fm__valor")?.textContent).toBe("Administrador");
    expect(screen.getByTestId("funcao-na-conta").querySelector(".mk-fm__icone svg")).toBeTruthy();
    expect(screen.getByTestId("bloco-dono").textContent).toContain("Transferir propriedade");
    const org = screen.getByTestId("botao-excluir-organizacao");
    const conta = screen.getByTestId("botao-excluir-conta");
    expect(org.closest(".mk-fm__grupo")).toBe(conta.closest(".mk-fm__grupo"));
    for (const botao of [org, conta]) {
      expect(botao.classList.contains("mk-fm__linha")).toBe(true);
      expect(botao.classList.contains("is-destrutivo")).toBe(true);
      expect(botao.classList.contains("is-centro")).toBe(false);
      expect(botao.querySelector(".mk-fm__icone svg")).toBeTruthy();
      expect(botao.querySelector(".mk-fm__seta")).toBeTruthy();
    }
    expect(conta.textContent).toBe("Excluir conta");
  });

  it("o menu do usuário do Layout leva a Minha conta, sem depender de permissão", () => {
    const layout = readFileSync("src/Layout.jsx", "utf8");
    expect(layout).toContain('createPageUrl("MinhaConta")');
    // D-PROD-649: os itens moram no descritor único do menu da conta.
    expect(readFileSync("src/lib/conta/menuDaConta.js", "utf8")).toContain('id: "minha-conta"');
    expect(layout).toContain('escolha.tipo === "minha-conta"');
  });

  it("falha ao carregar a situação (500/rede): mostra o alerta 'Não foi possível verificar a sua conta agora…', o botão 'Excluir conta' fica desabilitado e o servidor de exclusão NÃO é chamado", async () => {
    rede.situacao.mockRejectedValue(new Error("falha"));
    montar();
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toMatch(/Não foi possível verificar a sua conta agora/);
    await irPara("excluir");
    await prepararExclusaoDaConta("EXCLUIR");
    const confirmar = screen.getByTestId("confirmar-excluir-conta");
    expect(confirmar.disabled).toBe(true);
    fireEvent.click(confirmar);
    expect(rede.conta).not.toHaveBeenCalled();
    expect(rede.org).not.toHaveBeenCalled();
    expect(logoutMock).not.toHaveBeenCalled();
  });

  it("falha ao carregar a situação no celular: a linha 'Excluir conta' fica desativada", async () => {
    noCelular();
    rede.situacao.mockRejectedValue(new Error("falha"));
    montar();
    expect((await screen.findByRole("alert")).textContent).toMatch(/Não foi possível verificar a sua conta agora/);
    expect(screen.getByTestId("botao-excluir-conta").disabled).toBe(true);
  });

  it("usuário comum: nenhum texto visível da tela usa a palavra 'fazenda' (em nenhuma seção, nas duas larguras)", async () => {
    rede.situacao.mockResolvedValue(situacaoNaoDono({ administrador_fazenda: false }));
    montar();
    for (const secao of /** @type {const} */ (["dados", "organizacao", "excluir"])) {
      await irPara(secao);
      expect(document.body.textContent).not.toMatch(/fazenda/i);
    }
    cleanup();
    noCelular();
    montar();
    await screen.findByTestId("dono-organizacao");
    expect(document.body.textContent).not.toMatch(/fazenda/i);
  });

  it("dono: nenhum texto visível usa 'fazenda' além do nome digitado da organização", async () => {
    rede.situacao.mockResolvedValue(situacaoDono({ organizacao_nome: "Sítio Boa" }));
    montar();
    for (const secao of /** @type {const} */ (["dados", "organizacao", "excluir"])) {
      await irPara(secao);
      expect(document.body.textContent).not.toMatch(/fazenda/i);
    }
  });
});
