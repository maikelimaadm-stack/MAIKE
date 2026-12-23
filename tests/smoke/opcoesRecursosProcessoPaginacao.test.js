/**
 * ATIVIDADES-E2 — as listas de máquinas, implementos e funcionários da janela Lançar trazem todas as páginas:
 * a janela só filtra o que chegou, então parar na primeira página esconderia o que vem depois da centésima.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { opcoesRecursos, opcoesProdutos, opcoesLocais } = vi.hoisted(() => ({ opcoesRecursos: vi.fn(), opcoesProdutos: vi.fn(), opcoesLocais: vi.fn() }));
vi.mock("@/apis/tarefas/processoAreaNativePort.js", () => ({ processoAreaPort: { opcoesRecursos, opcoesProdutos, opcoesLocais } }));

import { listarOpcoesLocaisProcesso, listarOpcoesProdutosProcesso, listarOpcoesRecursosProcesso } from "@/apis/tarefas/tarefasApi.js";
import { todasAsPaginas } from "@/lib/todasAsPaginas";

const pagina = (prefixo, n, proximo = null) => ({
  itens: Array.from({ length: n }, (_, i) => ({ id: `${prefixo}${i}`, nome: `${prefixo}${i}` })),
  has_more: Boolean(proximo),
  next_cursor: proximo,
});

describe("ATIVIDADES-E2 — opções de recursos paginadas", () => {
  beforeEach(() => opcoesRecursos.mockReset());

  it("segue o cursor até a última página e junta tudo, na ordem", async () => {
    opcoesRecursos
      .mockResolvedValueOnce(pagina("a", 100, "c1"))
      .mockResolvedValueOnce(pagina("b", 100, "c2"))
      .mockResolvedValueOnce(pagina("c", 7));
    const itens = await listarOpcoesRecursosProcesso("funcionarios", "emp-1");
    expect(itens).toHaveLength(207);
    expect(itens[0].id).toBe("a0");
    expect(itens[206].id).toBe("c6");
    expect(opcoesRecursos.mock.calls).toEqual([
      ["funcionarios", "emp-1", null],
      ["funcionarios", "emp-1", "c1"],
      ["funcionarios", "emp-1", "c2"],
    ]);
  });

  it("uma página só: uma chamada", async () => {
    opcoesRecursos.mockResolvedValueOnce(pagina("m", 3));
    expect(await listarOpcoesRecursosProcesso("maquinas", "emp-1")).toHaveLength(3);
    expect(opcoesRecursos).toHaveBeenCalledTimes(1);
  });

  it("para em 20 páginas mesmo se o servidor sempre disser que há mais", async () => {
    opcoesRecursos.mockImplementation(async (_l, _e, cursor) => pagina(`p${cursor || 0}-`, 1, `${Number(cursor || 0) + 1}`));
    expect(await listarOpcoesRecursosProcesso("implementos", "emp-1")).toHaveLength(20);
    expect(opcoesRecursos).toHaveBeenCalledTimes(20);
  });

  it("produtos e depósitos também: o que vem depois do centésimo aparece e pode ser pesquisado", async () => {
    opcoesProdutos.mockResolvedValueOnce(pagina("p", 100, "c1")).mockResolvedValueOnce(pagina("q", 30));
    expect((await listarOpcoesProdutosProcesso("emp-1")).at(-1).id).toBe("q29");
    expect(opcoesProdutos.mock.calls).toEqual([["emp-1", null], ["emp-1", "c1"]]);
    opcoesLocais.mockResolvedValueOnce(pagina("d", 100, "c1")).mockResolvedValueOnce(pagina("e", 1));
    expect(await listarOpcoesLocaisProcesso()).toHaveLength(101);
    expect(opcoesLocais.mock.calls).toEqual([[null], ["c1"]]);
  });

  it("a página em `items` (oficinas, saldo) também é seguida; o cursor repetido encerra", async () => {
    const buscar = vi.fn(async (cursor) => ({ items: [{ id: cursor ?? "1" }], has_more: true, next_cursor: "c1" }));
    expect(await todasAsPaginas(buscar)).toEqual([{ id: "1" }, { id: "c1" }]);
  });
});
