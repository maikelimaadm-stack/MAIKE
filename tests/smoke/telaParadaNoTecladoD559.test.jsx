/**
 * D-PROD-559 — o proprietário: "o botão de pesquisas fica subindo a tela do menu e não pode, ela não pode mexer na
 * minha configuração de tela" e "a minha tabela quando eu rolo até lá embaixo a tabela sobe um pouco para cima e o
 * total fica em cima".
 *
 *  T1. Com a pesquisa aberta, a página volta para onde estava sempre que o navegador a mover (o teclado não empurra
 *      a tela); fechada, a página fica livre.
 *  T2. A barra de pesquisa da lista dá foco no campo sem rolar a página até ele.
 *  T3. A busca da tela de Módulos prende a página enquanto o campo tem foco.
 *  T4. Tabela no celular: a folga no fim da rolagem e a distância do Totais ao fundo são a mesma variável, 0 sem a
 *      barra de seleção e 64px com ela; o Totais não sobe no fim nem deixa vão.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { prenderTelaNoTeclado, focarSemRolar } from "@/lib/nativo/telaParadaNoTeclado";
import BarraDePesquisaNoTeclado from "@/components/cadastro/base1/BarraDePesquisaNoTeclado";
import { semTraducao } from "./helpers/semTraducao";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => semTraducao(fs.readFileSync(path.join(RAIZ, f), "utf8"));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("T1: a página presa enquanto a pesquisa está aberta", () => {
  it("volta para a posição de quando abriu e, solta, não mexe mais", () => {
    const rolar = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const soltar = prenderTelaNoTeclado();
    Object.defineProperty(window, "scrollY", { value: 120, configurable: true });
    window.dispatchEvent(new Event("scroll"));
    expect(rolar).toHaveBeenCalledWith(0, 0);
    soltar();
    rolar.mockClear();
    window.dispatchEvent(new Event("scroll"));
    expect(rolar).not.toHaveBeenCalled();
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });

  it("parada no lugar, não rola nada", () => {
    const rolar = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const soltar = prenderTelaNoTeclado();
    window.dispatchEvent(new Event("scroll"));
    expect(rolar).not.toHaveBeenCalled();
    soltar();
  });
});

describe("T2: foco sem rolar", () => {
  it("focarSemRolar pede preventScroll", () => {
    const campo = document.createElement("input");
    document.body.appendChild(campo);
    const foco = vi.spyOn(campo, "focus");
    focarSemRolar(campo);
    expect(foco).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(campo);
    campo.remove();
  });

  it("a barra de pesquisa abre com o foco no campo, sem autoFocus (que rolaria a página)", () => {
    const foco = vi.spyOn(HTMLInputElement.prototype, "focus");
    render(<BarraDePesquisaNoTeclado aberta aoFechar={() => {}} valor="" aoMudar={() => {}} />);
    const campo = screen.getByTestId("mk-pesquisa-teclado-campo");
    expect(document.activeElement).toBe(campo);
    expect(foco).toHaveBeenCalledWith({ preventScroll: true });
    expect(ler("src/components/cadastro/base1/BarraDePesquisaNoTeclado.jsx")).not.toMatch(/\bautoFocus\b/);
  });
});

describe("T3: busca dos Módulos", () => {
  it("o campo prende a página no foco e solta ao sair", () => {
    const fonte = ler("src/components/navigation/MobileModulesView.jsx");
    expect(fonte).toContain('import { prenderTelaNoTeclado } from "@/lib/nativo/telaParadaNoTeclado"');
    expect(fonte).toMatch(/onFocus=\{prenderTela\}/);
    expect(fonte).toMatch(/onBlur=\{liberarTela\}/);
  });
});

describe("T4: o Totais da tabela no lugar", () => {
  const css = ler("src/styles/base1-design-ajustes.css");
  it("folga 0 sem a barra de seleção e 64px com ela", () => {
    expect(css).toMatch(/\.mg-shell__body \.mg-grid-wrap \{\s*--mk-folga-grade: 0px;\s*\}/);
    expect(css).toMatch(/body\.mk-com-selbar [^{]*\.mg-grid-wrap \{\s*--mk-folga-grade: 64px;\s*\}/);
  });
  it("o Totais preso a essa mesma distância do fundo", () => {
    expect(css).toMatch(/\.mg-grid tfoot :is\(th, td\) \{\s*bottom: var\(--mk-folga-grade\);\s*\}/);
    expect(css).not.toMatch(/height: 226px/);
  });
});


describe("T4b: D-PROD-564 — a barra do modo de seleção saiu", () => {
  it("o componente não existe mais e a lista não marca o body", () => {
    expect(fs.existsSync(path.join(RAIZ, "src/components/cadastro/base1/CadastroBarraSelecao.jsx"))).toBe(false);
    expect(ler("src/components/cadastro/base1/CadastroListaChrome.jsx")).not.toMatch(/CadastroBarraSelecao|mk-com-selbar/);
  });
});

describe("T5: a pesquisa como no app de referência (D-PROD-564: sem o X fora do campo)", () => {
  it("só a cápsula com o campo; o ⓧ de limpar fica dentro dela; o Esc cancela", () => {
    const aoFechar = vi.fn();
    render(<BarraDePesquisaNoTeclado aberta aoFechar={aoFechar} valor="abc" aoMudar={() => {}} />);
    expect(screen.queryByTestId("mk-pesquisa-teclado-cancelar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancelar" })).toBeNull();
    const limpar = screen.getByRole("button", { name: "Limpar pesquisa" });
    expect(limpar.closest(".mk-pesquisa-teclado__pilula")).not.toBeNull();
    const cel = ler("src/styles/ds-celular-d521.css");
    expect(cel).toMatch(/\.mk-pesquisa-teclado__pilula:not\([^)]*\) \{[^}]*height: 52px;/);
  });
});

describe("T6: o menu de baixo com as 5 abas juntas e ícones menores", () => {
  const ler = (f) => semTraducao(fs.readFileSync(path.resolve(process.cwd(), f), "utf8"));
  it("site e Android: ícone de 18px e nome de 9,5px na cápsula", () => {
    const css = ler("src/styles/ds-celular-d521.css");
    expect(css).toMatch(/\.mk-tabbar__item:not\(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3\) svg \{\s*width: 18px;\s*height: 18px;\s*\}/);
    expect(css).toMatch(/\.mk-tabbar__item:not\(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3\) > span \{\s*font-size: 9\.5px;\s*\}/);
    expect(ler("src/styles/base1-design.css")).toContain(".mk-tabbar__item:not(#mk-a):not(#mk-b) svg{width:18px;height:18px}");
    expect(ler("src/Layout.jsx")).not.toContain("<Icon size={21} aria-hidden />");
  });
  it("iPhone: a barra nativa usa o símbolo menor", () => {
    const swift = ler("ios/App/App/NavegacaoNativa.swift");
    expect(swift).toContain("UIImage.SymbolConfiguration(pointSize: 17, weight: .medium)");
    expect(swift).toContain("UIImage(systemName: aba.simbolo, withConfiguration: simboloMenor)");
  });
});

describe("T7: a tabela rola num sentido só por toque", () => {
  const toque = (el, tipo, x, y) => {
    const ev = new Event(tipo);
    Object.defineProperty(ev, "touches", { value: tipo === "touchend" ? [] : [{ clientX: x, clientY: y }] });
    el.dispatchEvent(ev);
  };
  it("arrastando para o lado, a grade não sobe nem desce", async () => {
    const { travarRolagemNumSentido } = await import("@/lib/nativo/rolagemNumSentido");
    const el = document.createElement("div");
    el.scrollTop = 0;
    const soltar = travarRolagemNumSentido(el);
    toque(el, "touchstart", 100, 100);
    toque(el, "touchmove", 60, 104);
    el.scrollLeft = 40;
    el.scrollTop = 4;
    el.dispatchEvent(new Event("scroll"));
    expect(el.scrollTop).toBe(0);
    soltar();
  });
  it("D-PROD-562: descendo, a grade nunca é mexida pelo código (a descida fica lisa)", async () => {
    const { travarRolagemNumSentido } = await import("@/lib/nativo/rolagemNumSentido");
    const el = document.createElement("div");
    const soltar = travarRolagemNumSentido(el);
    toque(el, "touchstart", 100, 100);
    toque(el, "touchmove", 103, 50);
    el.scrollTop = 50;
    el.scrollLeft = 3;
    el.dispatchEvent(new Event("scroll"));
    expect(el.scrollLeft).toBe(3);
    expect(el.scrollTop).toBe(50);
    soltar();
  });
  it("D-PROD-562: depois que o dedo sai, o embalo corre sem correção", async () => {
    const { travarRolagemNumSentido } = await import("@/lib/nativo/rolagemNumSentido");
    const el = document.createElement("div");
    const soltar = travarRolagemNumSentido(el);
    toque(el, "touchstart", 100, 100);
    toque(el, "touchmove", 60, 104);
    toque(el, "touchend", 0, 0);
    el.scrollLeft = 80;
    el.scrollTop = 6;
    el.dispatchEvent(new Event("scroll"));
    expect(el.scrollTop).toBe(6);
    soltar();
  });
  it("D-PROD-562: a trava não usa timer nem mexe no scrollLeft", () => {
    const src = semTraducao(fs.readFileSync(path.resolve(process.cwd(), "src/lib/nativo/rolagemNumSentido.js"), "utf8"));
    expect(src).not.toMatch(/setTimeout/);
    expect(src).not.toMatch(/scrollLeft\s*=/);
  });
  it("a grade usa a trava", () => {
    const src = semTraducao(fs.readFileSync(path.resolve(process.cwd(), "src/components/cadastro/base1/Base1Grid.jsx"), "utf8"));
    expect(src).toContain("travarRolagemNumSentido(scrollRef.current)");
  });
});

describe("T8 (D-PROD-562): a Minha conta mostra o próprio nome no topo", () => {
  const src = semTraducao(fs.readFileSync(path.resolve(process.cwd(), "src/Layout.jsx"), "utf8"));
  it("as telas fora do menu têm o nome delas, e não Mapa Geral", () => {
    expect(src).toMatch(/TELAS_FORA_DO_MENU[^]*MinhaConta:\s*\{\s*title:\s*"Minha conta"/);
    expect(src).toContain("let mobileTitle = telaNoTopo?.title ||");
  });
  it("as permissões continuam olhando só para as telas do menu", () => {
    expect(src).toContain("const currentMenuPage = React.useMemo(() => findMenuItemByUrl(menuItems, paginaNoMenu), [menuItems, paginaNoMenu]);");
    // D-PROD-744 e D-PROD-812: só um módulo ou aplicativo criado troca o nome da página pelo endereço dele no menu.
    expect(src).toContain("const paginaNoMenu = criadoAberto ?? currentPageName;");
    expect(src).toContain("podeVerEstaTela(currentMenuPage)");
  });
});
