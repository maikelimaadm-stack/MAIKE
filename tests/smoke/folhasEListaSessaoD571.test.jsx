/**
 * D-PROD-571 — fechamento das folhas e sessão da lista e do pop-up do iPhone.
 *   S1: o Esc fecha só a folha de cima.
 *   S2: a saída animada (200 ms) não fecha a folha reaberta, não fecha duas vezes e não roda depois de desmontar.
 *   S3: cada abertura da lista do sistema tem sua sessão: fechar, atualizar e os avisos só valem para ela.
 *   S4: o pop-up do sistema fecha quando quem o abriu desiste; o de outra abertura fica.
 *   S5: o código nativo guarda a sessão e desiste da apresentação atrasada.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  /** @type {Record<string, any>} */
  plugin: {},
  /** @type {Record<string, (e: any) => void>} */
  ouvintes: {},
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => "ios", isPluginAvailable: () => true, isNativePlatform: () => true },
  registerPlugin: () => estado.plugin,
}));

import MobileSheet from "@/components/common/MobileSheet";
import { conferirRecursosNativos } from "@/lib/nativo/abasNativasIos";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import { abrirMenuDoSistema } from "@/lib/nativo/menuDoSistema";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

let midiaOriginal = /** @type {any} */ (null);
/** Cada abertura da lista termina quando o teste quer. */
let fins = /** @type {Array<(r: any) => void>} */ ([]);

