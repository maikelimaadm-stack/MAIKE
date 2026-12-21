// D-PROD-551 — padrão do sistema: o quadro aprovado (fundo agrupado, cartões brancos sem borda, ação principal verde,
// redondos brancos que flutuam, segmentados em pílula), igual na web, no iOS e no Android. O interruptor continua verde.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { coresDoSalvar } from "@/lib/nativo/topoNativoIos";

const raiz = path.resolve(__dirname, "../..");
const ler = (arquivo) => fs.readFileSync(path.join(raiz, arquivo), "utf8");
const tokens = ler("src/styles/ds-tokens.css");
const claro = tokens.slice(tokens.indexOf(":root{"), tokens.indexOf("[data-tema=\"escuro\"]{"));
const escuro = tokens.slice(tokens.indexOf("[data-tema=\"escuro\"]{"));
const padrao = ler("src/styles/ds-padrao-sistema.css");
const valor = (bloco, nome) => new RegExp(`${nome}:\\s*([^;]+);`).exec(bloco)?.[1].trim();

afterEach(() => {
  document.documentElement.removeAttribute("style");
});

describe("P1: cores do quadro nos tokens", () => {
  it("fundo agrupado, separador e textos secundários do sistema", () => {
    expect(valor(claro, "--ds-bg")).toBe("#F2F2F7");
    expect(valor(claro, "--ds-linha")).toBe("var(--ds-borda)"); // D-PROD-641
    expect(valor(claro, "--ds-texto-2")).toBe("#606067");
    expect(valor(claro, "--ds-texto-3")).toBe("var(--ds-texto-2)");
    expect(valor(claro, "--ds-seta")).toBe("var(--ds-texto-2)");
  });
  it("cartões brancos sem borda", () => {
    expect(valor(claro, "--ds-superficie")).toBe("#FFFFFF");
    expect(valor(claro, "--ds-borda-cartao")).toBe("transparent");
    expect(tokens).toMatch(/@media \(max-width: 767px\)\{\s*:root\{[^}]*--ds-r-card:22px;/);
  });
  it("o interruptor continua verde ligado e cinza claro desligado", () => {
    expect(valor(claro, "--ds-acento")).toBe("#34C759");
    expect(valor(claro, "--ds-trilho")).toBe("#DCDCE1"); // D-PROD-641
  });
  it("ação principal (Salvar, ✓ e +) no verde do sistema, nos dois temas — escolha do proprietário", () => {
    for (const tema of [claro, escuro]) {
      expect(valor(tema, "--ds-primario")).toBe("var(--ds-acento)");
      expect(valor(tema, "--ds-primario-sobre")).toBe("var(--ds-acento-sobre)");
      expect(valor(tema, "--ds-primario-anel")).toBe("var(--ds-acento-anel)");
    }
  });
});

describe("P2: as peças que mudam de desenho", () => {
  it("o nome da pílula principal do rodapé do pasto usa a cor do botão, para não sumir", () => {
    expect(padrao).toMatch(/\.mk-dp-pilula\.is-principal\):not\(:disabled\):not\(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3\) \.mk-dp-pilula__nome \{\s*color: var\(--b1-btn-salvar-cor\) !important;/);
  });
  it("o Salvar aponta para a ação principal, sem brilho", () => {
    const b1 = ler("src/styles/base1-design-tokens.css");
    expect(b1).toMatch(/--b1-btn-salvar-bg: var\(--ds-primario\);/);
    expect(b1).toMatch(/--b1-btn-salvar-grad: none;/);
    expect(b1).toMatch(/--b1-btn-redondo-borda: transparent;/);
    expect(b1).toMatch(/--b1-btn-redondo-bg: var\(--ds-redondo-fundo\);/);
  });
  it("o + das listas, o Aplicar e os botões verdes antigos viram a ação principal", () => {
    for (const classe of [".mk-dial:not(.is-open) .mk-dial__fab", ".b1-fr-acoes__aplicar", ".mk-ll__btn--verde", ".mk-dp-botao--verde", '[class*="bg-green-6"]']) {
      expect(padrao).toContain(classe);
    }
    expect(padrao).toMatch(/background-color: var\(--b1-btn-salvar-bg\) !important/);
  });
  it("redondos brancos que flutuam e segmentados em pílula", () => {
    expect(padrao).toMatch(/\.mk-mhdr__round:not\(\.mk-mhdr__round--salvar\)/);
    expect(padrao).toMatch(/background: var\(--b1-btn-redondo-bg\) !important/);
    expect(padrao).toMatch(/background: var\(--ds-segmento-trilho\) !important/);
    expect(padrao).toMatch(/box-shadow: var\(--ds-s-segmento\) !important/);
  });
  it("sem cor literal na folha e carregada depois das folhas antigas", () => {
    const semComentarios = padrao.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(semComentarios).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsl\(/i);
    const index = ler("src/index.css");
    expect(index.indexOf("ds-padrao-sistema.css")).toBeGreaterThan(index.indexOf("ds-tabela-registro-d532.css"));
    expect(index.indexOf("ds-padrao-sistema.css")).toBeGreaterThan(index.indexOf("ds-botoes-celular.css"));
  });
});

describe("P3: o topo nativo do iOS usa a mesma cor do Salvar", () => {
  it("com a ação principal, o Salvar nativo é escuro com o ✓ branco", () => {
    document.documentElement.style.setProperty("--ds-acento", "#40DE63");
    document.documentElement.style.setProperty("--ds-primario", "#1C1C1E");
    document.documentElement.style.setProperty("--ds-primario-sobre", "#FFFFFF");
    expect(coresDoSalvar()).toEqual({ cor: "#1C1C1E", corDoIcone: "#FFFFFF" });
  });
  it("sem a ação principal, fica o verde de antes", () => {
    document.documentElement.style.setProperty("--ds-acento", "#40DE63");
    document.documentElement.style.setProperty("--ds-acento-sobre", "#0B2412");
    expect(coresDoSalvar()).toEqual({ cor: "#40DE63", corDoIcone: "#0B2412" });
  });
});
