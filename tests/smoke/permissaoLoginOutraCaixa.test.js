/** Permissão antiga gravada com o login em outra caixa: a tela acha a mesma linha que o servidor usa (E-12). */
import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ criar: vi.fn(), atualizar: vi.fn(), apagar: vi.fn() }));
vi.mock("@/apis/session", async (orig) => ({
  ...(await orig()),
  createPermissao: (...a) => h.criar(...a),
  updatePermissao: (...a) => h.atualizar(...a),
  deletePermissao: (...a) => h.apagar(...a),
}));
import { permissaoDoUsuario, permissaoEfetiva, removerPermissao, salvarPermissao } from "@/services/sessionService";

const antiga = { id: "p1", user_email: " Carlos", modulos_permitidos: ["estoque"], permissoes_telas: [], is_admin: false };
const nova = { id: "p2", user_email: "carlos", modulos_permitidos: ["mapa"], permissoes_telas: [], is_admin: false };

beforeEach(() => Object.values(h).forEach((f) => f.mockReset()));

describe("login da permissão em outra caixa", () => {
  it("acha a linha antiga; a exata tem prioridade; outra pessoa não entra", () => {
    expect(permissaoDoUsuario([antiga], "carlos")?.id).toBe("p1");
    expect(permissaoDoUsuario([antiga, nova], "carlos")?.id).toBe("p2");
    expect(permissaoDoUsuario([antiga], "carlo")).toBeNull();
    expect(permissaoDoUsuario([{ id: "x" }], undefined)).toBeNull();
  });

  it("a sessão usa a linha antiga, como o servidor, e nunca a de outra pessoa", () => {
    expect(permissaoEfetiva({ login: "carlos" }, antiga)?.modulos_permitidos).toEqual(["estoque"]);
    expect(permissaoEfetiva({ login: "ana" }, antiga)).toBeNull();
  });

  it("salvar atualiza a linha antiga em vez de criar outra", async () => {
    await salvarPermissao({ dados: { user_email: "carlos" }, permissoes: [antiga], usuarios: [], userNome: "CARLOS" });
    expect(h.criar).not.toHaveBeenCalled();
    expect(h.atualizar).toHaveBeenCalledWith("p1", expect.objectContaining({ user_email: "carlos" }));
  });

  it("remover tira todas as linhas do login, e a antiga não volta a valer", async () => {
    await removerPermissao({ userEmail: "carlos", permissoes: [antiga, nova], emailDoUsuarioAtual: "adm" });
    expect(h.apagar.mock.calls.map(([id]) => id).sort()).toEqual(["p1", "p2"]);
  });

  it("ninguém remove a própria permissão, nem com outra caixa", async () => {
    await expect(removerPermissao({ userEmail: "Carlos", permissoes: [antiga], emailDoUsuarioAtual: "carlos" })).rejects.toThrow();
    expect(h.apagar).not.toHaveBeenCalled();
  });
});
