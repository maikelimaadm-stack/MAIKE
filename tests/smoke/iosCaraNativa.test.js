// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const cap = { native: false, platform: "web" };
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => cap.native, getPlatform: () => cap.platform },
}));
vi.mock("@capacitor/haptics", () => ({
  Haptics: { impact: vi.fn(async () => {}), selectionChanged: vi.fn(async () => {}), notification: vi.fn(async () => {}) },
  ImpactStyle: { Light: "LIGHT" },
  NotificationType: { Success: "SUCCESS" },
}));
const Browser = { open: vi.fn(async () => {}) };
vi.mock("@capacitor/browser", () => ({ Browser }));

const { ehLinkExterno, ligarLinksExternosIos } = await import("@/lib/nativo/linksExternosIos");
const { ligarComportamentoNativoIos } = await import("@/lib/nativo/comportamentoNativoIos");
const { ACAO } = await import("@/lib/nativo/hapticaIos");

const raiz = process.cwd();
const ler = (p) => readFileSync(resolve(raiz, p), "utf8");

beforeEach(() => {
  cap.platform = "web";
  vi.clearAllMocks();
  document.body.innerHTML = "";
  document.documentElement.classList.remove("plataforma-ios");
});

describe("ehLinkExterno", () => {
  const o = "capacitor://localhost";
  it("true só para http/https de outra origem", () => {
    expect(ehLinkExterno("https://www.makgestao.com", o)).toBe(true);
    expect(ehLinkExterno("http://exemplo.org/x?y=1", o)).toBe(true);
  });
  it("falso para o resto", () => {
    for (const h of ["mailto:a@b.com", "tel:+5511", "sms:123", "#topo", "/privacidade", "pagina", "blob:abc", "data:text/plain,a", "capacitor://localhost/x", "", null, undefined]) {
      expect(ehLinkExterno(h, o)).toBe(false);
    }
    expect(ehLinkExterno("https://app.local/x", "https://app.local")).toBe(false);
  });
});

describe("ligarLinksExternosIos", () => {
  const clica = (html, sel = "a", init = {}) => {
    document.body.innerHTML = html;
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
    document.querySelector(sel).dispatchEvent(ev);
    return ev;
  };
  it("iOS: externo abre no navegador interno e cancela o clique", () => {
    cap.platform = "ios";
    const off = ligarLinksExternosIos(document);
    const ev = clica('<a href="https://www.makgestao.com"><span>x</span></a>', "span");
    expect(ev.defaultPrevented).toBe(true);
    expect(Browser.open).toHaveBeenCalledWith({ url: "https://www.makgestao.com/" });
    off();
  });
  it("iOS: mailto, tel, relativo, âncora e modificadores não chamam", () => {
    cap.platform = "ios";
    const off = ligarLinksExternosIos(document);
    for (const h of ["mailto:a@b.com", "tel:123", "/termos", "#x"]) {
      const ev = clica(`<a href="${h}">l</a>`);
      expect(ev.defaultPrevented).toBe(false);
    }
    clica('<a href="https://x.com">l</a>', "a", { metaKey: true });
    expect(Browser.open).not.toHaveBeenCalled();
    off();
  });
  it("fora do iOS não liga", () => {
    cap.platform = "android";
    ligarLinksExternosIos(document);
    const ev = clica('<a href="https://x.com">l</a>');
    expect(ev.defaultPrevented).toBe(false);
    expect(Browser.open).not.toHaveBeenCalled();
  });
});

describe("classe plataforma-ios", () => {
  it("só no iOS; desligar tira", () => {
    cap.platform = "android";
    ligarComportamentoNativoIos()();
    expect(document.documentElement.classList.contains("plataforma-ios")).toBe(false);
    cap.platform = "ios";
    const off = ligarComportamentoNativoIos();
    expect(document.documentElement.classList.contains("plataforma-ios")).toBe(true);
    off();
    expect(document.documentElement.classList.contains("plataforma-ios")).toBe(false);
  });
});

describe("ios-nativo.css", () => {
  it("toda regra começa por html.plataforma-ios e é importado em main.jsx", () => {
    const css = ler("src/styles/ios-nativo.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const seletores = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1].split(",").map((s) => s.trim()));
    expect(seletores.length).toBeGreaterThan(10);
    for (const s of seletores) expect(s.startsWith("html.plataforma-ios")).toBe(true);
    expect(css).not.toMatch(/@media/);
    expect(ler("src/main.jsx")).toMatch(/import\s+['"]@\/styles\/ios-nativo\.css['"]/);
  });
  it("index.html põe a classe só no iOS", () => {
    const html = ler("index.html");
    expect(html).toMatch(/getPlatform\(\)==="ios"\)document\.documentElement\.classList\.add\("plataforma-ios"\)/);
  });
});

describe("capacitor.config.json", () => {
  it("ios.allowsLinkPreview=false e o resto igual", () => {
    const c = JSON.parse(ler("capacitor.config.json"));
    expect(c.ios).toEqual({ allowsLinkPreview: false, webContentsDebuggingEnabled: false });
    expect(c.android).toEqual({ allowMixedContent: false, webContentsDebuggingEnabled: false });
    expect(c.server).toEqual({ androidScheme: "https", iosScheme: "capacitor" });
  });
});

describe("regex de háptica", () => {
  it("cobre as ações novas no início do texto", () => {
    for (const t of ["Salvar", "Excluir", "Apagar", "Remover", "Confirmar", " Concluir tarefa", "Enviar", "Finalizar", "Registrar pesagem"]) {
      expect(ACAO.test(t)).toBe(true);
    }
    for (const t of ["Cancelar", "Voltar", "Reenviar"]) expect(ACAO.test(t)).toBe(false);
  });
});
