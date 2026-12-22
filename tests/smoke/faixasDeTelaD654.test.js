/**
 * D-PROD-654 — faixas de tela num lugar só e a casca sem sobreposição no tablet (Sistema, etapa 7).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { CONSULTAS_DE_TELA, faixaDaLargura } from "@/lib/tela/faixas";
import { resolverContratos, lerPreferenciasDeAparencia } from "@/lib/preferencias/contratos";

describe("D-PROD-654 faixas de tela", () => {
  it("celular até 767, tablet de 768 a 1023, computador a partir de 1024", () => {
    expect([320, 640, 767, 768, 820, 1023, 1024, 1920].map(faixaDaLargura)).toEqual([
      "celular", "celular", "celular", "tablet", "tablet", "tablet", "computador", "computador",
    ]);
  });

  it("as consultas batem com a régua do md da casca (768)", () => {
    expect(CONSULTAS_DE_TELA.celular).toBe("(max-width: 767px)");
    expect(CONSULTAS_DE_TELA.daCascaDeComputador).toBe("(min-width: 768px)");
    expect(CONSULTAS_DE_TELA.computador).toBe("(min-width: 1024px)");
  });

  it("o <html> recebe a faixa (contrato para o Design System)", () => {
    expect(resolverContratos(lerPreferenciasDeAparencia(), { largura: 820 })["data-faixa"]).toBe("tablet");
  });

  it("os Módulos do celular somem em 768 px como o resto da casca, e fecham ao passar para a casca de computador", () => {
    expect(readFileSync("src/components/navigation/MobileModulesView.jsx", "utf8")).toContain('className="mk-mods md:hidden"');
    const layout = readFileSync("src/Layout.jsx", "utf8");
    expect(layout).toContain("useMediaQuery(CONSULTAS_DE_TELA.daCascaDeComputador)");
    expect(layout).toMatch(/if \(cascaDeComputador\) setMobileMenuOpen\(false\)/);
    expect(layout).toMatch(/if \(!mobileBack \|\| cascaDeComputador\) return false;/);
  });
});
