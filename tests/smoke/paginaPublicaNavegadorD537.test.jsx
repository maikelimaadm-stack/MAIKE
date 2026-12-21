/**
 * D-PROD-537 — Termos, Privacidade e Suporte abrem como página web, não como tela do app.
 *
 *   P1: no app (iOS e Android) o endereço usa o site oficial; no site, a origem em que a pessoa está.
 *   P2: no app abre no navegador interno do sistema; no site, numa aba nova; sem o navegador interno, a aba.
 *   P3: a linha com `ficaAberta` não fecha a folha (fechar o navegador volta ao menu); as outras fecham.
 *   P4: o rodapé da entrada abre a página pública e não navega dentro do app.
 *   P5: nenhum menu leva mais às rotas legais por navegação interna.
 */
// @vitest-environment jsdom
import React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cap = vi.hoisted(() => ({ platform: "web" }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => cap.platform !== "web", getPlatform: () => cap.platform },
}));
const Browser = vi.hoisted(() => ({ open: vi.fn(async () => {}) }));
vi.mock("@capacitor/browser", () => ({ Browser }));

const { abrirPaginaPublica, enderecoDaPaginaPublica, esquecerAberturasDaPaginaPublica, JANELA_DAS_PAGINAS } = await import(
  "@/lib/nativo/abrirPaginaPublica"
);
const { SITE_OFICIAL } = await import("@/lib/legal/infoLegal");

const ler = (/** @type {string} */ p) => readFileSync(join(process.cwd(), p), "utf8");

let abrirAba;
beforeEach(() => {
  cap.platform = "web";
  vi.clearAllMocks();
  esquecerAberturasDaPaginaPublica();
  abrirAba = vi.spyOn(window, "open").mockImplementation(() => null);
});
afterEach(() => {
  abrirAba.mockRestore();
  cleanup();
});

