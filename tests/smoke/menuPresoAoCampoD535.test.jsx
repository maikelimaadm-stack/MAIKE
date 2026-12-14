/**
 * D-PROD-535 — lista curta (sem pesquisa) no celular abre presa ao campo, como o menu de escolha do sistema.
 *   M1: site/Android no celular: o pop-up da página preso ao campo (role menu, opções menuitemradio, a atual marcada
 *       e com o foco), ↑ ↓ andam, escolher grava e fecha; nunca a folha de baixo.
 *   M2: Esc e o toque fora fecham sem gravar; o toque no próprio campo com o pop-up aberto fecha; dentro de uma
 *       folha, o Esc fecha só o pop-up.
 *   M3: lista longa (mais de LIMITE_SEM_PESQUISA) e `pesquisa="sempre"` continuam na folha com a pesquisa.
 *   M4: app do iPhone com o pop-up do sistema: ele abre preso ao campo, com a marca na atual; a escolha grava, o
 *       cancelar não muda nada e, se o sistema não abrir, abre o pop-up da página.
 *   M5: app do iPhone só com a lista do sistema (build antigo): continua a lista do sistema.
 *   M6: computador: o painel de sempre (listbox), sem o pop-up novo.
 *   M7: travas de código — o pop-up reaproveita o desenho do menu "⋯" das colunas e o limite da lista do sistema.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  plataforma: "web",
  /** @type {Record<string, any>} */
  plugin: {},
  largura: 390,
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => estado.plataforma, isPluginAvailable: () => true, isNativePlatform: () => estado.plataforma !== "web" },
  registerPlugin: () => estado.plugin,
}));

import { conferirRecursosNativos } from "@/lib/nativo/abasNativasIos";
import { LIMITE_SEM_PESQUISA } from "@/lib/nativo/listaDoSistema";
import B1Select from "@/components/cadastro/base1/B1Select";
import MobileSheet from "@/components/common/MobileSheet";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

const midia = (/** @type {string} */ q) => {
  const max = /max-width:\s*(\d+)px/.exec(q);
  const min = /min-width:\s*(\d+)px/.exec(q);
  const casa = (!max || estado.largura <= Number(max[1])) && (!min || estado.largura >= Number(min[1])) && Boolean(max || min);
  return { matches: casa, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
};

/** @param {{ lista?: number, menu?: number } | null} recursos */
async function appInstalado(recursos) {
  estado.plataforma = recursos ? "ios" : "web";
  estado.plugin.recursos = recursos
    ? vi.fn(async () => recursos)
    : vi.fn(async () => {
        throw new Error("não implementado");
      });
  await conferirRecursosNativos();
}

let midiaOriginal = /** @type {any} */ (null);

beforeEach(async () => {
  estado.largura = 390;
  estado.plugin.abrirLista = vi.fn(() => new Promise(() => {}));
  estado.plugin.atualizarLista = vi.fn(async () => ({}));
  estado.plugin.fecharLista = vi.fn(async () => ({}));
  estado.plugin.addListener = vi.fn(async () => ({ remove: vi.fn() }));
  estado.plugin.abrirMenu = vi.fn(async () => ({}));
  midiaOriginal = window.matchMedia;
  window.matchMedia = /** @type {any} */ (midia);
  Element.prototype.scrollIntoView ??= () => {};
  await appInstalado(null);
});

afterEach(async () => {
  cleanup();
  window.matchMedia = midiaOriginal;
  document.body.innerHTML = "";
  await appInstalado(null);
  vi.restoreAllMocks();
});

const VELOCIDADES = [
  ["", "Selecione"],
  ["lenta", "Lenta"],
  ["normal", "Normal"],
  ["rapida", "Rápida"],
];

/** @param {{ valor?: string, aoMudar?: any, opcoes?: string[][], extra?: Record<string, any> }} p */
function montar({ valor = "normal", aoMudar = vi.fn(), opcoes = VELOCIDADES, extra = {} } = {}) {
  render(
    <B1Select value={valor} onChange={aoMudar} aria-label="Velocidade" {...extra}>
      {opcoes.map(([v, r]) => (
        <option key={v} value={v}>
          {r}
        </option>
      ))}
    </B1Select>,
  );
  return aoMudar;
}

const abrir = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole("combobox"));
  });
};

