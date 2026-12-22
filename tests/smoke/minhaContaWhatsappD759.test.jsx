/**
 * D-PROD-759 — a guia WhatsApp da Minha conta: fora do piloto ou no simulado diz que ainda não está disponível, só a quem administra; o código some quando o número liga ou
 * vence; os avisos e o Desligar falam com o servidor; no celular é uma tela da lista.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { MobileShellProvider } from "@/lib/mobileShellContext";

const quem = vi.hoisted(() => ({ administra: true }));
const zap = { ler: vi.fn(), codigo: vi.fn(), avisos: vi.fn(), desligar: vi.fn() };
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { full_name: "Maria", email: "maria@exemplo.com" }, logout: vi.fn() }) }));
vi.mock("@/services/contaService", async (importOriginal) => ({
  ...(await importOriginal()),
  getSituacaoDaExclusao: () => Promise.resolve({ administrador_fazenda: quem.administra, ultimo_administrador: false, organizacao_nome: "Sítio Boa", dono: { id: "u1", nome: "Maria" }, eh_dono: true, usuarios_candidatos: [] }),
}));
vi.mock("@/services/whatsappDaContaService", () => ({
  getWhatsappDaConta: () => zap.ler(),
  pedirCodigoDoWhatsapp: () => zap.codigo(),
  escolherAvisosDoWhatsapp: (id, avisos) => zap.avisos(id, avisos),
  desligarNumeroDoWhatsapp: (id) => zap.desligar(id),
}));

import MinhaConta from "../../src/pages/MinhaConta";
import { relogio } from "@/components/conta/WhatsappDaConta";

const NUMERO = { id: "v1", canal: "whatsapp", numero: "•••• 6666", ligado_em: "2026-12-22T14:00:00.000Z", ultimo_uso_em: null, empresa_id: null, avisos: "todos" };
const ligado = (vinculos, numero_do_canal = null) => ({ ligado: true, simulado: false, numero_do_canal, vinculos });
const midia = window.matchMedia;
const noCelular = () => {
  window.matchMedia = /** @type {any} */ ((q) => ({ matches: q.includes("767px"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
};
const montar = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MobileShellProvider><MinhaConta /></MobileShellProvider>
  </QueryClientProvider>,
);
const abrirGuia = async () => fireEvent.click(await screen.findByRole("tab", { name: /WhatsApp/ }));

beforeEach(() => {
  quem.administra = true;
  for (const f of Object.values(zap)) f.mockReset();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); window.matchMedia = midia; vi.useRealTimers(); });

describe("a guia WhatsApp", () => {
  it.each([
    ["desligado", { ligado: false, simulado: false, numero_do_canal: null, vinculos: [] }],
    ["só no simulado", { ligado: true, simulado: true, numero_do_canal: null, vinculos: [NUMERO] }],
  ])("%s: quem administra lê que ainda não está disponível, sem código nem número", async (_, resposta) => {
    zap.ler.mockResolvedValue(resposta);
    montar();
    await abrirGuia();
    expect(screen.getByTestId("whatsapp-indisponivel").textContent).toContain("Ainda não está disponível");
    for (const id of ["whatsapp-pedir-codigo", "whatsapp-numero", "whatsapp-avisos", "whatsapp-ligar"]) expect(screen.queryByTestId(id)).toBeNull();
    cleanup();
    noCelular();
    montar();
    const linha = await screen.findByTestId("linha-whatsapp");
    expect(linha.textContent).toContain("Ainda não disponível");
    fireEvent.click(linha);
    expect(await screen.findByTestId("whatsapp-indisponivel")).toBeTruthy();
    expect(screen.queryByTestId("whatsapp-pedir-codigo")).toBeNull();
  });
  it("desligado, quem não administra não vê a guia", async () => {
    quem.administra = false;
    zap.ler.mockResolvedValue({ ligado: false, simulado: false, numero_do_canal: null, vinculos: [] });
    montar();
    await screen.findByRole("tab", { name: /2\. Organização/ });
    expect(screen.queryByRole("tab", { name: /WhatsApp/ })).toBeNull();
  });
  it("no piloto é a segunda guia, com o número, os avisos e o desligar com confirmação", async () => {
    zap.ler.mockResolvedValue(ligado([NUMERO]));
    zap.desligar.mockResolvedValue({ desligado: true });
    montar();
    await screen.findByRole("tab", { name: /2\. WhatsApp/ });
    expect(screen.getByRole("tab", { name: /3\. Organização/ })).toBeTruthy();
    await abrirGuia();
    expect(screen.getByTestId("whatsapp-numero-ligado").value).toBe("•••• 6666, desde 22/12/2026");
    expect(screen.getByTestId("whatsapp-avisos").textContent).toContain("Todos os avisos");
    fireEvent.click(screen.getByTestId("whatsapp-desligar"));
    expect(zap.desligar).not.toHaveBeenCalled();
    zap.ler.mockResolvedValue(ligado([]));
    fireEvent.click(screen.getByTestId("whatsapp-desligar-confirmar"));
    await screen.findByTestId("whatsapp-sucesso");
    expect(zap.desligar).toHaveBeenCalledWith("v1");
    await waitFor(() => expect(screen.queryByTestId("whatsapp-numero")).toBeNull());
    expect(screen.getByTestId("whatsapp-ligar").textContent).toContain("Ligar o seu número");
  });
  it("o código mostra para onde mandar e sai da tela quando o número liga", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    zap.ler.mockResolvedValue(ligado([], "+55 65 3333-0000"));
    zap.codigo.mockResolvedValue({ codigo: "MAK-7K2P-9QXM", expira_em: "", vale_segundos: 600 });
    montar();
    await abrirGuia();
    fireEvent.click(screen.getByTestId("whatsapp-pedir-codigo"));
    const painel = await screen.findByTestId("whatsapp-codigo");
    expect(painel.textContent).toContain("MAK-7K2P-9QXM");
    expect(painel.textContent).toContain("+55 65 3333-0000");
    zap.ler.mockResolvedValue(ligado([{ ...NUMERO, avisos: "nenhum" }]));
    await act(() => vi.advanceTimersByTimeAsync(5500));
    await waitFor(() => expect(screen.queryByTestId("whatsapp-codigo")).toBeNull());
    expect(screen.getByTestId("whatsapp-sucesso").textContent).toContain("Número ligado");
  });
  it("código vencido não fica à mostra; a recusa do servidor aparece", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    zap.ler.mockResolvedValue(ligado([]));
    zap.codigo.mockResolvedValueOnce({ codigo: "MAK-AAAA-BBBB", expira_em: "", vale_segundos: 2 }).mockRejectedValueOnce(new Error("x"));
    montar();
    await abrirGuia();
    fireEvent.click(screen.getByTestId("whatsapp-pedir-codigo"));
    await screen.findByTestId("whatsapp-codigo");
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByTestId("whatsapp-codigo-vencido")).toBeTruthy();
    expect(document.body.textContent).not.toContain("MAK-AAAA-BBBB");
    fireEvent.click(screen.getByTestId("whatsapp-pedir-codigo"));
    await screen.findByTestId("whatsapp-erro");
  });
  it("no celular: linha com o número, que abre a tela", async () => {
    noCelular();
    zap.ler.mockResolvedValue(ligado([NUMERO]));
    zap.avisos.mockResolvedValue({ avisos: "criticos" });
    montar();
    const linha = await screen.findByTestId("linha-whatsapp");
    expect(linha.textContent).toContain("•••• 6666");
    fireEvent.click(linha);
    expect(screen.getByTestId("tela-whatsapp")).toBeTruthy();
    expect(screen.getByTestId("whatsapp-numero-ligado").textContent).toContain("desde 22/12/2026");
  });
  it("o relógio do código", () => expect([relogio(581), relogio(60), relogio(5)]).toEqual(["9:41", "1:00", "0:05"]));
});
