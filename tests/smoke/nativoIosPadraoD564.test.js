/**
 * D-PROD-564 — o padrão do sistema no iPhone (listas, chaves, pesquisa, voltar).
 *   P1: a ponte manda os campos novos (`tipo: "chave"` com `ligado`, `simbolo`, `pesquisa`) e os pedidos antigos saem
 *       iguais; a lista só de chaves não pesquisa e fecha no Concluir.
 *   P2: a troca de uma chave na lista do sistema chega na hora a quem abriu (`aoChavear`), sem fechar a folha.
 *   P3: o recurso `chave` do app instalado: sem ele, ninguém usa a chave do sistema.
 *   P4: "Mostrar no mapa" no iPhone abre a lista do sistema com as chaves; sem o recurso, as chaves da página.
 *   P5: o voltar do cabeçalho vai marcado e à esquerda.
 *   P6: o código nativo: fundo cinza opaco (nada transparente) nas listas e pop-ups, a chave do sistema, a pesquisa
 *       do sistema, a caixa de marcar em quadrado arredondado, o toque leve e o voltar só com a seta.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  plataforma: "ios",
  /** @type {Record<string, any>} */
  plugin: {},
  /** @type {Record<string, (e: any) => void>} */
  ouvintes: {},
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => estado.plataforma, isPluginAvailable: () => true },
  registerPlugin: () => estado.plugin,
}));

import { conferirRecursosNativos, listaComChaveDisponivel } from "@/lib/nativo/abasNativasIos";
import { descreverLista, useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import { lerTopo } from "@/lib/nativo/topoNativoIos";
import MapaFiltrosAvancados from "@/components/mapa/MapaFiltrosAvancados";
import { MapaFiltrosHeaderRightCtx } from "@/components/mapa/MapaFiltrosPainel";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const h = React.createElement;

/** Como a folha do sistema termina: cada teste resolve quando quer. */
let fim = /** @type {{ resolver: (r: any) => void }} */ ({ resolver() {} });
let midiaOriginal = /** @type {any} */ (null);

async function recursos(/** @type {Record<string, number>} */ r) {
  estado.plugin.recursos = vi.fn(async () => r);
  await conferirRecursosNativos();
}

beforeEach(async () => {
  estado.plataforma = "ios";
  estado.ouvintes = {};
  estado.plugin.abrirLista = vi.fn(
    () =>
      new Promise((resolver) => {
        fim = { resolver };
      }),
  );
  estado.plugin.atualizarLista = vi.fn(async () => ({}));
  estado.plugin.fecharLista = vi.fn(async () => ({}));
  estado.plugin.addListener = vi.fn(async (/** @type {string} */ nome, /** @type {(e: any) => void} */ fn) => {
    estado.ouvintes[nome] = fn;
    return { remove: vi.fn() };
  });
  midiaOriginal = window.matchMedia;
  window.matchMedia = /** @type {any} */ (
    (/** @type {string} */ q) => ({ matches: /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  );
  await recursos({ lista: 1, chave: 1 });
});

afterEach(() => {
  cleanup();
  window.matchMedia = midiaOriginal;
});

describe("D-PROD-564 — a ponte da lista do sistema", () => {
  it("P1: manda tipo chave, ligado, simbolo e pesquisa; os pedidos antigos saem iguais", () => {
    const antigo = descreverLista(/** @type {any} */ ({ aberta: true, titulo: "Raça", opcoes: [{ id: "a", rotulo: "Angus" }], aoFechar() {} }));
    expect(antigo.opcoes).toEqual([{ id: "a", rotulo: "Angus" }]);
    expect(antigo.pesquisa).toBe(false);
    expect(antigo).not.toHaveProperty("corDoConcluir");

    const chaves = descreverLista(
      /** @type {any} */ ({
        aberta: true,
        titulo: "Mostrar no mapa",
        opcoes: Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, rotulo: `Camada ${i}`, tipo: "chave", ligado: i % 2 === 0, simbolo: i === 0 ? "map" : null })),
        aoFechar() {},
      }),
    );
    expect(chaves.opcoes[0]).toEqual({ id: "c0", rotulo: "Camada 0", simbolo: "map", tipo: "chave", ligado: true });
    expect(chaves.opcoes[1]).toEqual({ id: "c1", rotulo: "Camada 1", tipo: "chave", ligado: false });
    // lista só de chaves: sem pesquisa, mesmo longa
    expect(chaves.pesquisa).toBe(false);
    expect(chaves.multipla).toBe(false);

    const longa = Array.from({ length: 10 }, (_, i) => ({ id: `o${i}`, rotulo: `Opção ${i}` }));
    expect(descreverLista(/** @type {any} */ ({ aberta: true, opcoes: longa, aoFechar() {} })).pesquisa).toBe(true);
    expect(descreverLista(/** @type {any} */ ({ aberta: true, opcoes: longa, pesquisa: false, aoFechar() {} })).pesquisa).toBe(false);
    expect(descreverLista(/** @type {any} */ ({ aberta: true, opcoes: longa.slice(0, 2), pesquisa: true, aoFechar() {} })).pesquisa).toBe(true);
  });

  it("P2: a troca de uma chave chega a aoChavear na hora; o Concluir só fecha", async () => {
    const aoChavear = vi.fn();
    const aoFechar = vi.fn();
    const aoEscolher = vi.fn();
    renderHook(() =>
      useListaDoSistema(
        /** @type {any} */ ({
          aberta: true,
          titulo: "Mostrar no mapa",
          opcoes: [
            { id: "areas", rotulo: "Mapa de Áreas", tipo: "chave", ligado: true },
            { id: "lotes", rotulo: "Lotes", tipo: "chave", ligado: false },
          ],
          aoChavear,
          aoEscolher,
          aoFechar,
        }),
      ),
    );
    await act(async () => {});
    expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(1);
    expect(typeof estado.ouvintes.listaChaveou).toBe("function");
    await act(async () => {
      estado.ouvintes.listaChaveou({ id: "lotes", ligado: true });
    });
    expect(aoChavear).toHaveBeenCalledWith("lotes", true);
    expect(aoFechar).not.toHaveBeenCalled();
    await act(async () => {
      fim.resolver({ fechou: true });
    });
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(aoEscolher).not.toHaveBeenCalled();
  });

  it("P3: sem o recurso chave no app instalado, a chave do sistema não é usada", async () => {
    expect(listaComChaveDisponivel()).toBe(true);
    await recursos({ lista: 1 });
    expect(listaComChaveDisponivel()).toBe(false);
    await recursos({ chave: 1 });
    expect(listaComChaveDisponivel()).toBe(false);
  });
});

