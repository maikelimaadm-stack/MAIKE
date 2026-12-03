/**
 * D-PROD-422 — a altura da tela medida pelo app (`--mk-dvh`), no lugar da unidade `dvh` do navegador.
 *  AT1. `medirAlturaDaTela`: a altura da página; medida absurda (página montando) não vale.
 *  AT2. `ligarAlturaDaTela` grava `--mk-dvh` e refaz ao mudar o tamanho.
 *  AT3. Nenhum `dvh` solto no código das telas: todos passam pela variável.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ligarAlturaDaTela, medirAlturaDaTela } from "@/lib/app/alturaDaTela";

let desligar = () => {};
afterEach(() => {
  desligar();
  vi.useRealTimers();
});

describe("AT1 — D422 medida", () => {
  it("usa a altura da página; abaixo de 200 px tenta a janela; sem medida boa, null", () => {
    expect(medirAlturaDaTela({ documentElement: { clientHeight: 740 } }, { innerHeight: 700 })).toBe(740);
    expect(medirAlturaDaTela({ documentElement: { clientHeight: 120 } }, { innerHeight: 700 })).toBe(700);
    expect(medirAlturaDaTela({ documentElement: { clientHeight: 0 } }, { innerHeight: 90 })).toBeNull();
  });
});

describe("AT2 — D422 variável", () => {
  it("grava --mk-dvh e refaz no resize", () => {
    vi.useFakeTimers();
    let altura = 800;
    Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, get: () => altura });
    const ouvintes = {};
    const janela = {
      innerHeight: 0,
      requestAnimationFrame: (fn) => setTimeout(fn, 16),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      addEventListener: (n, fn) => { ouvintes[n] = fn; },
      removeEventListener() {},
    };
    desligar = ligarAlturaDaTela({ janela, doc: document });
    expect(document.documentElement.style.getPropertyValue("--mk-dvh")).toBe("8px");
    altura = 650;
    ouvintes.resize();
    vi.advanceTimersByTime(20);
    expect(document.documentElement.style.getPropertyValue("--mk-dvh")).toBe("6.5px");
  });
});

describe("AT3 — D422 sem dvh solto", () => {
  it("todo dvh do src passa por var(--mk-dvh, 1dvh)", () => {
    const soltos = [];
    const varrer = (dir) => {
      for (const nome of fs.readdirSync(dir)) {
        const p = path.join(dir, nome);
        if (fs.statSync(p).isDirectory()) varrer(p);
        else if (/\.(jsx?|css)$/.test(nome)) {
          fs.readFileSync(p, "utf8").split("\n").forEach((linha, i) => {
            const semVar = linha.replace(/var\(--mk-dvh,\s*1dvh\)/g, "");
            if (/\d+dvh/.test(semVar) && !/^\s*(\*|\/\/|\/\*)/.test(linha)) soltos.push(`${p}:${i + 1}`);
          });
        }
      }
    };
    varrer(path.resolve(__dirname, "../../src"));
    expect(soltos).toEqual([]);
  });
});