describe("D-PROD-537 — página pública no navegador", () => {
  it("P1: endereço absoluto com o site oficial no app e a origem atual no site", () => {
    expect(enderecoDaPaginaPublica("termos", { aparelho: true })).toBe(`${SITE_OFICIAL}/termos`);
    expect(enderecoDaPaginaPublica("privacidade", { aparelho: true })).toBe(`${SITE_OFICIAL}/privacidade`);
    expect(enderecoDaPaginaPublica("suporte", { aparelho: false, origem: "https://previa.exemplo.com" })).toBe(
      "https://previa.exemplo.com/suporte",
    );
    expect(enderecoDaPaginaPublica("suporte", { aparelho: false })).toBe(`${window.location.origin}/suporte`);
    expect(enderecoDaPaginaPublica("nao-existe", { aparelho: true })).toBeNull();
    expect(SITE_OFICIAL.startsWith("https://")).toBe(true);
  });

  it("P2: iOS e Android usam o navegador interno; o site abre numa aba nova; sem navegador interno, a aba", async () => {
    for (const plataforma of ["ios", "android"]) {
      cap.platform = plataforma;
      Browser.open.mockClear();
      esquecerAberturasDaPaginaPublica();
      expect(await abrirPaginaPublica("privacidade")).toBe(true);
      expect(Browser.open).toHaveBeenCalledWith({ url: `${SITE_OFICIAL}/privacidade` });
    }
    expect(abrirAba).not.toHaveBeenCalled();

    cap.platform = "web";
    Browser.open.mockClear();
    await abrirPaginaPublica("termos");
    expect(Browser.open).not.toHaveBeenCalled();
    // D-PROD-563: no site, a aba de nome fixo (reaproveitada), não uma aba nova a cada clique.
    expect(abrirAba).toHaveBeenCalledWith(`${window.location.origin}/termos`, JANELA_DAS_PAGINAS);

    cap.platform = "ios";
    abrirAba.mockClear();
    esquecerAberturasDaPaginaPublica();
    Browser.open.mockRejectedValueOnce(new Error("não implementado"));
    await abrirPaginaPublica("suporte");
    expect(abrirAba).toHaveBeenCalledWith(`${SITE_OFICIAL}/suporte`, "_blank", "noopener,noreferrer");

    expect(await abrirPaginaPublica("nao-existe")).toBe(false);
  });

  it("P3: a linha com ficaAberta não fecha a folha; a linha comum fecha", async () => {
    const { default: FolhaDeMenu } = await import("@/components/common/FolhaDeMenu");
    const aoFechar = vi.fn();
    const aoEscolher = vi.fn();
    render(
      <FolhaDeMenu
        aberta
        aoFechar={aoFechar}
        aoEscolher={aoEscolher}
        titulo="Conta"
        testId="folha"
        itens={[
          {
            id: "grupo-ajuda",
            titulo: "Ajuda",
            emLinha: true,
            filhos: [
              { id: "legal:termos", titulo: "Termos de Uso", simbolo: "doc.text", abre: true, ficaAberta: true },
              { id: "comum", titulo: "Comum", abre: true },
            ],
          },
        ]}
      />,
    );
    const termos = screen.getByRole("menuitem", { name: "Termos de Uso" });
    // a linha agrupada limpa: ícone de contorno, título e a setinha no fim
    expect(termos.querySelector(".mk-fm__icone svg")).not.toBeNull();
    expect(termos.querySelector(".mk-fm__seta")).not.toBeNull();
    await act(async () => fireEvent.click(termos));
    expect(aoEscolher).toHaveBeenCalledWith("legal:termos");
    expect(aoFechar).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Comum" })));
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("P4: o rodapé da entrada abre a página pública sem navegar no app", async () => {
    const { default: NativeLoginForm } = await import("@/components/auth/NativeLoginForm");
    render(<NativeLoginForm entrar={vi.fn()} onAutenticado={vi.fn()} />);
    const nav = screen.getByRole("navigation", { name: "Documentos legais" });
    for (const [nome, rotulo] of [
      ["privacidade", "Privacidade"],
      ["termos", "Termos"],
      ["suporte", "Suporte"],
      ["excluir-conta", "Excluir conta"],
    ]) {
      abrirAba.mockClear();
      const link = /** @type {HTMLAnchorElement} */ ([...nav.querySelectorAll("a")].find((a) => a.textContent === rotulo));
      expect(link.getAttribute("href")).toBe(`/${nome}`);
      const evento = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
      await act(async () => {
        link.dispatchEvent(evento);
      });
      expect(evento.defaultPrevented).toBe(true);
      expect(abrirAba).toHaveBeenCalledWith(`${window.location.origin}/${nome}`, JANELA_DAS_PAGINAS);
    }

    cap.platform = "ios";
    const link = /** @type {HTMLAnchorElement} */ (nav.querySelector('a[href="/termos"]'));
    await act(async () => {
      link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(Browser.open).toHaveBeenCalledWith({ url: `${SITE_OFICIAL}/termos` });
  });

  it("P5: os menus da conta não navegam mais para as rotas legais dentro do app", () => {
    const layout = ler("src/Layout.jsx");
    expect(layout).not.toMatch(/navigate\(\s*["'`]\/(privacidade|termos|suporte)/);
    expect(layout).not.toMatch(/navigate\(`\/\$\{id\.slice\(6\)\}`\)/);
    // D-PROD-649: as páginas moram no descritor único do menu da conta, com `ficaAberta`; o Layout abre pela escolha.
    const menuDaConta = ler("src/lib/conta/menuDaConta.js");
    for (const nome of ["privacidade", "termos", "suporte"]) expect(menuDaConta).toContain(`id: "${nome}"`);
    expect(menuDaConta).toMatch(/id: `legal:\$\{p\.id\}`[\s\S]*?ficaAberta: true/);
    expect(layout).toContain('escolha.tipo === "pagina" && escolha.valor) void abrirPaginaPublica(escolha.valor)');
  });
});