/** O painel de filtros do mapa com estado de verdade nas camadas. */
function Painel(/** @type {{ aoLotes?: () => void }} */ { aoLotes = () => {} }) {
  const [lotes, setLotes] = React.useState(true);
  const [areas, setAreas] = React.useState(false);
  const nada = () => {};
  return h(
    MapaFiltrosHeaderRightCtx.Provider,
    { value: nada },
    h(MapaFiltrosAvancados, /** @type {any} */ ({
      showAreas: areas,
      setShowAreas: setAreas,
      showLotes: lotes,
      setShowLotes: (/** @type {any} */ f) => {
        aoLotes();
        setLotes(f);
      },
      filtroCategoria: "todas", setFiltroCategoria: nada,
      filtroIdentificador: "todos", setFiltroIdentificador: nada,
      filtroStatus: "todos", setFiltroStatus: nada,
      filtroSistema: "todos", setFiltroSistema: nada,
      filtroAlertaTipo: "todos", setFiltroAlertaTipo: nada,
      filtroPesoMin: null, setFiltroPesoMin: nada,
      filtroPesoMax: null, setFiltroPesoMax: nada,
      filtroSetor: "todos", setFiltroSetor: nada,
      filtroTipoCultura: "todas", setFiltroTipoCultura: nada,
      filtroTipoPastagem: "todas", setFiltroTipoPastagem: nada,
      foco: "lotes",
      mostrarCores: false,
    })),
  );
}

describe("D-PROD-564 — mostrar no mapa com a chave do sistema", () => {
  it("P4: no iPhone as camadas abrem na lista do sistema com chaves; cada troca liga a camada", async () => {
    const aoLotes = vi.fn();
    render(h(Painel, { aoLotes }));
    // as chaves da página saem; fica a linha que abre a lista do sistema
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    const linha = screen.getByTestId("mapa-camadas-do-sistema");
    await act(async () => {
      fireEvent.click(linha);
    });
    expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(1);
    const pedido = estado.plugin.abrirLista.mock.calls[0][0];
    expect(pedido.titulo).toBe("Mostrar no mapa");
    expect(pedido.pesquisa).toBe(false);
    expect(pedido.opcoes.every((/** @type {any} */ o) => o.tipo === "chave")).toBe(true);
    expect(pedido.opcoes.find((/** @type {any} */ o) => o.id === "lotes")).toMatchObject({ rotulo: "Lotes", ligado: true });
    expect(pedido.opcoes.find((/** @type {any} */ o) => o.id === "areas")).toMatchObject({ rotulo: "Mapa de Áreas", ligado: false });

    await act(async () => {
      estado.ouvintes.listaChaveou({ id: "lotes", ligado: false });
    });
    expect(aoLotes).toHaveBeenCalledTimes(1);
    // o mesmo estado de novo não troca outra vez
    await act(async () => {
      estado.ouvintes.listaChaveou({ id: "lotes", ligado: false });
    });
    expect(aoLotes).toHaveBeenCalledTimes(1);
    // a página manda o estado novo para a lista aberta
    const troca = estado.plugin.atualizarLista.mock.calls.at(-1)?.[0];
    expect(troca.opcoes.find((/** @type {any} */ o) => o.id === "lotes").ligado).toBe(false);

    await act(async () => {
      fim.resolver({ fechou: true });
    });
    expect(screen.getByTestId("mapa-camadas-do-sistema").getAttribute("aria-expanded")).toBe("false");
  });

  it("P4: num app sem o recurso chave, as chaves da página continuam", async () => {
    await recursos({ lista: 1 });
    render(h(Painel, {}));
    expect(screen.queryByTestId("mapa-camadas-do-sistema")).toBeNull();
    expect(screen.getByRole("switch", { name: "Lotes" })).toBeTruthy();
  });
});

