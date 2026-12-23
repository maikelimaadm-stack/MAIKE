/** Configurações → Ícones: o que se digita enquanto a imagem sobe não se perde; leitura que falha não vira lista vazia. */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ listar: vi.fn(), enviar: vi.fn() }));
vi.mock("@/services/configuracaoIconeService", async (orig) => ({ .../** @type {any} */ (await orig()), listarIconesAtivos: () => h.listar() }));
vi.mock("@/services/arquivoService", async (orig) => ({ .../** @type {any} */ (await orig()), enviarArquivo: (...a) => h.enviar(...a) }));
vi.mock("@/hooks/useEmpresaSelecionadaId", async (orig) => ({ .../** @type {any} */ (await orig()), useEmpresaSelecionadaId: () => "emp-1" }));

import GerenciadorIcones from "@/components/configuracoes/GerenciadorIcones";

const montar = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><GerenciadorIcones /></QueryClientProvider>);

beforeEach(() => {
  h.listar.mockReset().mockResolvedValue([{ id: "i1", tipo_entidade: "Ponto", categoria: "COCHO", icone_url: "/a.png", descricao: "velha" }]);
  h.enviar.mockReset();
});
afterEach(cleanup);

describe("Gerenciador de ícones", () => {
  it("a descrição digitada enquanto a imagem sobe continua no formulário", async () => {
    let subir = (/** @type {string} */ _url) => {};
    h.enviar.mockImplementation(() => new Promise((r) => { subir = r; }));
    montar();
    fireEvent.click(await screen.findByRole("button", { name: /^Editar ícone/ }));
    const arquivo = new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "a.svg", { type: "image/svg+xml" });
    for (const campo of [0, 1]) {
      await act(async () => {
        fireEvent.change(document.querySelectorAll('input[type="file"]')[campo], { target: { files: [arquivo] } });
      });
      await waitFor(() => expect(h.enviar).toHaveBeenCalledTimes(campo + 1));
      const texto = `digitada ${campo}`;
      fireEvent.change(screen.getByDisplayValue(campo ? "digitada 0" : "velha"), { target: { value: texto } });
      await act(async () => subir(`/nova-${campo}.svg`));
      expect(screen.getByDisplayValue(texto)).toBeTruthy();
    }
  });

  it("leitura que falha diz que não leu e tenta de novo; nunca 'Nenhum ícone cadastrado'", async () => {
    h.listar.mockReset().mockRejectedValueOnce(new Error("rede")).mockResolvedValue([{ id: "i1", tipo_entidade: "Ponto", categoria: "COCHO", descricao: "velha" }]);
    montar();
    expect(await screen.findByText(/^Não foi possível carregar os ícones/)).toBeTruthy();
    expect(screen.queryByText("Nenhum ícone cadastrado")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("velha")).toBeTruthy();
    expect(screen.queryByText(/^Não foi possível carregar os ícones/)).toBeNull();
  });
});
