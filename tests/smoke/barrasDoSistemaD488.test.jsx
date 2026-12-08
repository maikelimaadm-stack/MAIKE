/**
 * D-PROD-488 — no iPhone, o Salvar do topo é verde e uma janela da página não traz de volta o cabeçalho antigo.
 *   S1: o Salvar leva o verde do botão da página e o ✓ escuro; os outros botões não mudam.
 *   S2: o Concluir da lista que marca vários leva as mesmas cores; a lista de um só não leva.
 *   J1: o que está por cima da barra da página: nada, o fundo de uma janela (com o escuro dele), a própria janela.
 *   J2: o que pedir à barra do sistema em cada caso, num app que sabe escurecer e num app de antes.
 *   J3: com o fundo de uma janela por cima, o topo do sistema escurece e o cabeçalho da página continua invisível;
 *       ao fechar, volta claro na hora; com vários cabeçalhos cobertos, fica o que estava na barra do sistema.
 *   J4: as abas de baixo escurecem junto (app de antes: somem, como já era).
 *   J5: um menu que trava a página sem cobrir a barra não a apaga.
 *   N1: o código nativo, a página e os nomes dos recursos combinam.
 */
import fs from "node:fs";
import path from "node:path";
import { renderHook, waitFor } from "@testing-library/react";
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
  conferirRecursosNativos,
  esmaecerDisponivel,
  estadoDaAncora,
  pedidoDaBarra,
} from "@/lib/nativo/abasNativasIos";
import { descreverLista } from "@/lib/nativo/listaDoSistema";
import { coresDoSalvar, lerTopo } from "@/lib/nativo/topoNativoIos";
import { useAbasNativasIos } from "@/lib/nativo/useAbasNativasIos";
import { useTopoNativoIos } from "@/lib/nativo/useTopoNativoIos";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

const VERDE = "#40DE63";
const ESCURO = "#0B2412";

/** O cabeçalho de edição do celular, medido na altura `topo`. */
function cabecalhoDeEdicao(titulo = "Bebedouro", topo = 62) {
  const div = document.createElement("div");
  div.className = "mk-mhdr mk-mhdr--edit";
  div.innerHTML = `
    <button type="button" class="mk-mhdr__round" aria-label="Descartar"><svg class="lucide lucide-x"></svg></button>
    <div class="mk-mhdr__center"><span class="mk-mhdr__title">${titulo}</span></div>
    <button type="submit" class="mk-mhdr__round mk-mhdr__round--salvar" aria-label="Salvar"><svg class="lucide lucide-check"></svg></button>`;
  document.body.appendChild(div);
  div.getBoundingClientRect = () => /** @type {any} */ ({ left: 0, top: topo, width: 393, height: 64 });
  return div;
}

/** O fundo de uma janela: a tela toda, escura e meio transparente (como o do diálogo e o da folha). */
function fundoDeJanela(cor = "rgba(0, 0, 0, 0.8)") {
  const fundo = document.createElement("div");
  fundo.style.backgroundColor = cor;
  document.body.appendChild(fundo);
  fundo.getBoundingClientRect = () => /** @type {any} */ ({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight });
  return fundo;
}

/** Quem está por cima no ponto medido (o que `elementFromPoint` devolve). */
let deCima = /** @type {Element | null} */ (null);

beforeEach(() => {
  estado.plataforma = "ios";
  estado.temPlugin = true;
  estado.ouvintes = {};
  estado.plugin.definirTopo = vi.fn(async () => ({}));
  estado.plugin.mostrarTopo = vi.fn(async () => ({}));
  estado.plugin.definirAbas = vi.fn(async () => ({ altura: 0 }));
  estado.plugin.marcarAba = vi.fn(async () => ({}));
  estado.plugin.mostrarAbas = vi.fn(async () => ({ altura: 83 }));
  estado.plugin.definirTema = vi.fn(async () => ({}));
  estado.plugin.recursos = vi.fn(async () => ({ lista: 1, esmaecer: 1 }));
  estado.plugin.addListener = vi.fn(async (nome, fn) => {
    estado.ouvintes[nome] = fn;
    return { remove: vi.fn() };
  });
  document.documentElement.style.setProperty("--ds-acento", VERDE);
  document.documentElement.style.setProperty("--ds-acento-sobre", ESCURO);
  document.documentElement.style.setProperty("--ds-acento-texto", "#15803D");
  deCima = null;
  /** @type {any} */ (document).elementFromPoint = () => deCima;
});

afterEach(() => {
  document.body.innerHTML = "";
  document.body.style.pointerEvents = "";
  document.documentElement.removeAttribute("style");
  delete (/** @type {any} */ (document).elementFromPoint);
  vi.restoreAllMocks();
});

