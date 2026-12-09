/**
 * D-PROD-482 — no iPhone, o topo é o do sistema.
 *   T1: o cabeçalho da página vira a descrição do sistema (título, subtítulo, botões de cada lado, na ordem).
 *   T2: o cabeçalho de edição: descartar à esquerda; ações e salvar à direita, salvar em destaque; salvando gira.
 *   T3: cada ícone que o cabeçalho usa hoje tem um símbolo do sistema.
 *   T4: os menus (usuário, empresa) vão pelo nome do botão; a escolha chama a ação da página.
 *   T5: o toque na barra do sistema vira o toque no botão da página; botão desativado não age.
 *   T6: fora do iPhone com o build novo, nada é chamado e vale o cabeçalho da página.
 *   T7: no iPhone, a página manda a descrição com o lugar; uma janela por cima esconde a barra do sistema (app de
 *       antes) sem trazer de volta o cabeçalho da página (D-PROD-488); falha volta ao da página.
 *   T8: o código nativo, o projeto e a página falam os mesmos nomes.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, renderHook, waitFor } from "@testing-library/react";
import { AlertTriangle, Check, CheckCircle2, ChevronLeft, CloudOff, CloudUpload, Loader2, MapPinned, Paperclip, X } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  plataforma: "ios",
  temPlugin: true,
  /** @type {Record<string, any>} */
  plugin: {},
  /** @type {Record<string, (e: any) => void>} */
  ouvintes: {},
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    getPlatform: () => estado.plataforma,
    isPluginAvailable: () => estado.temPlugin,
  },
  registerPlugin: () => estado.plugin,
}));
vi.mock("@capacitor/action-sheet", () => ({ ActionSheet: {}, ActionSheetButtonStyle: {} }));

import {
  SIMBOLO_DO_ICONE,
  SIMBOLO_PADRAO,
  acionar,
  centroDoTopo,
  corEmHex,
  escolher,
  lerTopo,
  registrarMenuDoTopo,
} from "@/lib/nativo/topoNativoIos";
import { useMenuDoTopo, useTopoNativoIos } from "@/lib/nativo/useTopoNativoIos";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const icone = (/** @type {any} */ Icone, classe = "") => renderToStaticMarkup(<Icone className={classe} />);

/** O cabeçalho comum do celular, como o Layout o desenha. */
function cabecalhoComum({ voltar = true, empresa = true } = {}) {
  const div = document.createElement("div");
  div.className = "mk-mhdr md:hidden";
  div.innerHTML = `
    ${voltar ? `<button type="button" class="mk-mhdr__back" aria-label="Voltar"><span>${icone(ChevronLeft)}</span></button>` : `<span class="mk-mhdr__gap"></span>`}
    <button type="button" class="mk-mhdr__main" ${empresa ? `data-topo-menu="empresa"` : ""} aria-label="Trocar empresa">
      <span class="mk-mhdr__title">Bebedouros</span>
      <span class="mk-mhdr__sub"><span>Fazenda  Boa Vista</span></span>
    </button>
    <button type="button" data-testid="botao-sincronizacao" data-topo-cor="" aria-label="Sincronização: 3 aguardando envio">
      ${icone(CloudUpload)}<span data-topo-selo="">3</span>
    </button>
    <button type="button" aria-haspopup="menu" data-topo-menu="usuario" data-topo-simbolo="person.crop.circle"><div><span>M</span></div></button>`;
  document.body.appendChild(div);
  return div;
}

/** O cabeçalho de edição: ✕, título, ações e ✓. */
function cabecalhoDeEdicao({ salvando = false } = {}) {
  const div = document.createElement("div");
  div.className = "mk-mhdr mk-mhdr--edit md:hidden";
  div.innerHTML = `
    <button type="button" class="mk-mhdr__round" aria-label="Descartar">${icone(X)}</button>
    <div class="mk-mhdr__center"><span class="mk-mhdr__title">Lote 12</span><span class="mk-mhdr__sub"><span>L-012 • Edição</span></span></div>
    <div class="mk-mhdr__acoes">
      <button type="button" class="mk-mhdr__round" aria-label="Anexos">${icone(Paperclip)}</button>
      <button type="submit" form="f1" class="mk-mhdr__round mk-mhdr__round--salvar" ${salvando ? "disabled" : ""} aria-label="${salvando ? "Salvando…" : "Salvar"}">
        ${salvando ? icone(Loader2, "animate-spin") : icone(Check)}
      </button>
    </div>`;
  document.body.appendChild(div);
  return div;
}