describe("D-PROD-535 — lista curta presa ao campo (pop-up da página)", () => {
  it("M1: abre preso ao campo, marcada a atual, com foco e setas; escolher grava e fecha", async () => {
    const aoMudar = montar();
    expect(screen.getByRole("combobox").getAttribute("aria-haspopup")).toBe("menu");
    await abrir();
    expect(document.querySelector(".mk-sheet")).toBeNull();
    const menu = screen.getByRole("menu", { name: "Velocidade" });
    expect(menu.closest(".mg-b1-glass-pop")).toBeTruthy();
    const itens = screen.getAllByRole("menuitemradio");
    expect(itens.map((i) => i.textContent)).toEqual(["Lenta", "Normal", "Rápida"]);
    expect(itens.map((i) => i.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    expect(itens[1].querySelector("svg")).toBeTruthy();
    expect(document.activeElement).toBe(itens[1]);
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(itens[2]);
    fireEvent.keyDown(menu, { key: "Home" });
    expect(document.activeElement).toBe(itens[0]);
    await act(async () => {
      fireEvent.click(itens[2]);
    });
    expect(aoMudar).toHaveBeenCalledWith(expect.objectContaining({ target: { value: "rapida" } }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("M2: Esc e o toque no próprio campo fecham sem gravar", async () => {
    const aoMudar = montar();
    await abrir();
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    });
    expect(screen.queryByRole("menu")).toBeNull();
    await abrir();
    expect(screen.getByRole("menu")).toBeTruthy();
    await abrir();
    expect(screen.queryByRole("menu")).toBeNull();
    // toque fora fecha
    await abrir();
    await act(async () => {
      fireEvent.pointerDown(document.body);
    });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(aoMudar).not.toHaveBeenCalled();
  });

  it("M2b: dentro de uma folha, o Esc fecha só o pop-up", async () => {
    const aoFecharFolha = vi.fn();
    render(
      <MobileSheet open onClose={aoFecharFolha} label="Folha" title="Folha">
        <B1Select value="normal" onChange={() => {}} aria-label="Velocidade">
          <option value="lenta">Lenta</option>
          <option value="normal">Normal</option>
        </B1Select>
      </MobileSheet>,
    );
    await abrir();
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("menuitemradio", { name: "Normal" }), { key: "Escape" });
    });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(aoFecharFolha).not.toHaveBeenCalled();
  });

  it("M3: lista longa e pesquisa='sempre' continuam na folha com a pesquisa", async () => {
    const longa = Array.from({ length: LIMITE_SEM_PESQUISA + 2 }, (_, i) => [`o${i}`, `Opção ${i}`]);
    montar({ valor: "o1", opcoes: longa });
    await abrir();
    expect(document.querySelector(".mk-sheet")).toBeTruthy();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("listbox")).toBeTruthy();
    cleanup();
    montar({ extra: { pesquisa: "sempre" } });
    await abrir();
    expect(document.querySelector(".mk-sheet")).toBeTruthy();
    expect(screen.getByPlaceholderText("Pesquisar…")).toBeTruthy();
  });
});

describe("D-PROD-535 — app do iPhone", () => {
  it("M4: com o pop-up do sistema ele abre preso ao campo; escolha grava, cancelar não muda", async () => {
    await appInstalado({ lista: 1, menu: 1 });
    estado.plugin.abrirMenu = vi.fn(async () => ({ id: "lenta" }));
    const aoMudar = montar();
    await abrir();
    expect(estado.plugin.abrirMenu).toHaveBeenCalledTimes(1);
    const pedido = estado.plugin.abrirMenu.mock.calls[0][0];
    expect(pedido.opcoes).toEqual([
      { id: "lenta", titulo: "Lenta" },
      { id: "normal", titulo: "Normal", marcado: true },
      { id: "rapida", titulo: "Rápida" },
    ]);
    expect(pedido).toHaveProperty("x");
    expect(estado.plugin.abrirLista).not.toHaveBeenCalled();
    expect(aoMudar).toHaveBeenCalledWith(expect.objectContaining({ target: { value: "lenta" } }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("combobox").getAttribute("aria-expanded")).toBe("false");

    estado.plugin.abrirMenu = vi.fn(async () => ({}));
    aoMudar.mockClear();
    await abrir();
    expect(aoMudar).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox").getAttribute("aria-expanded")).toBe("false");
  });

  it("M4b: o sistema não abriu — o pop-up da página no lugar", async () => {
    await appInstalado({ lista: 1, menu: 1 });
    estado.plugin.abrirMenu = vi.fn(async () => {
      throw new Error("outra janela aberta");
    });
    montar();
    await abrir();
    expect(screen.getByRole("menu", { name: "Velocidade" })).toBeTruthy();
    expect(document.querySelector(".mk-sheet")).toBeNull();
  });

  it("M5: app só com a lista do sistema continua nela", async () => {
    await appInstalado({ lista: 1 });
    montar();
    await abrir();
    expect(estado.plugin.abrirMenu).not.toHaveBeenCalled();
    expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("D-PROD-535 — computador e travas", () => {
  it("M6: no computador vale o painel de sempre", async () => {
    estado.largura = 1280;
    montar();
    await abrir();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("M7: o pop-up reaproveita o desenho do menu das colunas e o limite da lista do sistema", () => {
    const menu = ler("src/components/common/MenuPresoAoCampo.jsx");
    expect(menu).toMatch(/B1Popover/);
    expect(menu).toMatch(/mg-b1-menuitem/);
    expect(menu).toMatch(/role="menuitemradio"/);
    expect(menu).toMatch(/abrirMenuDoSistema/);
    const select = ler("src/components/cadastro/base1/B1Select.jsx");
    expect(select).toMatch(/LIMITE_SEM_PESQUISA/);
    expect(select).toMatch(/useMenuPresoAoCampo/);
  });
});
