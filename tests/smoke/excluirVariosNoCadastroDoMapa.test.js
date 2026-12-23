/** Cadastro do Mapa: excluir vários dá UM aviso, com o total e os que ficaram (antes era um aviso por registro). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: avisos }));
const { excluirVarios } = await import("@/components/mapa/cadastro/excluirVarios");

const itens = ["A", "B", "C", "D", "E"].map((n) => ({ id: n.toLowerCase(), nome: `PASTO ${n}` }));
const chamar = (ids, recusados = []) => {
  const excluir = vi.fn(async (id) => { if (recusados.includes(id)) throw new Error("tem gado"); });
  return excluirVarios({ ids, itens, excluir, excluido: "Área excluída!", motivo: (e) => /** @type {Error} */ (e).message }).then(() => excluir);
};

beforeEach(() => { avisos.success.mockClear(); avisos.error.mockClear(); });

describe("excluirVarios", () => {
  it("um só: a frase de sempre", async () => {
    await chamar(["a"]);
    expect(avisos.success.mock.calls).toEqual([["Área excluída!"]]);
    await chamar(["a"], ["a"]);
    expect(avisos.error.mock.calls).toEqual([["tem gado"]]);
  });

  it("vários: um aviso com o total, e cada registro vai para quem exclui", async () => {
    const excluir = await chamar(["a", "b", "c"]);
    expect(avisos.success.mock.calls).toEqual([["3 registros excluídos!"]]);
    expect(excluir.mock.calls[1]).toEqual(["b", itens[1]]);
  });

  it("parte ficou: um aviso só, com quem ficou e por quê; a recusa não para os outros", async () => {
    const excluir = await chamar(["a", "b", "c"], ["b"]);
    expect(excluir).toHaveBeenCalledTimes(3);
    expect(avisos.success).not.toHaveBeenCalled();
    expect(avisos.error.mock.calls).toEqual([["2 de 3 excluídos. Não excluídos: PASTO B: tem gado"]]);
    avisos.error.mockClear();
    await chamar(["a", "b", "c", "d", "e"], ["a", "b", "c", "d", "e"]);
    expect(avisos.error.mock.calls).toEqual([["0 de 5 excluídos. Não excluídos: PASTO A: tem gado · PASTO B: tem gado · PASTO C: tem gado · e mais 2"]]);
  });
});