/** A âncora medida como o cabeçalho do celular; `coberta` põe outra coisa na frente. */
function medir(/** @type {HTMLElement} */ ancora, { coberta = false } = {}) {
  ancora.getBoundingClientRect = () => /** @type {any} */ ({ left: 10, top: 62, width: 373, height: 64 });
  const outra = document.createElement("div");
  document.body.appendChild(outra);
  /** @type {any} */ (document).elementFromPoint = () => (coberta ? outra : ancora);
}

beforeEach(() => {
  estado.plataforma = "ios";
  estado.temPlugin = true;
  estado.ouvintes = {};
  estado.plugin.definirTopo = vi.fn(async () => ({}));
  estado.plugin.mostrarTopo = vi.fn(async () => ({}));
  estado.plugin.addListener = vi.fn(async (nome, fn) => {
    estado.ouvintes[nome] = fn;
    return { remove: vi.fn() };
  });
});

afterEach(() => {
  document.body.innerHTML = "";
  document.body.style.pointerEvents = "";
  vi.restoreAllMocks();
});

describe("D-PROD-482 — o cabeçalho da página descrito para o sistema", () => {
  it("T1: título, subtítulo e os botões de cada lado, na ordem da página", () => {
    const { descricao, alvos } = lerTopo(cabecalhoComum());
    expect(descricao.titulo).toBe("Bebedouros");
    expect(descricao.subtitulo).toBe("Fazenda Boa Vista");
    expect(descricao.esquerda).toEqual([
      { id: "b0", simbolo: "chevron.left", rotulo: "Voltar", desativado: false, destaque: false, girando: false },
    ]);
    expect(descricao.direita.map((b) => [b.id, b.simbolo, b.rotulo])).toEqual([
      ["b1", "icloud.and.arrow.up", "Sincronização: 3 aguardando envio"],
      ["b2", "person.crop.circle", "M"],
    ]);
    expect(descricao.direita[0].selo).toBe("3");
    expect(alvos.get("b0")?.className).toBe("mk-mhdr__back");
    expect(alvos.get("titulo")?.className).toBe("mk-mhdr__main");
  });

  it("T1: sem voltar, a esquerda fica vazia; o título sem menu registrado não é tocável", () => {
    const { descricao } = lerTopo(cabecalhoComum({ voltar: false, empresa: false }));
    expect(descricao.esquerda).toEqual([]);
    expect(descricao.tituloTocavel).toBe(false);
    expect(descricao.menuDoTitulo).toEqual([]);
  });

  it("T2: edição: descartar à esquerda; ação e salvar à direita, salvar em destaque", () => {
    const { descricao } = lerTopo(cabecalhoDeEdicao());
    expect(descricao.titulo).toBe("Lote 12");
    expect(descricao.subtitulo).toBe("L-012 • Edição");
    expect(descricao.esquerda.map((b) => [b.simbolo, b.rotulo])).toEqual([["xmark", "Descartar"]]);
    expect(descricao.direita.map((b) => [b.simbolo, b.rotulo, b.destaque, b.girando, b.desativado])).toEqual([
      ["paperclip", "Anexos", false, false, false],
      ["checkmark", "Salvar", true, false, false],
    ]);
  });

  it("T2: salvando: o botão gira e fica desativado", () => {
    const salvar = lerTopo(cabecalhoDeEdicao({ salvando: true })).descricao.direita[1];
    expect(salvar).toMatchObject({ rotulo: "Salvando…", destaque: true, girando: true, desativado: true });
  });

  it("T3: cada ícone que o cabeçalho usa hoje tem um símbolo do sistema", () => {
    for (const Icone of [X, Check, Loader2, ChevronLeft, CloudUpload, CloudOff, AlertTriangle, CheckCircle2, Paperclip, MapPinned]) {
      const div = document.createElement("div");
      div.innerHTML = `<button>${icone(Icone)}</button>`;
      const classes = Array.from(/** @type {SVGElement} */ (div.querySelector("svg")).classList);
      const simbolo = classes.map((c) => SIMBOLO_DO_ICONE[/** @type {keyof typeof SIMBOLO_DO_ICONE} */ (c)]).find(Boolean);
      expect(simbolo, classes.join(" ")).toBeTruthy();
      expect(simbolo).not.toBe(SIMBOLO_PADRAO);
    }
  });

  it("T3: a cor do ícone vira #rrggbb; o resto fica sem cor", () => {
    expect(corEmHex("rgb(5, 150, 105)")).toBe("#059669");
    expect(corEmHex("rgba(217, 119, 6, 0.9)")).toBe("#d97706");
    expect(corEmHex("canvastext")).toBeUndefined();
    expect(corEmHex("")).toBeUndefined();
  });

  it("T1: o lugar da barra é o meio do cabeçalho na tela", () => {
    const ancora = cabecalhoComum();
    medir(ancora);
    expect(centroDoTopo(ancora)).toBe(94);
  });
});

