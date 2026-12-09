/**
 * MAPLIBRE-EDITOR-PONTOS-FINALIZACAO-02 (D-PROD-67) — o formulário de área informa
 * a cor escolhida (a pintura do desenho antigo do cadastro saiu com ele).
 */
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const quad = [{ lat: 0, lng: 0 }, { lat: 0, lng: 0.01 }, { lat: -0.01, lng: 0.01 }, { lat: -0.01, lng: 0 }];

describe("D-PROD-67 — FormularioArea informa a cor escolhida", () => {
  it("chama onCorChange com a cor inicial (sem cor salva = padrão do formulário)", async () => {
    vi.resetModules();
    vi.doMock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
    const { default: FormularioArea } = await import("@/components/mapa/FormularioArea");
    const onCorChange = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
    render(
      <QueryClientProvider client={qc}>
        <FormularioArea coordenadas={quad} onSave={() => {}} onCancel={() => {}} item={{ id: "a", nome: "X", coordenadas: { coords: [], cor: "#92ca25" } }} onCorChange={onCorChange} />
      </QueryClientProvider>
    );
    expect(onCorChange).toHaveBeenCalledWith("#92ca25");
    vi.doUnmock("@/hooks/useEmpresaSelecionadaId");
  });
});
