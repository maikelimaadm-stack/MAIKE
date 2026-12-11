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

beforeEach(() => {
  logoutMock.mockReset();
  Object.values(rede).forEach((f) => f.mockReset());
  window.sessionStorage.clear();
});
afterEach(cleanup);

describe("Minha conta (D-PROD-512)", () => {
  it("o botão aparece para usuário sem permissão nenhuma (nem administrador) e não há bloco de organização", async () => {
    rede.situacao.mockResolvedValue({ administrador_fazenda: false, ultimo_administrador: false, organizacao_nome: null, dono: DONO, eh_dono: false, usuarios_candidatos: [] });
    montar();
    const botao = await screen.findByTestId("botao-excluir-conta");
    await waitFor(() => expect(botao.disabled).toBe(false));
    expect(screen.queryByTestId("botao-excluir-organizacao")).toBeNull();
    expect(screen.queryByTestId("botao-transferir-propriedade")).toBeNull();
  });

  it("confirma em duas etapas, exige a palavra, chama o servidor e sai como o Sair", async () => {
    rede.situacao.mockResolvedValue({ administrador_fazenda: false, ultimo_administrador: false, organizacao_nome: null });
    rede.conta.mockResolvedValue({ excluida: true });
    montar();
    const botao = await screen.findByTestId("botao-excluir-conta");
    await waitFor(() => expect(botao.disabled).toBe(false));
    fireEvent.click(botao);
    fireEvent.click(await screen.findByTestId("continuar-excluir-conta"));
    const confirmar = await screen.findByTestId("confirmar-excluir-conta");
    expect(confirmar.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("campo-confirmar-conta"), { target: { value: "excluir" } });
    expect(confirmar.disabled).toBe(false);
    fireEvent.click(confirmar);
    await waitFor(() => expect(logoutMock).toHaveBeenCalledTimes(1));
    expect(rede.conta).toHaveBeenCalledWith("excluir");
    expect(window.sessionStorage.getItem("maike_aviso_login")).toMatch(/conta foi excluída/);
  });

  it("último administrador: explica, bloqueia o botão e não chama o servidor", async () => {
    rede.situacao.mockResolvedValue(situacaoNaoDono({ ultimo_administrador: true, organizacao_nome: null, eh_dono: false }));
    montar();
    expect(await screen.findByTestId("aviso-ultimo-admin")).toBeTruthy();
    expect(screen.getByTestId("botao-excluir-conta").disabled).toBe(true);
    expect(rede.conta).not.toHaveBeenCalled();
  });

  it("erro do servidor (409) aparece na tela e não faz logout", async () => {
    rede.situacao.mockResolvedValue({ administrador_fazenda: false, ultimo_administrador: false, organizacao_nome: null });
    rede.conta.mockRejectedValue(new ApiError(API_ERROR_CODES.CONTA_ULTIMO_ADMINISTRADOR));
    montar();
    const botao = await screen.findByTestId("botao-excluir-conta");
    await waitFor(() => expect(botao.disabled).toBe(false));
    fireEvent.click(botao);
    fireEvent.click(await screen.findByTestId("continuar-excluir-conta"));
    fireEvent.change(await screen.findByTestId("campo-confirmar-conta"), { target: { value: "EXCLUIR" } });
    fireEvent.click(screen.getByTestId("confirmar-excluir-conta"));
    expect((await screen.findByTestId("erro-exclusao")).textContent).toMatch(/único administrador/);
    expect(logoutMock).not.toHaveBeenCalled();
  });

  it("organização: só o dono vê; o nome é obrigatório; com o nome exclui e sai", async () => {
    rede.situacao.mockResolvedValue(situacaoDono());
    rede.org.mockResolvedValue({ organizacao_excluida: true });
    montar();
    fireEvent.click(await screen.findByTestId("botao-excluir-organizacao"));
    const confirmar = await screen.findByTestId("confirmar-excluir-organizacao");
    expect(confirmar.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("campo-nome-organizacao"), { target: { value: "Fazenda Boa" } });
    expect(confirmar.disabled).toBe(false);
    fireEvent.click(confirmar);
    await waitFor(() => expect(logoutMock).toHaveBeenCalledTimes(1));
    expect(rede.org).toHaveBeenCalledWith("Fazenda Boa");
  });

  it("dono vê o dono, 'Você é o dono', transferir e excluir organização", async () => {
    rede.situacao.mockResolvedValue(situacaoDono());
    montar();
    expect((await screen.findByTestId("dono-organizacao")).textContent).toBe("Maria");
    expect(screen.getByTestId("voce-e-dono").textContent).toBe("Você é o dono");
    expect(await screen.findByTestId("botao-excluir-organizacao")).toBeTruthy();
    expect(screen.getByTestId("botao-transferir-propriedade")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Novo dono" })).toBeTruthy();
  });

  it("admin não-dono não vê excluir organização nem transferir, mas vê quem é o dono", async () => {
    rede.situacao.mockResolvedValue(situacaoNaoDono());
    montar();
    expect((await screen.findByTestId("dono-organizacao")).textContent).toBe("Carlos");
    expect(screen.queryByTestId("voce-e-dono")).toBeNull();
    expect(screen.queryByTestId("botao-excluir-organizacao")).toBeNull();
    expect(screen.queryByTestId("botao-transferir-propriedade")).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Novo dono" })).toBeNull();
  });

  it("dono: aviso na exclusão da própria conta; o 409 do dono mostra a mensagem do servidor e não sai", async () => {
    rede.situacao.mockResolvedValue(situacaoDono());
    rede.conta.mockRejectedValue(new ApiError(API_ERROR_CODES.CONTA_DONO_NAO_EXCLUI));
    montar();
    expect(await screen.findByTestId("aviso-dono")).toBeTruthy();
    expect(screen.queryByTestId("aviso-ultimo-admin")).toBeNull();
    const botao = screen.getByTestId("botao-excluir-conta");
    expect(botao.disabled).toBe(false);
    fireEvent.click(botao);
    fireEvent.click(await screen.findByTestId("continuar-excluir-conta"));
    fireEvent.change(await screen.findByTestId("campo-confirmar-conta"), { target: { value: "EXCLUIR" } });
    fireEvent.click(screen.getByTestId("confirmar-excluir-conta"));
    expect((await screen.findByTestId("erro-exclusao")).textContent).toMatch(/Você é o dono da organização/);
    expect(logoutMock).not.toHaveBeenCalled();
  });

  it("transferência: avisa que o destino vira administrador, exige o nome, chama o servidor e recarrega", async () => {
    rede.situacao.mockResolvedValueOnce(situacaoDono());
    rede.situacao.mockResolvedValueOnce(situacaoNaoDono({ dono: { id: "u-ana", nome: "Ana" } }));
    rede.transf.mockResolvedValue({ transferida: true, dono: { id: "u-ana", nome: "Ana" }, destino_promovido_a_administrador: true });
    montar();
    const campo = await screen.findByRole("combobox", { name: "Novo dono" });
    const botao = screen.getByTestId("botao-transferir-propriedade");
    expect(botao.disabled).toBe(true);

    campo.focus();
    fireEvent.keyDown(campo, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "Ana" }));
    expect(screen.getByTestId("aviso-vira-administrador").textContent).toMatch(/Ana não é administrador/);
    expect(botao.disabled).toBe(true);

    fireEvent.change(screen.getByTestId("campo-nome-transferencia"), { target: { value: "Fazenda Boa" } });
    expect(botao.disabled).toBe(false);
    fireEvent.click(botao);

    await waitFor(() => expect(rede.transf).toHaveBeenCalledWith("u-ana", "Fazenda Boa"));
    expect((await screen.findByTestId("sucesso-transferencia")).textContent).toMatch(/transferida para Ana/);
    expect(rede.situacao).toHaveBeenCalledTimes(2); // recarregou depois da troca
    await waitFor(() => expect(screen.queryByTestId("botao-transferir-propriedade")).toBeNull());
  });

  it("transferência recusada (destino inválido) mostra o erro e mantém a tela", async () => {
    rede.situacao.mockResolvedValue(situacaoDono());
    rede.transf.mockRejectedValue(new ApiError(API_ERROR_CODES.CONTA_DESTINO_INVALIDO));
    montar();
    const campo = await screen.findByRole("combobox", { name: "Novo dono" });
    campo.focus();
    fireEvent.keyDown(campo, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "Beto" }));
    fireEvent.change(screen.getByTestId("campo-nome-transferencia"), { target: { value: "Fazenda Boa" } });
    fireEvent.click(screen.getByTestId("botao-transferir-propriedade"));
    expect((await screen.findByTestId("erro-transferencia")).textContent).toMatch(/Escolha outro usuário ativo/);
    expect(screen.queryByTestId("sucesso-transferencia")).toBeNull();
    expect(screen.getByTestId("botao-transferir-propriedade")).toBeTruthy();
  });

  it("D-PROD-529: modelo A final — quem está na conta no meio, o perfil e a organização com ícones sem fundo e as duas exclusões em vermelho num cartão só", async () => {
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
    }
    expect(conta.closest(".mk-fm__secao")?.querySelectorAll(".mk-fm__explica")).toHaveLength(2);
  });

  it("o menu do usuário do Layout leva a Minha conta, sem depender de permissão", () => {
    const layout = readFileSync("src/Layout.jsx", "utf8");
    expect(layout).toContain('createPageUrl("MinhaConta")');
    expect(layout).toContain('id: "minha-conta"');
  });

  it("falha ao carregar a situação (500/rede): mostra o alerta 'Não foi possível verificar a sua conta agora…', o botão 'Excluir minha conta' fica desabilitado e o servidor de exclusão NÃO é chamado", async () => {
    rede.situacao.mockRejectedValue(new Error("falha"));
    montar();
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toMatch(/Não foi possível verificar a sua conta agora/);
    expect(screen.getByTestId("botao-excluir-conta").disabled).toBe(true);
    expect(rede.conta).not.toHaveBeenCalled();
    expect(rede.org).not.toHaveBeenCalled();
    expect(logoutMock).not.toHaveBeenCalled();
  });

  it("usuário comum: nenhum texto visível da tela usa a palavra 'fazenda'", async () => {
    rede.situacao.mockResolvedValue(situacaoNaoDono({ administrador_fazenda: false }));
    montar();
    await screen.findByTestId("dono-organizacao");
    expect(document.body.textContent).not.toMatch(/fazenda/i);
  });

  it("dono: nenhum texto visível usa 'fazenda' além do nome digitado da organização", async () => {
    rede.situacao.mockResolvedValue(situacaoDono({ organizacao_nome: "Sítio Boa" }));
    montar();
    await screen.findByTestId("voce-e-dono");
    expect(document.body.textContent).not.toMatch(/fazenda/i);
  });
});
