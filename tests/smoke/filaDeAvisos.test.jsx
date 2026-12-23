/** Pedidos de confirmação: um por vez, e o segundo da fila também é perguntado; Esc é o Cancelar. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import MaikeAvisosHost from "@/components/common/MaikeAvisosHost";
import { confirmar } from "@/lib/maikeConfirmar";

afterEach(cleanup);

const pedir = (/** @type {string[]} */ ...titulos) => {
  const respostas = titulos.map(() => vi.fn());
  act(() => titulos.forEach((titulo, i) => void confirmar({ titulo, descricao: titulo.toLowerCase() }).then(respostas[i])));
  return respostas;
};
const tocar = (/** @type {string} */ nome) => act(async () => { fireEvent.click(screen.getByRole("button", { name: nome })); });

describe("fila de avisos", () => {
  it("confirmar o primeiro não some com o segundo", async () => {
    render(<MaikeAvisosHost />);
    const [um, dois] = pedir("UM", "DOIS");
    await tocar("Confirmar");
    expect(um).toHaveBeenCalledWith(true);
    expect(screen.getAllByText("DOIS").length).toBeGreaterThan(0);
    expect(dois).not.toHaveBeenCalled();
    await tocar("Cancelar");
    expect(dois).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("Esc cancela o pedido e não chega na tela de baixo", async () => {
    const deBaixo = vi.fn();
    window.addEventListener("keydown", deBaixo);
    render(<MaikeAvisosHost />);
    const [um] = pedir("UM");
    await act(async () => { fireEvent.keyDown(screen.getByRole("button", { name: "Confirmar" }), { key: "Escape" }); });
    window.removeEventListener("keydown", deBaixo);
    expect(um).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(deBaixo).not.toHaveBeenCalled();
  });
});
