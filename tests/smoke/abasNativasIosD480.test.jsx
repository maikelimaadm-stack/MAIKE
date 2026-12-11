/**
 * D-PROD-480 — no iPhone, a barra de baixo é a do sistema.
 *   A1: as abas da página viram as do sistema (mesma ordem, título, trava; um símbolo para cada aba).
 *   A2: a âncora (a barra da página, invisível) diz quando a barra do sistema aparece.
 *   A3: fora do iPhone com o build novo, nada é chamado e vale a barra da página.
 *   A4: no iPhone, a página manda as abas, a ativa, o tema e quando aparecer; o toque volta para a página.
 *   A5: com uma janela travando a página, o toque só fecha a janela.
 *   A6: se a chamada falha, volta a barra da página.
 *   A7: o código nativo, o projeto e a página falam os mesmos nomes; a âncora não recebe toque.
 */
import fs from "node:fs";
import path from "node:path";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  plataforma: "ios",
  temPlugin: true,
  /** @type {Record<string, any>} */
  plugin: {},
  /** @type {((e: any) => void) | null} */
  ouvinte: null,
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    getPlatform: () => estado.plataforma,
    isPluginAvailable: () => estado.temPlugin,
  },
  registerPlugin: () => estado.plugin,
}));

import {
  SIMBOLO_DA_ABA,
  abasNativasDisponiveis,
  abasParaOSistema,
  ancoraAparece,
  corDaAbaAtiva,
  paginaTravada,
} from "@/lib/nativo/abasNativasIos";
import { useAbasNativasIos } from "@/lib/nativo/useAbasNativasIos";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

const PAGINAS = [
  { id: "pec-mapa-geral", url: "MapaGeral", label: "Mapa" },
  { id: "__modulos", url: null, label: "Módulos" },
  { id: "pec-lotes", url: "CadastroLotes", label: "Entradas" },
  { id: "pec-bebedouros", url: "Bebedouros", label: "Bebedouros" },
];
const ITENS = abasParaOSistema(PAGINAS, (url) => url !== "Bebedouros");

/** Uma âncora na tela, medida como a barra de baixo do celular. */
function porAncora({ coberta = false } = {}) {
  const nav = document.createElement("nav");
  document.body.appendChild(nav);
  nav.getBoundingClientRect = () => /** @type {any} */ ({ left: 0, top: 770, width: 393, height: 82 });
  const outra = document.createElement("div");
  document.body.appendChild(outra);
  /** @type {any} */ (document).elementFromPoint = () => (coberta ? outra : nav);
  return nav;
}

beforeEach(() => {
  estado.plataforma = "ios";
  estado.temPlugin = true;
  estado.ouvinte = null;
  estado.plugin.definirAbas = vi.fn(async () => ({ altura: 0 }));
  estado.plugin.marcarAba = vi.fn(async () => ({}));
  estado.plugin.mostrarAbas = vi.fn(async () => ({ altura: 83 }));
  estado.plugin.definirTema = vi.fn(async () => ({}));
  estado.plugin.addListener = vi.fn(async (_nome, fn) => {
    estado.ouvinte = fn;
    return { remove: vi.fn() };
  });
});

afterEach(() => {
  document.body.innerHTML = "";
  document.body.style.pointerEvents = "";
  delete (/** @type {any} */ (document).elementFromPoint);
  vi.useRealTimers();
});