describe("D-PROD-482 — os menus e o toque", () => {
  it("T4: o menu do botão e o do título vão pelo nome; a escolha chama a ação da página", () => {
    const aoEscolherUsuario = vi.fn();
    const aoEscolherEmpresa = vi.fn();
    const semUsuario = registrarMenuDoTopo("usuario", { itens: [{ id: "sair", titulo: "Sair", destrutivo: true }], aoEscolher: aoEscolherUsuario });
    const semEmpresa = registrarMenuDoTopo("empresa", {
      titulo: "Trocar empresa",
      itens: [{ id: "7", titulo: "Fazenda Boa Vista", marcado: true }],
      aoEscolher: aoEscolherEmpresa,
    });
    const { descricao, alvos } = lerTopo(cabecalhoComum());
    expect(descricao.direita[1].menu).toEqual([{ id: "sair", titulo: "Sair", destrutivo: true }]);
    expect(descricao.tituloDoMenu).toBe("Trocar empresa");
    expect(descricao.menuDoTitulo).toEqual([{ id: "7", titulo: "Fazenda Boa Vista", marcado: true }]);

    expect(escolher(alvos, "b2", "sair")).toBe(true);
    expect(aoEscolherUsuario).toHaveBeenCalledWith("sair");
    expect(escolher(alvos, "titulo", "7")).toBe(true);
    expect(aoEscolherEmpresa).toHaveBeenCalledWith("7");
    expect(escolher(alvos, "b0", "x")).toBe(false);

    semUsuario();
    semEmpresa();
    expect(lerTopo(cabecalhoComum()).descricao.direita[1].menu).toBeUndefined();
  });

  it("T4: useMenuDoTopo registra os itens e usa sempre a ação mais nova", () => {
    const primeira = vi.fn();
    const segunda = vi.fn();
    const itens = [{ id: "a", titulo: "A" }];
    const { rerender, unmount } = renderHook(({ acao }) => useMenuDoTopo("usuario", { itens, aoEscolher: acao }), {
      initialProps: { acao: primeira },
    });
    rerender({ acao: segunda });
    const { alvos } = lerTopo(cabecalhoComum());
    escolher(alvos, "b2", "a");
    expect(primeira).not.toHaveBeenCalled();
    expect(segunda).toHaveBeenCalledWith("a");
    unmount();
    expect(lerTopo(cabecalhoComum()).descricao.direita[1].menu).toBeUndefined();
  });

  it("T5: o toque vira o clique no botão da página; desativado e fora da tela não agem", () => {
    const ancora = cabecalhoDeEdicao();
    const cliques = vi.fn();
    ancora.addEventListener("click", (e) => cliques(/** @type {HTMLElement} */ (e.target).getAttribute("aria-label")));
    const { alvos } = lerTopo(ancora);
    expect(acionar(alvos.get("b0"))).toBe(true);
    expect(cliques).toHaveBeenCalledWith("Descartar");

    const salvar = /** @type {HTMLButtonElement} */ (alvos.get("b2"));
    salvar.disabled = true;
    expect(acionar(salvar)).toBe(false);
    ancora.remove();
    expect(acionar(alvos.get("b0"))).toBe(false);
    expect(acionar(undefined)).toBe(false);
  });

  it("T5: um botão que abre menu da página recebe o gesto que o abre", () => {
    const ancora = cabecalhoComum();
    const gesto = vi.fn();
    const usuario = /** @type {HTMLElement} */ (ancora.querySelector('[aria-haspopup="menu"]'));
    usuario.addEventListener("pointerdown", gesto);
    expect(acionar(usuario)).toBe(true);
    expect(gesto).toHaveBeenCalledTimes(1);
  });
});

