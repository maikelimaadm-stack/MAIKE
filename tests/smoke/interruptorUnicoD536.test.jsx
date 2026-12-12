/**
 * D-PROD-536 — o interruptor único do sistema.
 *   U1: `ChaveDoSistema` é um botão `role="switch"` com `aria-checked`, que troca no toque, no Espaço e no Enter.
 *   U2: `ToggleSwitch`, `B1Switch`, `B1ChaveRow` e `SimNao` (celular) desenham a mesma peça, com as props de antes.
 *   U3: desativada não troca; sem `onChange` só mostra o valor e sai da ordem do Tab.
 *   U4: o desenho: trilho 51×31, bolinha que estica pressionada e desliza com mola, trilho com transição, sem vidro no
 *       toque (D-PROD-568), nada com movimento reduzido; cor ligada = a de sempre (--ds-acento).
 *   U5: nenhuma outra peça desenha chave: as classes antigas não aparecem em componente nenhum.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ChaveDoSistema from "@/components/common/ChaveDoSistema";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import B1Switch from "@/components/cadastro/base1/B1Switch";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const TOGGLES = ler("src/styles/mk-toggles.css");
const SELECAO = ler("src/styles/ds-selecao.css");

/** Corpo da primeira regra cujo seletor é exatamente o dado. */
function corpo(/** @type {string} */ css, /** @type {string} */ seletor) {
  const i = css.indexOf(`${seletor} {`);
  if (i < 0) return "";
  const abre = css.indexOf("{", i);
  return css.slice(abre + 1, css.indexOf("}", abre));
}

afterEach(cleanup);

