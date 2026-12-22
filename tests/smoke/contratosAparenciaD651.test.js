/**
 * D-PROD-651 — contratos de aparência no <html> e cor da barra seguindo o tema (Sistema, etapa 4).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import {
  CHAVE_APARENCIA,
  aplicarContratos,
  lerPreferenciasDeAparencia,
  resolverContratos,
  salvarPreferenciaDeAparencia,
} from "@/lib/preferencias/contratos";
import { aplicarTema } from "@/lib/tema";

describe("D-PROD-651 contratos de aparência", () => {
  beforeEach(() => localStorage.clear());

  it("padrões: densidade e tamanho padrão, contraste e movimento seguindo o sistema", () => {
    expect(lerPreferenciasDeAparencia()).toEqual({ densidade: "padrao", tamanhoTexto: "padrao", contraste: "sistema", movimento: "sistema" });
  });

  it("valor desconhecido guardado é ignorado", () => {
    localStorage.setItem(CHAVE_APARENCIA, JSON.stringify({ densidade: "gigante", contraste: "alto" }));
    expect(lerPreferenciasDeAparencia()).toMatchObject({ densidade: "padrao", contraste: "alto" });
    localStorage.setItem(CHAVE_APARENCIA, "{quebrado");
    expect(lerPreferenciasDeAparencia().densidade).toBe("padrao");
  });

  it("'sistema' resolve pelo aparelho; escolha manual vence", () => {
    const base = lerPreferenciasDeAparencia();
    expect(resolverContratos(base, { contrasteAlto: true, menosMovimento: true, online: false, largura: 390 })).toEqual({
      "data-densidade-app": "padrao",
      "data-tamanho-texto": "padrao",
      "data-contraste": "alto",
      "data-movimento": "reduzido",
      "data-conexao": "offline",
      "data-faixa": "celular",
    });
    expect(resolverContratos({ ...base, contraste: "padrao", movimento: "normal" }, { contrasteAlto: true, menosMovimento: true, online: true })).toMatchObject({
      "data-contraste": "padrao",
      "data-movimento": "normal",
      "data-conexao": "online",
    });
  });

  it("aplica no <html> e salvar reaplica; salvar valor inválido não muda nada", () => {
    aplicarContratos();
    expect(document.documentElement.getAttribute("data-densidade-app")).toBe("padrao");
    salvarPreferenciaDeAparencia("densidade", "compacta");
    expect(document.documentElement.getAttribute("data-densidade-app")).toBe("compacta");
    salvarPreferenciaDeAparencia("densidade", "enorme");
    expect(document.documentElement.getAttribute("data-densidade-app")).toBe("compacta");
  });

  it("a cor da barra segue o fundo do tema quando o token está resolvido", () => {
    const meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute("content", "#0f9d58");
    document.head.append(meta);
    document.documentElement.style.setProperty("--ds-bg", "#000000");
    aplicarTema("escuro");
    expect(meta.getAttribute("content")).toBe("#000000");
    document.documentElement.style.removeProperty("--ds-bg");
    meta.remove();
  });

  it("ligado na abertura do app e sem CSS novo", () => {
    expect(readFileSync("src/main.jsx", "utf8")).toContain("iniciarContratos()");
    expect(readFileSync("src/lib/preferencias/contratos.js", "utf8")).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });
});
