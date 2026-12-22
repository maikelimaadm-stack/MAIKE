/**
 * D-PROD-710 — o foco atrasado de uma lista já fechada não fecha a lista aberta em seguida.
 *
 * O campo marca o foco para o próximo quadro ao abrir. Escolhendo antes desse quadro e abrindo outro campo, o foco
 * voltava para o primeiro e a segunda lista fechava sozinha (era a falha que ia e voltava em `entradaAnimaisEtapa2`).
 */
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import AutocompleteGenerico from "@/components/financeiro/AutocompleteGenerico";

/** Os quadros ficam na fila até o teste soltar. @type {Map<number, (t: number) => void>} */
const quadros = new Map();
const soltarQuadros = () => {
  const fila = [...quadros.values()];
  quadros.clear();
  for (const fn of fila) fn(0);
};

beforeEach(() => {
  quadros.clear();
  let n = 0;
  vi.stubGlobal("requestAnimationFrame", (/** @type {(t: number) => void} */ fn) => { quadros.set(++n, fn); return n; });
  vi.stubGlobal("cancelAnimationFrame", (/** @type {number} */ id) => { quadros.delete(id); });
});
afterEach(cleanup);

function DoisCampos() {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  return (
    <>
      <AutocompleteGenerico items={[{ id: "1", nome: "SETOR 1" }]} value={a} onChange={setA} displayField="nome" searchFields={["nome"]} placeholder="BUSCAR SETOR..." />
      <AutocompleteGenerico items={[{ id: "2", nome: "PASTO 4" }]} value={b} onChange={setB} displayField="nome" searchFields={["nome"]} placeholder="BUSCAR ÁREA..." />
    </>
  );
}

it("escolher num campo e abrir outro em seguida mantém a segunda lista aberta", async () => {
  render(<DoisCampos />);
  await act(async () => fireEvent.click(screen.getByPlaceholderText("BUSCAR SETOR...")));
  await act(async () => fireEvent.click(screen.getByRole("option", { name: "SETOR 1" })));
  // No navegador, tocar no campo já põe o foco nele.
  await act(async () => { screen.getByPlaceholderText("BUSCAR ÁREA...").focus(); fireEvent.click(screen.getByPlaceholderText("BUSCAR ÁREA...")); });
  await act(async () => soltarQuadros());
  expect(screen.getByRole("option", { name: "PASTO 4" })).toBeTruthy();
});