describe("D-PROD-564 — o voltar do cabeçalho", () => {
  it("P5: o voltar vai marcado, com a seta, e à esquerda mesmo depois do título", () => {
    const ancora = document.createElement("header");
    ancora.innerHTML = `
      <div class="mk-mhdr__center"><span class="mk-mhdr__title">Lotes</span></div>
      <button type="button" aria-label="Mais"><svg class="lucide-ellipsis"></svg></button>
      <button type="button" aria-label="Voltar"><svg class="lucide-x"></svg></button>`;
    document.body.appendChild(ancora);
    const { descricao } = lerTopo(ancora);
    expect(descricao.esquerda.map((/** @type {any} */ b) => [b.rotulo, b.simbolo, b.voltar])).toEqual([["Voltar", "chevron.left", true]]);
    expect(descricao.direita.map((/** @type {any} */ b) => b.rotulo)).toEqual(["Mais"]);
    expect(descricao.direita[0]).not.toHaveProperty("voltar");
    ancora.remove();
  });
});

describe("D-PROD-564 — o código nativo", () => {
  const lista = ler("ios/App/App/ListaNativa.swift");
  const menu = ler("ios/App/App/MenuNativo.swift");
  const topo = ler("ios/App/App/TopoNativo.swift");
  const plugin = ler("ios/App/App/NavegacaoNativa.swift");

  it("P6: listas e pop-ups com fundo cinza opaco do sistema — nada transparente", () => {
    for (const [nome, fonte] of [["ListaNativa", lista], ["MenuNativo", menu]]) {
      expect(fonte, nome).not.toMatch(/backgroundColor\s*=\s*\.clear/);
      expect(fonte, nome).not.toMatch(/UIColor\.clear/);
      expect(fonte, nome).toContain(".systemGroupedBackground");
      expect(fonte, nome).toContain(".secondarySystemGroupedBackground");
    }
    expect(lista).toMatch(/navegacao\.view\.backgroundColor = \.systemGroupedBackground/);
    expect(lista).toMatch(/tableView\.backgroundColor = \.systemGroupedBackground/);
    expect(menu).toMatch(/pop\.backgroundColor = \.secondarySystemGroupedBackground/);
  });

  it("P6: a chave do sistema, o evento, o recurso e os campos novos", () => {
    expect(lista).toContain("UISwitch()");
    expect(lista).toMatch(/for: \.valueChanged/);
    expect(lista).toContain('"listaChaveou"');
    for (const campo of ["tipo", "ligado", "simbolo"]) expect(lista, campo).toContain(`objeto["${campo}"]`);
    expect(plugin).toContain('"chave": 1');
    expect(ler("src/lib/nativo/abasNativasIos.js")).toContain('addListener("listaChaveou"');
  });

  it("P6: pesquisa do sistema, letras do sistema, caixa em quadrado arredondado e o toque leve", () => {
    expect(lista).toContain("UISearchController");
    expect(lista).toMatch(/navigationItem\.searchController = pesquisaDoSistema/);
    expect(lista).toContain('.preferredFont(forTextStyle: .body)');
    expect(lista).toContain('"checkmark.square.fill"');
    expect(lista).toContain('"square"');
    expect(lista).toContain("UIImage(systemName: nome)");
    expect(lista).toContain("UISelectionFeedbackGenerator().selectionChanged()");
  });

  it("P6: o voltar é só a seta, à esquerda", () => {
    expect(topo).toContain("item.backButtonDisplayMode = .minimal");
    expect(topo).toMatch(/UIImage\(systemName: "chevron\.left"/);
    expect(topo).toMatch(/UIBarButtonItem\(title: nil, image: seta/);
    expect(topo).toMatch(/let esquerda = voltar \+ descricao\.esquerda/);
    expect(lista).toContain("navigationItem.backButtonDisplayMode = .minimal");
  });

  it("P6: nenhuma API nova sem a guarda da versão (o app vai do iOS 16 em diante, D-PROD-584)", () => {
    const projeto = ler("ios/App/App.xcodeproj/project.pbxproj");
    expect(projeto).toMatch(/IPHONEOS_DEPLOYMENT_TARGET = 16\.0;/);
    for (const fonte of [lista, topo, menu]) {
      for (const linha of fonte.split("\n").filter((l) => /\.prominent|\.badge = |preferredSearchBarPlacement/.test(l))) {
        const i = fonte.indexOf(linha);
        expect(fonte.slice(Math.max(0, i - 700), i), linha).toMatch(/#available\(iOS (16|26)\.0, \*\)/);
      }
    }
  });
});
