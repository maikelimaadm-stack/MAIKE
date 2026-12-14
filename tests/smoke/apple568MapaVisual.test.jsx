/**
 * Revisão para a Apple — visual do Mapa (D-PROD-568, relatório 02-mapa, itens 7, 8, 10, 11, 12 e 14).
 *
 *  7. Com o editor aberto, a legenda das cores (classe real `.mk-map-legend`) e o "Nova tarefa" saem da frente.
 *  8. A importação de áreas e o local da tarefa têm uma saída visível ("Cancelar"), sem depender do ✕ da janela.
 * 10. As peças do editor dentro do mapa não somam a área segura de novo quando a barra de baixo já a cobre.
 * 11. Alvos de toque de 44 px: o botão da legenda e os campos da importação no celular.
 * 12. As confirmações do editor e da importação são as do sistema (`confirmar()`), não diálogos da web.
 * 14. Cores do editor e do "Nova tarefa" pelos tokens do tema (funciona no tema escuro).
 */
import React from "react";
import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/services/mapaService", () => ({ listarSetoresAtivos: async () => [] }));
vi.mock("@/services/mapaCacheService", () => ({ refreshMapaCacheEntry: async () => [] }));
vi.mock("@/components/mapa/importacaoAreas/PreviaImportacaoMapa", () => ({ default: () => null }));

const ler = (caminho) => readFileSync(caminho, "utf8");
const editorCss = ler("src/styles/editor-no-mapa.css");

describe("item 7 — legenda e Nova tarefa saem da frente do editor", () => {
  it("o seletor usa a classe real da legenda e esconde também o Nova tarefa", () => {
    expect(ler("src/components/mapa/MapaLegenda.jsx")).toMatch(/className="mk-map-legend /);
    expect(editorCss).not.toMatch(/\.mk-mapa-legenda\b/);
    const regra = editorCss.match(/\.mk-mapa--editando \.mk-mapa-dir,[^{]*\{[^}]*\}/)?.[0] ?? "";
    expect(regra).toMatch(/\.mk-mapa--editando \.mk-map-legend\b/);
    expect(regra).toMatch(/\.mk-mapa--editando \.mk-mapa-nova-tarefa\b/);
    expect(regra).toMatch(/display: none !important/);
  });
});

describe("item 10 — sem folga dobrada embaixo do editor", () => {
  it("coluna, barra e folha do editor usam --mk-area-baixo-livre (0 com a barra de baixo)", () => {
    const bloco = (sel) => editorCss.match(new RegExp(`\\n${sel.replace(/[.]/g, "\\.")} \\{[^}]*\\}`))?.[0] ?? "";
    expect(bloco(".mk-editor-mapa__coluna")).toMatch(/var\(--mk-area-baixo-livre, env\(safe-area-inset-bottom\)\)/);
    expect(bloco(".mk-editor-mapa__rodape")).toMatch(/var\(--mk-area-baixo-livre, env\(safe-area-inset-bottom\)\)/);
    expect(bloco(".mk-editor-mapa__folha")).toMatch(/var\(--mk-area-baixo-livre, env\(safe-area-inset-bottom\)\)/);
  });
});

describe("item 11 — alvos de toque de 44 px", () => {
  it("o botão de recolher a legenda tem 44 px", () => {
    expect(ler("src/styles/mk-mapa-superficie.css")).toMatch(/\.mk-map-legend > button \{ min-height: 44px; \}/);
  });
  it("campos e seletores da importação crescem para 44 px no celular", () => {
    // os <Button> já ganham 44 px pela família de botões do celular (ds-botoes-celular.css); campos e seletores, aqui
    for (const f of ["src/components/mapa/importacaoAreas/ImportarAreasDialog.jsx", "src/components/mapa/importacaoAreas/LinhaImportacao.jsx"]) {
      const fonte = ler(f);
      expect(fonte.match(/const selectClass =\s*"[^"]*"/)?.[0], f).toMatch(/max-md:h-11/);
      const campos = fonte.match(/<Input\b(?:(?!\/>)[\s\S])*?className=\{?[`"][^`"]*[`"]/g) ?? [];
      expect(campos.length, f).toBeGreaterThan(0);
      for (const c of campos) expect(c, f).toMatch(/max-md:h-11/);
    }
  });
});

describe("item 12 — confirmações do sistema", () => {
  it("editor e importação não usam mais os diálogos da web para confirmar", () => {
    const editor = ler("src/components/mapa/EditorNoMapa.jsx");
    const importacao = ler("src/components/mapa/importacaoAreas/ImportarAreasDialog.jsx");
    expect(editor).not.toMatch(/ConfirmDialog/);
    expect(editor).toMatch(/from "@\/lib\/maikeConfirmar"/);
    expect(importacao).not.toMatch(/alert-dialog|AlertDialog/);
    expect(importacao).toMatch(/from "@\/lib\/maikeConfirmar"/);
  });
});

describe("item 14 — cores pelos tokens", () => {
  it("o CSS do editor não tem cor literal em hexadecimal", () => {
    expect(editorCss.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });
  it("o Nova tarefa usa o verde e o texto sobre o verde do tema", () => {
    const regra = ler("src/styles/mapa-geral.css").match(/\n\.mk-mapa-nova-tarefa \{[^}]*\}/)?.[0] ?? "";
    expect(regra).toMatch(/background: var\(--ds-primario\);/);
    expect(regra).toMatch(/color: var\(--ds-primario-sobre\);/);
  });
});

describe("item 8 — saída visível", () => {
  it("a etapa 1 da importação tem Cancelar, que fecha a janela", async () => {
    const { default: ImportarAreasDialog } = await import("@/components/mapa/importacaoAreas/ImportarAreasDialog");
    const onOpenChange = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ImportarAreasDialog open onOpenChange={onOpenChange} />
      </QueryClientProvider>
    );
    const acoes = await screen.findByTestId("importacao-acoes-arquivo");
    fireEvent.click(acoes.querySelector("button"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
  it("o local da tarefa tem Cancelar visível", () => {
    expect(ler("src/components/mapa/TaskLocationPickerDialog.jsx")).toMatch(/onClick=\{\(\) => onOpenChange\(false\)\} data-testid="local-tarefa-cancelar"/);
  });
});