describe("D-PROD-480 — as abas da página no formato do sistema", () => {
  it("A1: mesma ordem, título e trava; um símbolo do sistema para cada aba da barra", () => {
    expect(ITENS).toEqual([
      { id: "pec-mapa-geral", titulo: "Mapa", simbolo: "map", travada: false },
      // D-PROD-564: "Módulos" é a grade e "Entradas" as ripas da cerca (os ícones novos da página).
      { id: "__modulos", titulo: "Módulos", simbolo: "square.grid.2x2", travada: false },
      { id: "pec-lotes", titulo: "Entradas", simbolo: "rectangle.split.3x1", travada: false },
      { id: "pec-bebedouros", titulo: "Bebedouros", simbolo: "drop", travada: true },
    ]);
    // toda aba fixa da barra da página tem símbolo
    const layout = ler("src/Layout.jsx");
    const bloco = layout.slice(layout.indexOf("const FIXED_MOBILE_NAV_ITEMS = ["), layout.indexOf("}];", layout.indexOf("const FIXED_MOBILE_NAV_ITEMS = [")));
    const ids = [...bloco.matchAll(/\{ id: "([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBe(5); // D-PROD-504: Início entrou como a primeira aba
    for (const id of ids) expect(SIMBOLO_DA_ABA, id).toHaveProperty([id]);
  });

  it("A1: a cor da aba ativa vem do Design System (só aceita #rrggbb)", () => {
    document.documentElement.style.setProperty("--ds-acento-texto", " #15803D ");
    expect(corDaAbaAtiva()).toBe("#15803D");
    document.documentElement.style.setProperty("--ds-acento-texto", "rgb(1,2,3)");
    expect(corDaAbaAtiva()).toBeUndefined();
    document.documentElement.style.removeProperty("--ds-acento-texto");
  });
});

describe("D-PROD-480 — a âncora", () => {
  it("A2: aparece quando está na tela e nada a cobre", () => {
    expect(ancoraAparece(porAncora())).toBe(true);
  });
  it("A2: some quando uma janela a cobre, quando sai da tela e quando não existe", () => {
    expect(ancoraAparece(porAncora({ coberta: true }))).toBe(false);
    const escondida = porAncora();
    escondida.style.display = "none";
    expect(ancoraAparece(escondida)).toBe(false);
    expect(ancoraAparece(null)).toBe(false);
    const solta = document.createElement("nav");
    expect(ancoraAparece(solta)).toBe(false);
  });
  it("A5: a página travada é a que não recebe toque (menu ou lista aberta)", () => {
    expect(paginaTravada()).toBe(false);
    document.body.style.pointerEvents = "none";
    expect(paginaTravada()).toBe(true);
  });
});

describe("D-PROD-480 — a barra do sistema ligada à página", () => {
  /** @param {Partial<Parameters<typeof useAbasNativasIos>[0]>} [extra] */
  const montar = (extra = {}) => {
    const ancoraRef = { current: porAncora() };
    const aoTocar = vi.fn();
    const saida = renderHook((/** @type {any} */ p) => useAbasNativasIos(p), {
      initialProps: { ligada: true, itens: ITENS, ativa: "pec-mapa-geral", tema: "sistema", ancoraRef, aoTocar, ...extra },
    });
    return { ...saida, ancoraRef, aoTocar };
  };

  it("A3: no site e no Android nada é chamado e vale a barra da página", async () => {
    estado.plataforma = "web";
    expect(abasNativasDisponiveis()).toBe(false);
    const { result } = montar();
    await act(async () => {});
    expect(result.current).toBe(false);
    expect(estado.plugin.definirAbas).not.toHaveBeenCalled();
    expect(estado.plugin.mostrarAbas).not.toHaveBeenCalled();
  });

  it("A3: no iPhone com o build antigo (sem a barra do sistema) vale a barra da página", async () => {
    estado.temPlugin = false;
    const { result } = montar();
    await act(async () => {});
    expect(result.current).toBe(false);
    expect(estado.plugin.definirAbas).not.toHaveBeenCalled();
  });

  it("A4: manda as abas escondidas, depois a ativa, o tema e mostra com a âncora na tela", async () => {
    const { result, rerender, ancoraRef, aoTocar } = montar();
    await waitFor(() => expect(result.current).toBe(true));
    expect(estado.plugin.definirAbas).toHaveBeenCalledTimes(1);
    expect(estado.plugin.definirAbas.mock.calls[0][0]).toMatchObject({ itens: ITENS, ativa: "pec-mapa-geral", visivel: false });
    await waitFor(() => expect(estado.plugin.mostrarAbas).toHaveBeenLastCalledWith({ visivel: true }));
    expect(estado.plugin.marcarAba).toHaveBeenLastCalledWith({ id: "pec-mapa-geral" });
    expect(estado.plugin.definirTema).toHaveBeenLastCalledWith({ tema: "sistema" });

    rerender({ ligada: true, itens: ITENS, ativa: "pec-lotes", tema: "escuro", ancoraRef, aoTocar });
    await waitFor(() => expect(estado.plugin.marcarAba).toHaveBeenLastCalledWith({ id: "pec-lotes" }));
    expect(estado.plugin.definirTema).toHaveBeenLastCalledWith({ tema: "escuro" });
    // a mesma lista não refaz a barra
    expect(estado.plugin.definirAbas).toHaveBeenCalledTimes(1);
  });

  it("A4: o toque numa aba chama a página; com registro aberto a barra some", async () => {
    const { result, rerender, ancoraRef, aoTocar } = montar();
    await waitFor(() => expect(result.current).toBe(true));
    await waitFor(() => expect(estado.ouvinte).toBeTypeOf("function"));
    act(() => estado.ouvinte?.({ id: "pec-lotes" }));
    expect(aoTocar).toHaveBeenCalledWith("pec-lotes");

    rerender({ ligada: false, itens: ITENS, ativa: "pec-lotes", tema: "sistema", ancoraRef, aoTocar });
    await waitFor(() => expect(result.current).toBe(false));
    expect(estado.plugin.mostrarAbas).toHaveBeenLastCalledWith({ visivel: false });
  });

  it("A4: uma janela por cima da âncora esconde a barra do sistema", async () => {
    const { result } = montar();
    await waitFor(() => expect(result.current).toBe(true));
    await waitFor(() => expect(estado.plugin.mostrarAbas).toHaveBeenLastCalledWith({ visivel: true }));
    const janela = document.createElement("div");
    /** @type {any} */ (document).elementFromPoint = () => janela;
    await act(async () => {
      document.body.appendChild(janela);
    });
    await waitFor(() => expect(estado.plugin.mostrarAbas).toHaveBeenLastCalledWith({ visivel: false }));
  });

  it("A5: com a página travada, o toque só fecha a janela de cima", async () => {
    const { result, aoTocar } = montar();
    await waitFor(() => expect(result.current).toBe(true));
    await waitFor(() => expect(estado.ouvinte).toBeTypeOf("function"));
    const teclas = vi.fn();
    document.addEventListener("keydown", teclas);
    document.body.style.pointerEvents = "none";
    act(() => estado.ouvinte?.({ id: "pec-lotes" }));
    document.removeEventListener("keydown", teclas);
    expect(aoTocar).not.toHaveBeenCalled();
    expect(teclas).toHaveBeenCalledTimes(1);
    expect(teclas.mock.calls[0][0].key).toBe("Escape");
  });

  it("A6: se a barra do sistema recusa, vale a barra da página", async () => {
    estado.plugin.definirAbas = vi.fn(async () => {
      throw new Error("A barra do sistema só vale no iPhone.");
    });
    const { result } = montar();
    await act(async () => {});
    expect(result.current).toBe(false);
    expect(estado.plugin.mostrarAbas).not.toHaveBeenCalled();
  });

  it("A6: se mostrar falha depois de ligada, volta a barra da página", async () => {
    estado.plugin.mostrarAbas = vi.fn(async ({ visivel }) => {
      if (visivel) throw new Error("falhou");
      return {};
    });
    const { result } = montar();
    await waitFor(() => expect(estado.plugin.mostrarAbas).toHaveBeenCalledWith({ visivel: true }));
    await waitFor(() => expect(result.current).toBe(false));
  });
});

describe("D-PROD-480 — o código nativo, o projeto e a página falam os mesmos nomes", () => {
  const swift = ler("ios/App/App/NavegacaoNativa.swift");
  const js = ler("src/lib/nativo/abasNativasIos.js");

  it("A7: o plugin e os quatro métodos existem nos dois lados; o evento é abaTocada", () => {
    expect(swift).toMatch(/public let jsName = "NavegacaoNativa"/);
    expect(js).toMatch(/const NOME = "NavegacaoNativa"/);
    for (const metodo of ["definirAbas", "marcarAba", "mostrarAbas", "definirTema"]) {
      expect(swift, metodo).toContain(`CAPPluginMethod(name: "${metodo}", returnType: CAPPluginReturnPromise)`);
      expect(swift, metodo).toContain(`@objc func ${metodo}(_ call: CAPPluginCall)`);
      expect(js, metodo).toContain(`NavegacaoNativa.${metodo}(`);
    }
    expect(swift).toContain('notifyListeners("abaTocada"');
    expect(js).toContain('addListener("abaTocada"');
  });

  it("A7: o arquivo está no projeto e a janela do app é a casa (página + barra)", () => {
    const projeto = ler("ios/App/App.xcodeproj/project.pbxproj");
    expect(projeto.match(/NavegacaoNativa\.swift in Sources/g)?.length).toBe(2);
    expect(projeto.match(/path = NavegacaoNativa\.swift;/g)?.length).toBe(1);
    const cena = ler("ios/App/App/SceneDelegate.swift");
    expect(cena).toContain("window?.rootViewController = CasaViewController()");
    expect(swift).toContain("bridge?.registerPluginInstance(NavegacaoNativaPlugin())");
    // só no iPhone, e sem abas a barra não aparece
    expect(swift).toContain("UIDevice.current.userInterfaceIdiom == .phone");
    expect(swift).toContain("abas.view.isHidden = true");
  });

  it("A7: a âncora fica invisível, sem toque nos itens, e a página usa a barra do sistema pelo hook", () => {
    const css = ler("src/styles/maike-mobile-shell.css");
    expect(css).toMatch(/\.mk-tabbar\.mk-tabbar--nativa \{\s*opacity: 0 !important;\s*pointer-events: auto !important;\s*\}/);
    expect(css).toMatch(/\.mk-tabbar\.mk-tabbar--nativa > \* \{\s*pointer-events: none !important;\s*\}/);
    const layout = ler("src/Layout.jsx");
    expect(layout).toContain("useAbasNativasIos({");
    expect(layout).toContain('mk-tabbar${barraDoSistema ? " mk-tabbar--nativa" : ""}');
    expect(layout).toContain("ref={navInferiorRef}");
  });

  it("A7: só o módulo da barra pergunta pela plataforma, e está na lista da paridade (R14)", () => {
    const lista = JSON.parse(ler("config/paridade-app-site.json")).permitidos.map((/** @type {any} */ p) => p.arquivo);
    expect(lista).toContain("src/lib/nativo/abasNativasIos.js");
    expect(ler("src/lib/nativo/useAbasNativasIos.js")).not.toMatch(/@capacitor\/core|ehIos|isAppNativo/);
  });
});