beforeEach(async () => {
  estado.ouvintes = {};
  fins = [];
  estado.plugin.recursos = vi.fn(async () => ({ lista: 1, menu: 1 }));
  estado.plugin.abrirLista = vi.fn(() => new Promise((resolver) => fins.push(resolver)));
  estado.plugin.atualizarLista = vi.fn(async () => ({}));
  estado.plugin.fecharLista = vi.fn(async () => ({}));
  estado.plugin.fecharMenu = vi.fn(async () => ({}));
  estado.plugin.addListener = vi.fn(async (nome, fn) => {
    estado.ouvintes[nome] = fn;
    return { remove: vi.fn() };
  });
  midiaOriginal = window.matchMedia;
  window.matchMedia = /** @type {any} */ (
    (/** @type {string} */ q) => ({ matches: /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  );
  await conferirRecursosNativos();
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  window.matchMedia = midiaOriginal;
  document.body.innerHTML = "";
  estado.plugin.recursos = vi.fn(async () => {
    throw new Error("não implementado");
  });
  await conferirRecursosNativos();
  vi.restoreAllMocks();
});

describe("D-PROD-571 — folhas da página", () => {
  it("S1: o Esc fecha só a folha de cima; depois dela, a de baixo", () => {
    const baixo = vi.fn();
    const cima = vi.fn();
    const Duas = ({ comCima }) => (
      <>
        <MobileSheet open onClose={baixo} label="Baixo" title="Baixo">
          <p>baixo</p>
        </MobileSheet>
        <MobileSheet open={comCima} onClose={cima} label="Cima" title="Cima">
          <p>cima</p>
        </MobileSheet>
      </>
    );
    const { rerender } = render(<Duas comCima />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(cima).toHaveBeenCalledTimes(1);
    expect(baixo).not.toHaveBeenCalled();

    rerender(<Duas comCima={false} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(baixo).toHaveBeenCalledTimes(1);
    expect(cima).toHaveBeenCalledTimes(1);
  });

  it("S2: a saída de 200 ms fecha uma vez só e nunca a folha reaberta ou desmontada", () => {
    vi.useFakeTimers();
    const fechar = vi.fn();
    const { rerender, unmount } = render(
      <MobileSheet open onClose={fechar} label="Folha" title="Folha">
        <p>x</p>
      </MobileSheet>,
    );
    // Dois toques no ✕: uma saída só.
    fireEvent.click(screen.getByLabelText("Fechar"));
    fireEvent.click(screen.getByLabelText("Fechar"));
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(fechar).toHaveBeenCalledTimes(1);

    // Saindo, a tela fecha por fora e reabre: o relógio antigo não fecha a nova abertura.
    fechar.mockClear();
    fireEvent.click(screen.getByLabelText("Fechar"));
    rerender(
      <MobileSheet open={false} onClose={fechar} label="Folha" title="Folha">
        <p>x</p>
      </MobileSheet>,
    );
    rerender(
      <MobileSheet open onClose={fechar} label="Folha" title="Folha">
        <p>x</p>
      </MobileSheet>,
    );
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(fechar).not.toHaveBeenCalled();
    expect(document.querySelector(".mk-sheet-root.is-leaving")).toBeNull();

    // Desmontou saindo: nada roda depois.
    fireEvent.click(screen.getByLabelText("Fechar"));
    unmount();
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(fechar).not.toHaveBeenCalled();
  });
});

describe("D-PROD-571 — sessão da lista do sistema", () => {
  const ligar = (aoMarcar = vi.fn(), aoEscolher = vi.fn()) =>
    renderHook((/** @type {any} */ p) => useListaDoSistema({ aoFechar: vi.fn(), aoMarcar, aoEscolher, ...p }), {
      initialProps: { aberta: true, titulo: "Raça", opcoes: [{ id: "a", rotulo: "Angus" }], multipla: true },
    });

  it("S3: abrir, atualizar e fechar levam a sessão; aviso e resposta de abertura antiga são ignorados", async () => {
    const aoMarcar = vi.fn();
    const aoEscolher = vi.fn();
    const { rerender } = ligar(aoMarcar, aoEscolher);
    await act(async () => {});
    const primeira = estado.plugin.abrirLista.mock.calls[0][0].sessao;
    expect(typeof primeira).toBe("string");

    // Fechou e reabriu: a segunda tem outra sessão e o fechar da primeira leva a dela.
    rerender({ aberta: false, opcoes: [] });
    expect(estado.plugin.fecharLista).toHaveBeenLastCalledWith({ sessao: primeira });
    rerender({ aberta: true, titulo: "Raça", opcoes: [{ id: "a", rotulo: "Angus" }], multipla: true });
    await act(async () => {});
    const segunda = estado.plugin.abrirLista.mock.calls[1][0].sessao;
    expect(segunda).not.toBe(primeira);

    // Aviso atrasado da primeira: ignorado. Da segunda (ou do app de antes, sem sessão): vale.
    estado.ouvintes.listaMarcou({ ids: ["a"], sessao: primeira });
    expect(aoMarcar).not.toHaveBeenCalled();
    estado.ouvintes.listaMarcou({ ids: ["a"], sessao: segunda });
    estado.ouvintes.listaMarcou({ ids: ["a"] });
    expect(aoMarcar).toHaveBeenCalledTimes(2);

    // A página mudou as opções: o sistema recebe a troca com a sessão da abertura de agora.
    rerender({ aberta: true, titulo: "Raça", opcoes: [{ id: "b", rotulo: "Brangus" }], multipla: true });
    await act(async () => {});
    expect(estado.plugin.atualizarLista.mock.calls.at(-1)[0]).toMatchObject({ sessao: segunda });

    // Resposta que diz ser de outra abertura: ignorada.
    await act(async () => {
      fins[1]({ ids: ["a"], sessao: primeira });
    });
    expect(aoEscolher).not.toHaveBeenCalled();
  });
});

describe("D-PROD-571 — pop-up do sistema", () => {
  it("S4: quem abriu desistiu → o pop-up desta abertura fecha e a resposta é cancelou", async () => {
    /** @type {(r: any) => void} */
    let responder = () => {};
    estado.plugin.abrirMenu = vi.fn(() => new Promise((r) => (responder = r)));
    const botao = document.createElement("button");
    const desistencia = new AbortController();
    const aberto = abrirMenuDoSistema(botao, { opcoes: [{ id: "a", titulo: "A" }] }, { sinal: desistencia.signal });
    await act(async () => {});
    const sessao = estado.plugin.abrirMenu.mock.calls[0][0].sessao;
    expect(typeof sessao).toBe("string");

    desistencia.abort();
    await act(async () => {});
    expect(estado.plugin.fecharMenu).toHaveBeenCalledWith({ sessao });
    responder({ id: "a", sessao });
    expect(await aberto).toEqual({ cancelou: true });

    // Já desistiu antes de abrir: nem chama o sistema.
    estado.plugin.abrirMenu.mockClear();
    const ja = new AbortController();
    ja.abort();
    expect(await abrirMenuDoSistema(botao, { opcoes: [{ id: "a", titulo: "A" }] }, { sinal: ja.signal })).toEqual({ cancelou: true });
    expect(estado.plugin.abrirMenu).not.toHaveBeenCalled();

    // App de antes (sem fecharMenu): a falha é ignorada e a escolha atrasada não vale.
    estado.plugin.fecharMenu = vi.fn(async () => {
      throw new Error("não implementado");
    });
    const outra = new AbortController();
    const velho = abrirMenuDoSistema(botao, { opcoes: [{ id: "a", titulo: "A" }] }, { sinal: outra.signal });
    await act(async () => {});
    outra.abort();
    await act(async () => {});
    responder({ id: "a" });
    expect(await velho).toEqual({ cancelou: true });
  });

  it("S4b: os menus da página desistem ao fechar ou sair da tela", () => {
    for (const arquivo of ["src/components/common/MenuSuspenso.jsx", "src/components/common/MenuPresoAoCampo.jsx"]) {
      const src = ler(arquivo);
      expect(src).toContain("{ sinal: desistencia.signal }");
      expect(src).toContain("desistencia.abort();");
    }
    // D-PROD-593: o filtro do mapa no celular é o marcar vários do modelo (`B1MultiSelecao`, que usa a lista do
    // sistema no iPhone); ele não abre mais o pop-up do sistema por conta própria.
    const filtro = ler("src/components/mapa/MapaFiltroSelecao.jsx");
    expect(filtro).toContain("@/components/cadastro/base1/B1MultiSelecao");
    expect(filtro).not.toContain("abrirMenuDoSistema");
  });
});

describe("D-PROD-571 — o código nativo", () => {
  it("S5: o plugin guarda a sessão, desiste da apresentação atrasada e tem fecharMenu", () => {
    const plugin = ler("ios/App/App/NavegacaoNativa.swift");
    expect(plugin).toContain('CAPPluginMethod(name: "fecharMenu", returnType: CAPPluginReturnPromise)');
    expect(plugin).toContain("@objc func fecharMenu(_ call: CAPPluginCall)");
    expect(plugin).toContain("guard sessaoEsperando == sessao else");
    expect(plugin).toMatch(/aviso\["sessao"\] = sessao/);
    expect(plugin).toContain("self.ehDaListaAberta(sessao)");
    expect(ler("ios/App/App/MenuNativo.swift")).toContain("func fecharPelaPagina()");
  });
});