describe("D-PROD-482 — a barra do sistema ligada ao cabeçalho", () => {
  const ligar = (/** @type {HTMLElement | null} */ ancora) => {
    const ancoraRef = { current: ancora };
    return renderHook(() => useTopoNativoIos({ ligada: true, ancoraRef }));
  };

  it("T6: no site e no Android nada é chamado e vale o cabeçalho da página", async () => {
    for (const plataforma of ["web", "android"]) {
      estado.plataforma = plataforma;
      const ancora = cabecalhoComum();
      medir(ancora);
      const { result, unmount } = ligar(ancora);
      await act(async () => {});
      expect(result.current).toBe(false);
      expect(estado.plugin.definirTopo).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("T6: no iPhone com o build sem o topo, a chamada é recusada e vale o cabeçalho da página", async () => {
    estado.plugin.definirTopo = vi.fn(async () => {
      throw new Error("not implemented");
    });
    const ancora = cabecalhoComum();
    medir(ancora);
    const { result } = ligar(ancora);
    await waitFor(() => expect(estado.plugin.definirTopo).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(result.current).toBe(false);
    expect(estado.plugin.mostrarTopo).toHaveBeenCalledWith({ visivel: false });
  });

  it("T7: manda a descrição com o lugar e aparece; o toque e a escolha voltam para a página", async () => {
    const aoEscolher = vi.fn();
    const sem = registrarMenuDoTopo("usuario", { itens: [{ id: "sair", titulo: "Sair" }], aoEscolher });
    const ancora = cabecalhoComum();
    medir(ancora);
    const cliques = vi.fn();
    ancora.addEventListener("click", (e) => cliques(/** @type {HTMLElement} */ (e.target).closest("button")?.getAttribute("aria-label")));
    const { result } = ligar(ancora);
    await waitFor(() => expect(result.current).toBe(true));
    const pedido = estado.plugin.definirTopo.mock.calls[0][0];
    expect(pedido).toMatchObject({ titulo: "Bebedouros", subtitulo: "Fazenda Boa Vista", centroY: 94, visivel: true });
    expect(pedido.esquerda).toHaveLength(1);
    expect(pedido.direita).toHaveLength(2);

    await waitFor(() => expect(estado.ouvintes.topoTocado).toBeTypeOf("function"));
    act(() => estado.ouvintes.topoTocado({ id: "b0" }));
    expect(cliques).toHaveBeenCalledWith("Voltar");
    act(() => estado.ouvintes.topoMenuEscolhido({ botao: "b2", item: "sair" }));
    expect(aoEscolher).toHaveBeenCalledWith("sair");
    sem();
  });

  it("T7: com a página travada (menu aberto), o toque só fecha a janela de cima", async () => {
    const ancora = cabecalhoComum();
    medir(ancora);
    const cliques = vi.fn();
    ancora.addEventListener("click", cliques);
    const teclas = vi.fn();
    document.addEventListener("keydown", (e) => teclas(e.key));
    const { result } = ligar(ancora);
    await waitFor(() => expect(result.current).toBe(true));
    await waitFor(() => expect(estado.ouvintes.topoTocado).toBeTypeOf("function"));
    document.body.style.pointerEvents = "none";
    act(() => estado.ouvintes.topoTocado({ id: "b0" }));
    expect(cliques).not.toHaveBeenCalled();
    expect(teclas).toHaveBeenCalledWith("Escape");
  });

  it("T7: uma janela por cima esconde a barra do sistema; o cabeçalho da página continua invisível (D-PROD-488)", async () => {
    const ancora = cabecalhoComum();
    medir(ancora);
    const { result } = ligar(ancora);
    await waitFor(() => expect(result.current).toBe(true));
    medir(ancora, { coberta: true });
    await waitFor(() => expect(estado.plugin.mostrarTopo).toHaveBeenCalledWith({ visivel: false }), { timeout: 2000 });
    // por baixo da janela não volta o modelo antigo
    expect(result.current).toBe(true);
    medir(ancora);
    await waitFor(() => expect(estado.plugin.definirTopo).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(estado.plugin.definirTopo.mock.calls[1][0]).toMatchObject({ visivel: true });
    expect(result.current).toBe(true);
  });

  it("T7: o cabeçalho mudou (salvando): a barra do sistema recebe a descrição nova", async () => {
    const ancora = cabecalhoDeEdicao();
    medir(ancora);
    const { result } = ligar(ancora);
    await waitFor(() => expect(result.current).toBe(true));
    const salvar = /** @type {HTMLButtonElement} */ (ancora.querySelector(".mk-mhdr__round--salvar"));
    salvar.disabled = true;
    salvar.setAttribute("aria-label", "Salvando…");
    await waitFor(() => expect(estado.plugin.definirTopo).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(estado.plugin.definirTopo.mock.calls[1][0].direita[1]).toMatchObject({ rotulo: "Salvando…", desativado: true });
  });

  it("T7: sem cabeçalho na tela (mapa, tela larga) a barra do sistema não aparece", async () => {
    const { result } = ligar(null);
    await act(async () => {});
    expect(result.current).toBe(false);
    expect(estado.plugin.definirTopo).not.toHaveBeenCalled();
  });
});

describe("D-PROD-482 — o código nativo, o projeto e a página falam os mesmos nomes", () => {
  const swift = ler("ios/App/App/NavegacaoNativa.swift");
  const topo = ler("ios/App/App/TopoNativo.swift");
  const pagina = ler("src/lib/nativo/abasNativasIos.js");

  it("T8: os dois métodos e os dois eventos existem nos dois lados", () => {
    for (const metodo of ["definirTopo", "mostrarTopo"]) {
      expect(swift).toContain(`CAPPluginMethod(name: "${metodo}"`);
      expect(swift).toContain(`@objc func ${metodo}(`);
      expect(pagina).toContain(`NavegacaoNativa.${metodo}(`);
    }
    for (const evento of ["topoTocado", "topoMenuEscolhido"]) {
      expect(swift).toContain(`notifyListeners("${evento}"`);
      expect(pagina).toContain(`addListener("${evento}"`);
    }
  });

  it("T8: os campos que a página manda são os que o código nativo lê", () => {
    for (const campo of ["titulo", "subtitulo", "tituloTocavel", "tituloDoMenu", "menuDoTitulo", "esquerda", "direita", "cor", "centroY", "visivel"]) {
      expect(swift, campo).toContain(`"${campo}"`);
    }
    for (const campo of ["id", "simbolo", "rotulo", "desativado", "destaque", "girando", "selo", "cor", "menu", "marcado", "destrutivo", "emLinha", "filhos"]) {
      expect(topo, campo).toContain(`objeto["${campo}"]`);
    }
  });

  it("T8: o arquivo está no projeto e a barra de cima recebe o toque dela", () => {
    const projeto = ler("ios/App/App.xcodeproj/project.pbxproj");
    expect(projeto).toContain("/* TopoNativo.swift in Sources */ = {isa = PBXBuildFile;");
    expect(projeto).toContain("path = TopoNativo.swift;");
    expect(projeto.split("\n").filter((linha) => linha.includes("TopoNativo.swift")).length).toBe(4);
    expect(swift).toContain("topo.instalar(em: view)");
    expect(swift).toContain("raiz.topo = topo.barra");
    expect(topo).toContain("configureWithTransparentBackground()");
  });

  it("T8: a âncora fica invisível, sem toque nos botões, e o Layout liga o topo pelo hook", () => {
    const css = ler("src/styles/maike-mobile-shell.css");
    expect(css).toMatch(/\.mk-mhdr\[data-topo-nativo\]\s*\{[^}]*opacity:\s*0\s*!important[^}]*pointer-events:\s*auto\s*!important/);
    expect(css).toMatch(/\.mk-mhdr\[data-topo-nativo\]\s*>\s*\*\s*\{[^}]*pointer-events:\s*none\s*!important/);
    const layout = ler("src/Layout.jsx");
    expect(layout).toContain("useTopoNativoIos({ ligada: true, ancoraRef: topoRef })");
    expect(layout.match(/ref=\{topoRef\}/g)?.length).toBe(2);
    expect(layout.match(/data-topo-nativo=\{topoDoSistema \? "" : undefined\}/g)?.length).toBe(2);
    // D-PROD-495: a conta e a troca de empresa abrem na página (folha de menu e lista de opções); a barra do
    // sistema só mostra o botão da conta e o título que se toca, e devolve o toque.
    expect(layout).not.toMatch(/data-topo-menu=|useMenuDoTopo\(/);
    expect(layout).toContain('data-topo-simbolo="person.crop.circle"');
    expect(layout).toMatch(/data-topo-toque=\{!mobileRecord\?\.editing && empresas\.length > 0 \? "" : undefined\}/);
    const botao = ler("src/components/offline/BotaoSincronizacao.jsx");
    expect(botao).toContain("data-topo-cor");
    expect(botao).toContain("data-topo-selo");
  });

  it("T8: os módulos do topo não perguntam pela plataforma (R14): quem pergunta é o da barra, já na lista", () => {
    for (const arquivo of ["src/lib/nativo/topoNativoIos.js", "src/lib/nativo/useTopoNativoIos.js"]) {
      const fonte = ler(arquivo);
      expect(fonte).not.toMatch(/isPluginAvailable\s*\(|ehIos\s*\(|getPlatform\s*\(|isNativePlatform/);
    }
    const lista = JSON.parse(ler("config/paridade-app-site.json")).permitidos.map((/** @type {any} */ p) => p.arquivo);
    expect(lista).toContain("src/lib/nativo/abasNativasIos.js");
    expect(lista).not.toContain("src/lib/nativo/topoNativoIos.js");
  });
});
