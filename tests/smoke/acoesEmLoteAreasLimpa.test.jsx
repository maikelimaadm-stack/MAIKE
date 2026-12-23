/** Ações em lote das áreas: a janela abre limpa, sem o número (setor, cor) da vez anterior. */
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/services/mapaService", () => ({ atualizarArea: vi.fn(), renumerarAreas: vi.fn() }));
const { default: AcoesEmLoteAreas } = await import("@/components/mapa/cadastro/AcoesEmLoteAreas");
afterEach(cleanup);

it("reabrir volta ao número 1 e à cor inicial", () => {
  const props = { areas: [{ id: "a1", nome: "P1" }], setores: [{ id: "s1", nome: "NORTE" }], onFechar: () => {}, onAplicado: () => {} };
  const { rerender } = render(<AcoesEmLoteAreas {...props} acao="renumerar" />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "40" } });
  rerender(<AcoesEmLoteAreas {...props} acao={null} />);
  rerender(<AcoesEmLoteAreas {...props} acao="cor" />);
  const marcada = () => screen.getAllByRole("radio").findIndex((r) => r.getAttribute("aria-checked") === "true");
  const inicial = marcada();
  fireEvent.click(screen.getAllByRole("radio")[inicial === 0 ? 1 : 0]);
  expect(marcada()).not.toBe(inicial);
  rerender(<AcoesEmLoteAreas {...props} acao={null} />);
  rerender(<AcoesEmLoteAreas {...props} acao="cor" />);
  expect(marcada()).toBe(inicial);
  rerender(<AcoesEmLoteAreas {...props} acao="renumerar" />);
  expect(/** @type {HTMLInputElement} */ (screen.getByRole("textbox")).value).toBe("1");
});
