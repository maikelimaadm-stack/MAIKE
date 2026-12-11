/**
 * D-PROD-565 — visual: voltar só com ícone, "Lançar etapa" em tela cheia e lançamentos em tela cheia no celular.
 *   V1: BotaoVoltar mostra só a seta (sem texto visível), com o nome "Voltar" para leitor de tela e toque.
 *   V2: as janelas que tinham "Voltar" escrito usam o BotaoVoltar.
 *   V3: o Planejamento lança a etapa pela tela cheia de "Lançar atividade" (não mais o diálogo antigo).
 *   V4: o painel do lançamento só existe no desktop; no celular/tablet, o lançamento é tela cheia.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import BotaoVoltar from "@/components/common/BotaoVoltar";

const ler = (p) => readFileSync(resolve(process.cwd(), p), "utf8");
afterEach(cleanup);

describe("V1: BotaoVoltar", () => {
  it("só ícone, com nome acessível e clique", () => {
    const onClick = vi.fn();
    render(<BotaoVoltar onClick={onClick} testId="v" />);
    const b = screen.getByTestId("v");
    expect(b.textContent.trim()).toBe("");
    expect(b.getAttribute("aria-label")).toBe("Voltar");
    expect(b.className).toContain("mk-voltar-icone");
    expect(b.querySelector("svg")).toBeTruthy();
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("V2: janelas sem 'Voltar' escrito", () => {
  const arquivos = [
    "src/components/estoque/JanelaSaidaEstoque.jsx",
    "src/components/estoque/JanelaAjusteEstoque.jsx",
    "src/components/estoque/JanelaEntradaEstoque.jsx",
  ];
  it.each(arquivos)("%s usa o BotaoVoltar", (arq) => {
    const fonte = ler(arq);
    expect(fonte).toContain("<BotaoVoltar");
    expect(fonte).not.toMatch(/>\s*Voltar\s*</);
  });
});

describe("V3: Lançar etapa em tela cheia", () => {
  it("o Planejamento abre LancarEtapaNaTela", () => {
    const pagina = ler("src/pages/ProcessosArea.jsx");
    expect(pagina).toContain("<LancarEtapaNaTela");
    expect(pagina).not.toContain("<DialogoLancarEtapa");
  });
});

describe("V4: painel só no desktop", () => {
  it("o lançamento só é painel com popup (desktop)", () => {
    expect(ler("src/components/lotes/LancamentoLoteUi.jsx")).toContain("const painel = popup && !somenteLeitura");
  });
});
