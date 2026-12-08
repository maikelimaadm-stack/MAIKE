import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";
import { campoEmFoco, escolherDetente, telaDeCelular } from "@/components/common/folhaDetentes";

const base = { media: 400, max: 800, velocidade: 0, grande: false };

describe("escolherDetente", () => {
  it("fica na média perto dela", () => {
    expect(escolherDetente({ ...base, visivel: 400 })).toBe("media");
    expect(escolherDetente({ ...base, visivel: 330 })).toBe("media");
  });
  it("vai para a grande passando da metade entre média e grande", () => {
    expect(escolherDetente({ ...base, visivel: 650 })).toBe("grande");
  });
  it("arremesso para cima abre a grande", () => {
    expect(escolherDetente({ ...base, visivel: 400, velocidade: -0.8 })).toBe("grande");
  });
  it("arrastar para baixo além da média fecha", () => {
    expect(escolherDetente({ ...base, visivel: 250 })).toBe("fechar");
  });
  it("arremesso para baixo na média fecha; na grande desce para a média só se ainda alta", () => {
    expect(escolherDetente({ ...base, visivel: 380, velocidade: 0.9 })).toBe("fechar");
    expect(escolherDetente({ ...base, grande: true, visivel: 500, velocidade: 0.9 })).toBe("media");
  });
  it("da grande, soltar baixo (devagar) cai na média", () => {
    expect(escolherDetente({ ...base, grande: true, visivel: 290 })).toBe("media");
  });
});

describe("folha igual no app e no site (R14, D-PROD-461)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("o celular é decidido pela largura da tela, não pela plataforma", () => {
    const janela = (casa) => ({ matchMedia: vi.fn(() => ({ matches: casa })) });
    expect(telaDeCelular(janela(true))).toBe(true);
    expect(telaDeCelular(janela(false))).toBe(false);
    expect(telaDeCelular(null)).toBe(false);
  });

  it("campo focado dentro da folha conta como teclado aberto", () => {
    const folha = document.createElement("div");
    const campo = document.createElement("input");
    folha.appendChild(campo);
    document.body.appendChild(folha);
    expect(campoEmFoco(folha)).toBe(false);
    campo.focus();
    expect(campoEmFoco(folha)).toBe(true);
    folha.remove();
  });

  it("nem a folha nem o seu apoio perguntam pela plataforma", () => {
    for (const arquivo of ["src/components/common/folhaDetentes.js", "src/components/common/MobileSheet.jsx"]) {
      const texto = readFileSync(arquivo, "utf8");
      expect(texto).not.toMatch(/getPlatform|isNativePlatform|plataforma-ios|ehIos\(/);
    }
  });
});
