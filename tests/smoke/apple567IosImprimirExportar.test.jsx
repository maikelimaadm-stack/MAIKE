/**
 * D-PROD-567 (itens 3 e 4 do relatório 01) — Imprimir e Exportar/Baixar CSV só no site: o WebView do aparelho
 * (iPhone e Android) não imprime nem baixa arquivo. A pergunta fica num lugar só (`podeImprimirEExportar`).
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

const estado = vi.hoisted(() => ({ app: false, menu: /** @type {any} */ (null) }));

vi.mock("@/config/runtimeConfig", async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  isAppNativo: () => estado.app,
}));
vi.mock("@/components/common/MenuDaTela", async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const { createElement } = await import("react");
  return {
    ...real,
    default: (/** @type {any} */ props) => {
      estado.menu = props.menu;
      return createElement(real.default, props);
    },
  };
});

import CadastroListaChrome from "@/components/cadastro/base1/CadastroListaChrome";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { MobileShellProvider } from "@/lib/mobileShellContext";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

beforeEach(() => {
  vi.stubGlobal("matchMedia", (/** @type {string} */ consulta) => ({
    matches: /max-width/.test(consulta),
    media: consulta,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  estado.app = false;
  estado.menu = null;
});

function titulosDoMenu() {
  render(
    <MobileShellProvider>
      <CadastroListaChrome
        {...BASE1_LISTA_INTEGRADA_VISUAL.chrome}
        selectedCount={0}
        viewMode="table"
        onViewModeChange={vi.fn()}
        recordModeAvailable
        onNew={vi.fn()}
        onExportCsv={vi.fn()}
        onPrint={vi.fn()}
        onConfigureColumns={vi.fn()}
        searchValue=""
        searchCommittedValue=""
        onSearchChange={vi.fn()}
        onSearchApply={vi.fn()}
      >
        <div>conteúdo</div>
      </CadastroListaChrome>
    </MobileShellProvider>,
  );
  return (estado.menu?.itens ?? []).flatMap((/** @type {any} */ s) => s.filhos ?? [s]).map((/** @type {any} */ i) => i.titulo);
}

describe("D-PROD-567 — Imprimir e Exportar CSV só no site", () => {
  it("IMP-01 a regra: site pode, app do aparelho não", () => {
    estado.app = false;
    expect(podeImprimirEExportar()).toBe(true);
    estado.app = true;
    expect(podeImprimirEExportar()).toBe(false);
  });

  it("IMP-02 menu da lista no site: Exportar (CSV) e Imprimir continuam", () => {
    estado.app = false;
    const titulos = titulosDoMenu();
    expect(titulos).toContain("Exportar (CSV)");
    expect(titulos).toContain("Imprimir");
  });

  it("IMP-03 menu da lista no app (iPhone e Android): sem Exportar (CSV) e sem Imprimir; o resto fica", () => {
    estado.app = true;
    const titulos = titulosDoMenu();
    expect(titulos).not.toContain("Exportar (CSV)");
    expect(titulos).not.toContain("Imprimir");
    expect(titulos).toContain("Configurar colunas");
  });

  it("IMP-04 todas as telas com impressão ou download perguntam pela mesma regra", () => {
    const telas = [
      "src/components/cadastro/base1/CadastroListaChrome.jsx",
      "src/components/cadastro/base1/CadastroBase1Screen.jsx",
      "src/components/cadastro/base1/ImpressaoCadastroBase1.jsx",
      "src/components/estoque/SaldoEstoque.jsx",
      "src/components/estoque/ImpressaoEstoqueAtual.jsx",
      "src/components/produtos/FichaProduto.jsx",
      "src/pages/Produtos.jsx",
      "src/pages/Permissoes.jsx",
      "src/pages/Bebedouros.jsx",
    ];
    for (const t of telas) expect(ler(t), t).toContain("podeImprimirEExportar()");
    const produtos = ler("src/pages/Produtos.jsx");
    // exportar todos, baixar modelo e a planilha de erros da importação
    expect(produtos.match(/hidden: !podeImprimirEExportar\(\)/g)?.length).toBe(2);
    // D-PROD-568: a janela dos erros é a do sistema (B1Janela), com o botão do motor (`<button className="tb-btn">`).
    expect(produtos).toMatch(/podeImprimirEExportar\(\) \? \(\s*<[Bb]utton[^]*?downloadErrosImportacao/);
    // a regra é a única pergunta pela plataforma (R14) e está na lista da paridade
    const lista = JSON.parse(ler("config/paridade-app-site.json")).permitidos.map((/** @type {any} */ i) => i.arquivo);
    expect(lista).toContain("src/lib/nativo/imprimirEExportar.js");
  });
});