describe("D-PROD-488 — o Salvar verde", () => {
  it("S1: o Salvar leva o verde do botão da página e o ✓ escuro; os outros botões não mudam", () => {
    const { descricao } = lerTopo(cabecalhoDeEdicao());
    const [salvar] = descricao.direita;
    expect(salvar).toMatchObject({ rotulo: "Salvar", destaque: true, cor: VERDE, corDoIcone: ESCURO });
    expect(descricao.esquerda[0]).not.toHaveProperty("cor");
    expect(descricao.esquerda[0]).not.toHaveProperty("corDoIcone");
    // as cores vêm do Design System, as mesmas do botão Salvar da página
    expect(coresDoSalvar()).toEqual({ cor: VERDE, corDoIcone: ESCURO });
    const tokens = ler("src/styles/ds-tokens.css");
    expect(tokens).toMatch(/--ds-acento:\s*#40DE63/);
    expect(tokens).toMatch(/--ds-acento-sobre:\s*#0B2412/);
    expect(ler("src/styles/base1-design-tokens.css")).toMatch(/--b1-btn-salvar-bg:\s*var\(--ds-acento\)/);
    expect(ler("src/styles/base1-design-ajustes.css")).toMatch(/mk-mhdr__round--salvar[\s\S]{0,200}background: var\(--b1-btn-salvar-bg\)/);
  });

  it("S1: sem o verde lido, o Salvar não leva cor nenhuma (o sistema decide), nem o ✓ escuro sozinho", () => {
    document.documentElement.style.removeProperty("--ds-acento");
    const { descricao } = lerTopo(cabecalhoDeEdicao());
    expect(descricao.direita[0]).not.toHaveProperty("cor");
    expect(descricao.direita[0]).not.toHaveProperty("corDoIcone");
  });

  it("S2: o Concluir da lista que marca vários leva o verde e o ✓ escuro; a lista de um só não leva", () => {
    const opcoes = [{ id: "1", rotulo: "Curral" }];
    const varios = descreverLista(/** @type {any} */ ({ aberta: true, titulo: "Setores", opcoes, multipla: true }));
    expect(varios).toMatchObject({ corDoConcluir: VERDE, corDoIconeDoConcluir: ESCURO });
    const um = descreverLista(/** @type {any} */ ({ aberta: true, titulo: "Setor", opcoes }));
    expect(um).not.toHaveProperty("corDoConcluir");
    expect(um).not.toHaveProperty("corDoIconeDoConcluir");
  });
});

describe("D-PROD-488 — uma janela por cima da barra da página", () => {
  it("J1: nada por cima, o fundo de uma janela, a própria janela e fora da tela", () => {
    const ancora = cabecalhoDeEdicao();
    deCima = ancora.querySelector(".mk-mhdr__title");
    expect(estadoDaAncora(ancora)).toEqual({ como: "aparece" });

    deCima = fundoDeJanela("rgba(0, 0, 0, 0.8)");
    expect(estadoDaAncora(ancora)).toEqual({ como: "esmaecida", quanto: 0.8 });
    deCima = fundoDeJanela("rgba(0, 0, 0, 0.45)");
    expect(estadoDaAncora(ancora)).toEqual({ como: "esmaecida", quanto: 0.45 });

    // a própria janela (opaca) por cima, dentro de uma camada transparente da tela toda
    const camada = fundoDeJanela("rgba(0, 0, 0, 0)");
    const folha = document.createElement("div");
    folha.style.backgroundColor = "rgb(255, 255, 255)";
    camada.appendChild(folha);
    deCima = folha;
    expect(estadoDaAncora(ancora)).toEqual({ como: "coberta" });

    // um aviso pequeno por cima
    const aviso = document.createElement("div");
    aviso.style.backgroundColor = "rgb(255, 255, 255)";
    document.body.appendChild(aviso);
    deCima = aviso;
    expect(estadoDaAncora(ancora)).toEqual({ como: "coberta" });

    deCima = null;
    expect(estadoDaAncora(ancora)).toEqual({ como: "fora" });
    expect(estadoDaAncora(null)).toEqual({ como: "fora" });
    const solta = document.createElement("div");
    expect(estadoDaAncora(solta)).toEqual({ como: "fora" });
  });

  it("J2: o que pedir à barra do sistema, num app que sabe escurecer e num app de antes", () => {
    expect(pedidoDaBarra({ como: "aparece" }, true)).toEqual({ visivel: true });
    expect(pedidoDaBarra({ como: "aparece" }, false)).toEqual({ visivel: true });
    expect(pedidoDaBarra({ como: "esmaecida", quanto: 0.8 }, true)).toEqual({ visivel: true, esmaecido: 0.8 });
    expect(pedidoDaBarra({ como: "esmaecida", quanto: 0.8 }, false)).toEqual({ visivel: false });
    expect(pedidoDaBarra({ como: "coberta" }, true)).toEqual({ visivel: false });
    expect(pedidoDaBarra({ como: "fora" }, true)).toEqual({ visivel: false });
  });

  it("J2: o app instalado diz se sabe escurecer; o de antes não diz", async () => {
    estado.plugin.recursos = vi.fn(async () => ({ lista: 1 }));
    await conferirRecursosNativos();
    expect(esmaecerDisponivel()).toBe(false);
    estado.plugin.recursos = vi.fn(async () => ({ lista: 1, esmaecer: 1 }));
    await conferirRecursosNativos();
    expect(esmaecerDisponivel()).toBe(true);
  });

  it("J3: o topo do sistema escurece com o fundo da janela; o cabeçalho da página continua invisível", async () => {
    await conferirRecursosNativos();
    const ancora = cabecalhoDeEdicao();
    deCima = ancora;
    const ancoraRef = { current: ancora };
    const { result } = renderHook(() => useTopoNativoIos({ ligada: true, ancoraRef }));
    await waitFor(() => expect(result.current).toBe(true));
    expect(estado.plugin.definirTopo.mock.calls.at(-1)[0]).not.toHaveProperty("esmaecido");

    // a janela de sincronização abre: o fundo escuro cobre o topo
    deCima = fundoDeJanela("rgba(0, 0, 0, 0.8)");
    await waitFor(() => expect(estado.plugin.definirTopo.mock.calls.at(-1)[0]).toMatchObject({ visivel: true, esmaecido: 0.8 }), {
      timeout: 2000,
    });
    expect(result.current).toBe(true);
    expect(estado.plugin.mostrarTopo).not.toHaveBeenCalledWith({ visivel: false });

    // a janela fecha: o topo volta claro na hora, sem esperar
    deCima = ancora;
    await waitFor(() => expect(estado.plugin.definirTopo.mock.calls.at(-1)[0]).not.toHaveProperty("esmaecido"), { timeout: 2000 });
    expect(estado.plugin.definirTopo.mock.calls.at(-1)[0]).toMatchObject({ visivel: true, titulo: "Bebedouro" });
    expect(result.current).toBe(true);
  });

  it("J3: num app de antes, o topo do sistema some e o cabeçalho da página continua invisível", async () => {
    estado.plugin.recursos = vi.fn(async () => ({ lista: 1 }));
    await conferirRecursosNativos();
    const ancora = cabecalhoDeEdicao();
    deCima = ancora;
    const ancoraRef = { current: ancora };
    const { result } = renderHook(() => useTopoNativoIos({ ligada: true, ancoraRef }));
    await waitFor(() => expect(result.current).toBe(true));
    deCima = fundoDeJanela();
    await waitFor(() => expect(estado.plugin.mostrarTopo).toHaveBeenCalledWith({ visivel: false }), { timeout: 2000 });
    expect(result.current).toBe(true);
    expect(estado.plugin.definirTopo.mock.calls.every((/** @type {any[]} */ c) => !("esmaecido" in c[0]))).toBe(true);
  });

  it("J3: se o topo do sistema nunca apareceu, a janela não esconde o cabeçalho da página", async () => {
    estado.plugin.definirTopo = vi.fn(() => new Promise(() => {}));
    await conferirRecursosNativos();
    const ancora = cabecalhoDeEdicao();
    deCima = fundoDeJanela();
    const ancoraRef = { current: ancora };
    const { result } = renderHook(() => useTopoNativoIos({ ligada: true, ancoraRef }));
    await new Promise((r) => setTimeout(r, 120));
    expect(result.current).toBe(false);
  });

  it("J3: com vários cabeçalhos cobertos, fica invisível o que estava na barra do sistema", async () => {
    await conferirRecursosNativos();
    const tela = cabecalhoDeEdicao("Bebedouros", 62);
    const escondido = cabecalhoDeEdicao("Outro painel", 300);
    const painel = document.createElement("div");
    painel.style.backgroundColor = "rgb(255, 255, 255)";
    document.body.appendChild(painel);
    /** @type {HTMLElement | null} */
    let fundo = null;
    /** @type {any} */ (document).elementFromPoint = (/** @type {number} */ _x, /** @type {number} */ y) =>
      fundo || (y < 200 ? tela : painel);
    const daTela = renderHook(() => useTopoNativoIos({ ligada: true, ancoraRef: { current: tela } }));
    const doEscondido = renderHook(() => useTopoNativoIos({ ligada: true, ancoraRef: { current: escondido } }));
    await waitFor(() => expect(daTela.result.current).toBe(true));
    expect(doEscondido.result.current).toBe(false);

    fundo = fundoDeJanela("rgba(0, 0, 0, 0.8)");
    await waitFor(() => expect(estado.plugin.definirTopo.mock.calls.at(-1)[0]).toMatchObject({ esmaecido: 0.8 }), { timeout: 2000 });
    expect(estado.plugin.definirTopo.mock.calls.at(-1)[0]).toMatchObject({ titulo: "Bebedouros" });
    expect(daTela.result.current).toBe(true);
    expect(doEscondido.result.current).toBe(false);
  });

  it("J4: as abas de baixo escurecem junto com o fundo da janela; num app de antes, somem", async () => {
    await conferirRecursosNativos();
    const nav = document.createElement("nav");
    document.body.appendChild(nav);
    nav.getBoundingClientRect = () => /** @type {any} */ ({ left: 0, top: 770, width: 393, height: 82 });
    deCima = nav;
    const ancoraRef = { current: nav };
    const itens = [{ id: "pec-mapa-geral", titulo: "Mapa", simbolo: "map", travada: false }];
    const { result } = renderHook(() =>
      useAbasNativasIos({ ligada: true, itens, ativa: "pec-mapa-geral", tema: "sistema", ancoraRef, aoTocar: () => {} }),
    );
    await waitFor(() => expect(result.current).toBe(true));
    await waitFor(() => expect(estado.plugin.mostrarAbas).toHaveBeenLastCalledWith({ visivel: true }));
    deCima = fundoDeJanela("rgba(0, 0, 0, 0.45)");
    await waitFor(() => expect(estado.plugin.mostrarAbas).toHaveBeenLastCalledWith({ visivel: true, esmaecido: 0.45 }), {
      timeout: 2000,
    });
    deCima = nav;
    await waitFor(() => expect(estado.plugin.mostrarAbas).toHaveBeenLastCalledWith({ visivel: true }), { timeout: 2000 });

    estado.plugin.recursos = vi.fn(async () => ({ lista: 1 }));
    await conferirRecursosNativos();
    deCima = fundoDeJanela();
    await waitFor(() => expect(estado.plugin.mostrarAbas).toHaveBeenLastCalledWith({ visivel: false }), { timeout: 2000 });
  });

  it("J5: um menu que trava a página sem cobrir a barra não a apaga", () => {
    const ancora = cabecalhoDeEdicao();
    document.body.style.pointerEvents = "none";
    deCima = document.documentElement;
    expect(estadoDaAncora(ancora)).toEqual({ como: "aparece" });
    deCima = document.body;
    expect(estadoDaAncora(ancora)).toEqual({ como: "aparece" });
  });
});

describe("D-PROD-488 — o código nativo", () => {
  const topo = ler("ios/App/App/TopoNativo.swift");
  const navegacao = ler("ios/App/App/NavegacaoNativa.swift");
  const lista = ler("ios/App/App/ListaNativa.swift");

  it("N1: o Salvar cheio leva a cor do pedido e o ✓ na cor de dentro (sem isso o sistema o pinta de azul)", () => {
    expect(topo).toMatch(/let corDoIcone: String\?/);
    expect(topo).toMatch(/objeto\["corDoIcone"\] as\? String/);
    expect(topo).toMatch(/pronto\.style = \.prominent[\s\S]{0,200}pronto\.tintColor = cor/);
    expect(topo).toMatch(/withTintColor\(corDentro, renderingMode: \.alwaysOriginal\)/);
  });

  it("N1: as barras escurecem e, escurecidas, deixam o toque para a página", () => {
    expect(topo).toMatch(/func esmaecer\(_ quanto: CGFloat\)/);
    expect(topo).toMatch(/barra\.isUserInteractionEnabled = !ligada/);
    expect(navegacao).toMatch(/func esmaecer\(_ quanto: CGFloat\)/);
    expect(navegacao).toMatch(/call\.getDouble\("esmaecido"\) \?\? 0/);
    expect((navegacao.match(/esmaecer\(CGFloat\(esmaecido\)\)/g) || []).length).toBe(3);
    expect(navegacao).toMatch(/topo\.isUserInteractionEnabled/);
    expect(navegacao).toMatch(/"esmaecer": 1/);
  });

  it("N1: o Concluir da lista lê as cores com os nomes que a página manda", () => {
    expect(navegacao).toMatch(/call\.getString\("corDoConcluir"\)/);
    expect(navegacao).toMatch(/call\.getString\("corDoIconeDoConcluir"\)/);
    expect(lista).toMatch(/concluir\.style = \.prominent/);
  });
});
