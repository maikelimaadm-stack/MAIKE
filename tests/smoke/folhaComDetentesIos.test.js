import { describe, it, expect } from "vitest";
import { escolherDetente } from "@/lib/nativo/useFolhaComDetentesIos";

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
