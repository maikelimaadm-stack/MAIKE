/**
 * D-PROD-653 — Relatar um problema: e-mail revisado pela pessoa, diagnóstico de lista fechada.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { CAMPOS_DO_DIAGNOSTICO, diagnosticoDoAparelho, emailDoProblema, montarDiagnostico } from "@/lib/ajuda/relatarProblema";
import { categoriasVisiveis } from "@/lib/configuracoes/categorias";

describe("D-PROD-653 diagnóstico", () => {
  it("só os campos permitidos entram; qualquer outro é descartado", () => {
    const d = montarDiagnostico({ tela: "Lotes", token: "segredo", senha: "x", login: "ana", versao: "1.0.10" });
    expect(d.map((c) => c.id)).toEqual(["tela", "versao"]);
    expect(JSON.stringify(d)).not.toMatch(/segredo|ana/);
  });

  it("a lista fechada não tem campo sensível", () => {
    const ids = CAMPOS_DO_DIAGNOSTICO.map((c) => c.id);
    for (const proibido of ["token", "senha", "cookie", "login", "email", "localizacao", "latitude", "cliente_id"]) {
      expect(ids).not.toContain(proibido);
    }
  });

  it("corta texto longo e quebra de linha", () => {
    const [tela] = montarDiagnostico({ tela: "a\nb" + "x".repeat(300) });
    expect(tela.valor).not.toContain("\n");
    expect(tela.valor.length).toBeLessThanOrEqual(120);
  });

  it("lê do aparelho tela, fila e conexão", () => {
    const d = diagnosticoDoAparelho({ tela: "Estoque", modulo: "gestao-rural", versao: "Versão abc", naoEnviados: 3, agora: new Date("2026-12-21T12:00:00Z") });
    expect(Object.fromEntries(d.map((c) => [c.id, c.valor]))).toMatchObject({ tela: "Estoque", fila: "3", dataHora: "2026-12-21T12:00:00.000Z" });
  });
});

describe("D-PROD-653 e-mail", () => {
  it("vai para o suporte, com assunto, descrição e o diagnóstico só se escolhido", () => {
    const com = decodeURIComponent(emailDoProblema({ titulo: "Lista não abre", descricao: "Toquei e nada", diagnostico: [{ rotulo: "Tela", valor: "Lotes" }] }));
    expect(com).toMatch(/^mailto:[^?]+@[^?]+\?subject=/);
    expect(com).toContain("Problema: Lista não abre");
    expect(com).toContain("- Tela: Lotes");
    const sem = decodeURIComponent(emailDoProblema({ titulo: "Lista não abre", descricao: "Toquei e nada" }));
    expect(sem).not.toContain("Diagnóstico");
  });

  it("na central, em Ajuda e suporte, para todos; nada vai sozinho (a pessoa envia pelo e-mail dela)", () => {
    const ajuda = categoriasVisiveis({ administrador: false, temaPreferencia: "sistema", naoEnviados: 0, versao: null }).find((c) => c.categoria.id === "ajuda");
    expect(ajuda?.linhas[0].id).toBe("relatar-problema");
    const tela = readFileSync("src/pages/Configuracoes.jsx", "utf8");
    expect(tela).toContain("window.location.href = endereco");
    expect(tela).not.toMatch(/fetch\(|enviarEmail|sendMail/);
  });
});
