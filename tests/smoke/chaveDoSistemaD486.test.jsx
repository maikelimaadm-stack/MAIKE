/**
 * D-PROD-486 — no iPhone, a chave liga/desliga é a desenhada pelo aparelho (o controle de chave do motor da página).
 *   C1: só no app do iPhone e só com o motor que traz o controle; site, Android e motor antigo ficam na chave da página.
 *   C2: `ToggleSwitch` e `B1Switch` desenham o controle do sistema, com o mesmo valor, rótulo e troca.
 *   C3: desativada não troca; sem `onChange` só mostra o valor e deixa o toque passar para a linha.
 *   C4: fora do iPhone nada muda: o botão da página, com as mesmas classes.
 *   C5: os estilos gerais de caixa de marcar não desenham por cima; só o arquivo liberado pergunta pela plataforma.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ plataforma: "ios" }));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => estado.plataforma, isPluginAvailable: () => false },
  registerPlugin: () => ({}),
}));
vi.mock("@capacitor/action-sheet", () => ({ ActionSheet: {}, ActionSheetButtonStyle: {} }));
vi.mock("@capacitor/haptics", () => ({ Haptics: {}, ImpactStyle: {}, NotificationType: {} }));

import { chaveDoSistemaDisponivel } from "@/lib/nativo/comportamentoNativoIos";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import B1Switch from "@/components/cadastro/base1/B1Switch";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

/** O motor da página traz (ou não) o controle de chave. */
function motorComChave(/** @type {boolean} */ tem) {
  if (tem) Object.defineProperty(HTMLInputElement.prototype, "switch", { configurable: true, get: () => false, set() {} });
  else delete (/** @type {any} */ (HTMLInputElement.prototype).switch);
}

beforeEach(() => {
  estado.plataforma = "ios";
  motorComChave(true);
});

afterEach(() => {
  cleanup();
  motorComChave(false);
});

describe("D-PROD-486 — quando a chave é a do sistema", () => {
  it("C1: só no app do iPhone com o motor que traz o controle", () => {
    expect(chaveDoSistemaDisponivel()).toBe(true);
    motorComChave(false);
    expect(chaveDoSistemaDisponivel()).toBe(false);
    motorComChave(true);
    estado.plataforma = "android";
    expect(chaveDoSistemaDisponivel()).toBe(false);
    estado.plataforma = "web";
    expect(chaveDoSistemaDisponivel()).toBe(false);
  });

  it("C2: ToggleSwitch e B1Switch desenham o controle do sistema, com o mesmo valor, rótulo e troca", () => {
    const aoMudar = vi.fn();
    render(<ToggleSwitch checked={false} onChange={aoMudar} ariaLabel="Mover todos?" />);
    const chave = /** @type {HTMLInputElement} */ (screen.getByRole("switch", { name: "Mover todos?" }));
    expect(chave.tagName).toBe("INPUT");
    expect(chave.type).toBe("checkbox");
    expect(chave.hasAttribute("switch")).toBe(true);
    expect(chave.className).toContain("mk-chave-sistema");
    expect(chave.checked).toBe(false);
    expect(chave.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(chave);
    expect(aoMudar).toHaveBeenCalledWith(true);
    cleanup();

    const aoMudarB1 = vi.fn();
    render(<B1ChaveRow label="Ativo" checked onChange={aoMudarB1} showText />);
    const ativo = /** @type {HTMLInputElement} */ (screen.getByRole("switch", { name: "Ativo" }));
    expect(ativo.tagName).toBe("INPUT");
    expect(ativo.checked).toBe(true);
    expect(screen.getByText("Sim")).toBeTruthy();
    expect(document.querySelector(".b1-switch")).toBeNull();
    fireEvent.click(ativo);
    expect(aoMudarB1).toHaveBeenCalledWith(false);
  });

  it("C3: desativada não troca; sem onChange só mostra o valor e não entra na ordem do teclado", () => {
    const aoMudar = vi.fn();
    render(<ToggleSwitch checked disabled onChange={aoMudar} ariaLabel="Travada" />);
    const travada = /** @type {HTMLInputElement} */ (screen.getByRole("switch", { name: "Travada" }));
    expect(travada.disabled).toBe(true);
    fireEvent.click(travada);
    expect(aoMudar).not.toHaveBeenCalled();
    cleanup();

    render(<B1Switch checked ariaLabel="Só leitura" />);
    const leitura = /** @type {HTMLInputElement} */ (screen.getByRole("switch", { name: "Só leitura" }));
    expect(leitura.getAttribute("aria-readonly")).toBe("true");
    expect(leitura.tabIndex).toBe(-1);
    expect(leitura.checked).toBe(true);
  });

  it("C4: fora do iPhone nada muda — o botão da página, com as mesmas classes", () => {
    estado.plataforma = "web";
    const aoMudar = vi.fn();
    render(<ToggleSwitch checked onChange={aoMudar} ariaLabel="Mover todos?" />);
    const chave = screen.getByRole("switch", { name: "Mover todos?" });
    expect(chave.tagName).toBe("BUTTON");
    expect(chave.className).toContain("mk-ios-switch");
    expect(chave.className).toContain("is-on");
    fireEvent.click(chave);
    expect(aoMudar).toHaveBeenCalledWith(false);
    cleanup();

    render(<B1Switch checked={false} onChange={aoMudar} ariaLabel="Ativo" />);
    const ativo = screen.getByRole("switch", { name: "Ativo" });
    expect(ativo.tagName).toBe("BUTTON");
    expect(ativo.className).toBe("b1-switch");
    expect(document.querySelector(".mk-chave-sistema")).toBeNull();
  });
});

describe("D-PROD-486 — o desenho e a paridade", () => {
  it("C5: os estilos gerais de caixa de marcar saem de cima; só o arquivo liberado pergunta pela plataforma", () => {
    const css = ler("src/styles/mk-toggles.css");
    const regra = css.slice(css.indexOf('input[type="checkbox"].mk-chave-sistema:not(#mk-padrao),'));
    expect(regra).toMatch(/appearance: auto;/);
    expect(regra).toMatch(/width: auto;/);
    expect(regra).toMatch(/background: none;/);
    expect(regra).toContain('.mk-chave-sistema[aria-readonly="true"]:not(#mk-padrao) { pointer-events: none; }');

    for (const arquivo of ["src/components/common/ChaveDoSistema.jsx", "src/components/common/ToggleSwitch.jsx", "src/components/cadastro/base1/B1Switch.jsx"]) {
      expect(ler(arquivo), arquivo).not.toMatch(/@capacitor\/core|getPlatform\s*\(|ehIos\s*\(|isAppNativo\s*\(/);
    }
    const liberados = JSON.parse(ler("config/paridade-app-site.json")).permitidos.map((/** @type {any} */ p) => p.arquivo);
    expect(liberados).toContain("src/lib/nativo/comportamentoNativoIos.js");
  });
});
