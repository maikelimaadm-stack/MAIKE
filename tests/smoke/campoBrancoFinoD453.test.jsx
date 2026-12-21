/**
 * D-PROD-453 — Campo "branco fino" (F1). Teste de CSS (lê os arquivos, não renderiza).
 *   (a) Os tokens --b1-campo-*, --b1-rotulo-*, --b1-btn-* existem com os valores pedidos.
 *   (b) As regras do bloco D-PROD-453 existem para .mg-field, travado (tracejado), .is-invalid,
 *       Cancelar (.mg-act-cancelar), Salvar (.mg-act-salvar) e os botões redondos do celular e da janela.
 *   (c) O bloco é só visual: não define altura, espaçamento, largura nem exibição.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

const TOKENS = ler("src/styles/base1-design-tokens.css");
const AJUSTES = ler("src/styles/base1-design-ajustes.css");

/** Trecho do arquivo a partir do cabeçalho do bloco D-PROD-453 até o fim. */
const blocoTokens = TOKENS.slice(TOKENS.indexOf('D-PROD-453 — Campo "branco fino"'));
const blocoRegras = AJUSTES.slice(AJUSTES.indexOf('D-PROD-453 — Campo "branco fino"'));

describe("(a) tokens D-PROD-453 existem com os valores pedidos", () => {
  // D-PROD-462: o token antigo aponta para o --ds-* do Design System; vale o valor dele no tema claro.
  const DS = ler("src/styles/ds-tokens.css");
  const claro = (/** @type {string | undefined} */ v) =>
    v?.replace(/^var\(--(ds-[\w-]+)\)$/, (_, t) => (new RegExp(`--${t}:\\s*([^;]+);`).exec(DS)?.[1].trim() ?? v).toLowerCase());
  const valor = (/** @type {string} */ nome) =>
    claro(new RegExp(`--${nome}:\\s*([^;]+);`).exec(blocoTokens)?.[1].trim());

  it("o bloco existe nos tokens", () => {
    expect(blocoTokens.length).toBeGreaterThan(0);
  });
  it("fundo do campo branco", () => {
    expect(valor("b1-campo-bg")).toBe("var(--ds-superficie-2)"); // D-PROD-641: campo preenchido em cinza
  });
  it("borda fina do sistema (D-PROD-551)", () => {
    expect(valor("b1-campo-borda")).toBe("#dcdce1"); // D-PROD-641
  });
  it("raio de 14px (no lugar de 18px)", () => {
    expect(valor("b1-campo-raio")).toBe("14px");
  });
  it("Salvar: a ação principal verde do padrão do sistema (D-PROD-551)", () => {
    expect(valor("b1-btn-salvar-bg")).toBe("var(--ds-acento)");
  });
  it("rótulo cinza com peso 600", () => {
    expect(valor("b1-rotulo-cor")).toBe("#606067"); // D-PROD-641: contraste AA
    expect(valor("b1-rotulo-peso")).toBe("600");
  });
});

describe("(b) regras D-PROD-453 existem para os seletores da F1", () => {
  it(".mg-field com fundo branco, borda 1px e raio por token", () => {
    expect(blocoRegras).toMatch(/\.mg-field:not\(\.mg-field--switch\)[^{]*\{[^}]*background: var\(--b1-campo-bg\) !important;[^}]*border: 1px solid var\(--b1-campo-borda\) !important;[^}]*border-radius: var\(--b1-campo-raio\) !important;/);
  });
  it("campo travado tracejado e esmaecido", () => {
    expect(blocoRegras).toMatch(/\.mg-field:is\(\.mg-field--disabled, \.mg-field--locked\)[^{]*\{[^}]*border: 1px dashed var\(--b1-campo-travado-borda\) !important;/);
  });
  it(".is-invalid com borda e anel vermelhos", () => {
    expect(blocoRegras).toMatch(/\.mg-field\.is-invalid:not\(\.mg-field--switch\)[^{]*\{[^}]*border-color: var\(--b1-campo-erro\) !important;[^}]*box-shadow: var\(--b1-campo-erro-anel\) !important;/);
  });
  it(".mg-act-cancelar branco", () => {
    expect(blocoRegras).toMatch(/\.mg-act-cancelar\.tb-btn[^{]*\{/);
    expect(blocoRegras).toMatch(/background: var\(--b1-btn-cancelar-bg\) !important;/);
  });
  it(".mg-act-salvar verde com brilho suave", () => {
    expect(blocoRegras).toMatch(/\.mg-act-salvar\.tb-btn[^{]*:not\(:disabled\)[^{]*\{/);
    expect(blocoRegras).toMatch(/box-shadow: var\(--b1-btn-salvar-sombra\) !important;/);
  });
  it(".mk-mhdr__round--salvar e .mk-ll-dlg__redondo--salvar (✓ do celular e da janela) com check branco", () => {
    expect(blocoRegras).toMatch(/\.mk-mhdr__round--salvar/);
    expect(blocoRegras).toMatch(/\.mk-ll-dlg__redondo--salvar/);
    expect(blocoRegras).toMatch(/stroke: var\(--b1-btn-salvar-cor\) !important;/);
  });
  it("rótulo em verde ao focar", () => {
    expect(blocoRegras).toMatch(/\.mg-field:focus-within[^{]*\.mg-field__label[^{]*\{[^}]*color: var\(--b1-rotulo-cor-foco\) !important;/);
  });
});

describe("(c) o bloco é só visual", () => {
  it.each(["height", "min-height", "padding", "margin", "gap", "display", "width"])(
    "não define %s",
    (prop) => {
      const re = new RegExp(`(^|[\\s;{])${prop}\\s*:`, "m");
      expect(re.test(blocoRegras)).toBe(false);
    },
  );
});