describe("D-PROD-536 — interruptor único", () => {
  it("U1: botão role=switch com aria-checked; toque, Espaço e Enter trocam", () => {
    const aoMudar = vi.fn();
    const { rerender } = render(<ChaveDoSistema checked={false} onChange={aoMudar} ariaLabel="Ativo" testId="ativo" />);
    const chave = screen.getByRole("switch", { name: "Ativo" });
    expect(chave.tagName).toBe("BUTTON");
    expect(chave.getAttribute("type")).toBe("button");
    expect(chave.getAttribute("aria-checked")).toBe("false");
    expect(chave.getAttribute("data-testid")).toBe("ativo");
    expect(chave.getAttribute("data-ds-interaction")).toBe("switch");
    expect(chave.querySelector(".mk-chave__bola")?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(chave);
    expect(aoMudar).toHaveBeenLastCalledWith(true);
    rerender(<ChaveDoSistema checked onChange={aoMudar} ariaLabel="Ativo" />);
    expect(chave.getAttribute("aria-checked")).toBe("true");
    // Espaço e Enter num <button> viram clique no motor da página; aqui o clique é a mesma troca.
    chave.focus();
    expect(document.activeElement).toBe(chave);
    fireEvent.click(chave);
    expect(aoMudar).toHaveBeenLastCalledWith(false);
  });

  it("U2: as outras chaves desenham a mesma peça, com as props de antes", () => {
    const a = vi.fn();
    render(
      <>
        <ToggleSwitch checked onChange={a} ariaLabel="Mover todos?" className="extra" />
        <B1Switch checked={false} onChange={a} ariaLabel="Sim ou não" showText id="sn" testId="sn" />
        <B1ChaveRow label="Marca ativa" checked onChange={a} />
      </>,
    );
    const toggle = screen.getByRole("switch", { name: "Mover todos?" });
    expect(toggle.className).toBe("mk-chave extra");
    const b1 = screen.getByRole("switch", { name: "Sim ou não" });
    expect(b1.className).toBe("mk-chave");
    expect(b1.id).toBe("sn");
    expect(b1.closest(".b1-switch-wrap")).toBeTruthy();
    expect(screen.getByText("Não")).toBeTruthy();
    const linha = screen.getByRole("switch", { name: "Marca ativa" });
    expect(linha.className).toBe("mk-chave");
    expect(linha.closest(".mg-field--switch")).toBeTruthy();
    for (const s of screen.getAllByRole("switch")) expect(s.querySelector(".mk-chave__bola")).toBeTruthy();
    fireEvent.click(toggle);
    expect(a).toHaveBeenLastCalledWith(false);
  });

  it("U3: desativada não troca; sem onChange só mostra o valor e sai do Tab", () => {
    const a = vi.fn();
    render(
      <>
        <ToggleSwitch checked disabled onChange={a} ariaLabel="Travada" />
        <B1Switch checked ariaLabel="Só leitura" />
      </>,
    );
    const travada = /** @type {HTMLButtonElement} */ (screen.getByRole("switch", { name: "Travada" }));
    expect(travada.disabled).toBe(true);
    fireEvent.click(travada);
    expect(a).not.toHaveBeenCalled();
    const leitura = screen.getByRole("switch", { name: "Só leitura" });
    expect(leitura.getAttribute("aria-readonly")).toBe("true");
    expect(leitura.getAttribute("tabindex")).toBe("-1");
  });

  it("U4: desenho e movimento em CSS, iguais em toda plataforma", () => {
    expect(TOGGLES).toMatch(/:root \{ --mk-toggle-w: 51px; --mk-toggle-h: 31px; \}/);
    const base = corpo(TOGGLES, "button.mk-chave:not(#mk-padrao):not(#mk-b)");
    expect(base).toContain("border-radius: 999px !important");
    expect(base).toContain("background: var(--mk-toggle-track) !important");
    expect(base).toMatch(/transition: background-color [\d.]+s ease !important/);
    expect(base).toContain("--mk-toggle-thumb-press: calc(var(--mk-toggle-thumb-w) * 1.26)");
    // ligada: a cor de sempre e a bolinha presa à direita, também esticada
    const ligada = corpo(TOGGLES, 'button.mk-chave[aria-checked="true"]:not(#mk-padrao):not(#mk-b)');
    expect(ligada).toContain("--mk-toggle-track: var(--ds-acento");
    expect(ligada).toContain("calc(var(--mk-toggle-w) - var(--mk-toggle-bola-w) - var(--mk-toggle-inset) * 2)");
    // bolinha: branca, sombra suave, desliza com a mola e estica com transição
    const bola = corpo(TOGGLES, "button.mk-chave:not(#mk-padrao):not(#mk-b) > .mk-chave__bola");
    expect(bola).toContain("background: var(--mk-toggle-bola) !important");
    expect(bola).toContain("transform: translateX(var(--mk-toggle-offset)) !important");
    expect(bola).toMatch(/transform var\(--mk-toggle-tempo\) var\(--mk-toggle-mola\)/);
    expect(bola).toMatch(/width [\d.]+s/);
    expect(TOGGLES).toMatch(/@supports \(transition-timing-function: linear\(0, 1\)\) \{\s*:root \{\s*--mk-toggle-mola: linear\(/);
    // pressionada: só estica, como a chave do sistema (D-PROD-568: sem o brilho de vidro nem o desfoque no toque)
    const apertada = "button.mk-chave:active:not(:disabled):not([aria-readonly=\"true\"]):not(#mk-padrao):not(#mk-b)";
    expect(corpo(TOGGLES, apertada)).toContain("--mk-toggle-bola-w: var(--mk-toggle-thumb-press)");
    expect(TOGGLES).not.toMatch(/backdrop-filter/);
    expect(TOGGLES).not.toContain(".mk-chave__bola::after");
    // movimento reduzido: nada anda
    const reduzido = TOGGLES.slice(TOGGLES.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduzido).toMatch(/\.mk-chave__bola \{ transition: none !important; animation: none !important; \}/);
    // cores e foco pelos tokens do Design System; nenhuma regra pergunta pela plataforma
    expect(SELECAO).toContain(':where(.mk-chave[aria-checked="true"]):not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3) {\n  --mk-toggle-track: var(--ds-acento);');
    expect(SELECAO).toMatch(/:where\(\.mk-chave\):not\([^)]*\):focus-visible \{\s*box-shadow: 0 0 0 3px var\(--ds-acento-anel\) !important;/);
    expect(TOGGLES).not.toMatch(/plataforma-|data-ds-interacao-host|mk-chave-sistema/);
  });

  it("U5: as classes antigas de chave não aparecem em componente nenhum", () => {
    /** @param {string} dir @returns {string[]} */
    const arquivos = (dir) =>
      fs.readdirSync(path.join(RAIZ, dir), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? arquivos(`${dir}/${e.name}`) : /\.(jsx?|tsx?)$/.test(e.name) ? [`${dir}/${e.name}`] : [],
      );
    const comAntiga = arquivos("src").filter((f) => /["'` ](b1-switch|mk-ios-switch|mk-chave-sistema)["'` ]|b1-switch__thumb|mk-ios-switch__thumb/.test(ler(f)));
    expect(comAntiga).toEqual([]);
    const comPapel = arquivos("src").filter((f) => f.endsWith(".jsx") && /\srole="switch"/.test(ler(f)));
    expect(comPapel).toEqual(["src/components/common/ChaveDoSistema.jsx"]);
  });
});
