import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import SecaoRecolhivel from "@/components/nativo/SecaoRecolhivel";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("SecaoRecolhivel", () => {
  it("abre e fecha com aria-expanded e mostra a contagem", () => {
    render(<SecaoRecolhivel titulo="Animais" contagem={3}><p>conteúdo</p></SecaoRecolhivel>);
    const cab = screen.getByRole("button", { name: /Animais/ });
    expect(cab.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("3")).toBeTruthy();
    fireEvent.click(cab);
    expect(cab.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(cab);
    expect(cab.getAttribute("aria-expanded")).toBe("true");
  });

  it("estado inicial configurável", () => {
    render(<SecaoRecolhivel titulo="Extras" aberta={false}>x</SecaoRecolhivel>);
    expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("false");
  });

  it("lembra o estado por chave", () => {
    const { unmount } = render(<SecaoRecolhivel titulo="Dados" chave="t1" aberta={false}>x</SecaoRecolhivel>);
    fireEvent.click(screen.getByRole("button"));
    unmount();
    render(<SecaoRecolhivel titulo="Dados" chave="t1" aberta={false}>x</SecaoRecolhivel>);
    expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("true");
  });
});
