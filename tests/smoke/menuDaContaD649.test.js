/**
 * D-PROD-649 — o menu da conta descrito uma vez só (Sistema, etapa 2).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { acaoDaEscolha, menuDaContaNoComputador, montarMenuDaConta, rotuloDaVersao } from "@/lib/conta/menuDaConta";

const base = {
  nome: "Smoke Teste",
  email: "smoke@fazenda",
  empresas: [{ id: "e1", nome: "Retiro" }, { id: "e2", nome: "Fazenda Boa Vista" }],
  empresaSelecionada: "e1",
  empresaNome: "Retiro",
  naoEnviados: 0,
  temaPreferencia: "sistema",
};

describe("D-PROD-649 descritor do menu da conta", () => {
  it("grupos na ordem: perfil, Configurações, empresa, Sistema, Ajuda, Sair", () => {
    expect(montarMenuDaConta(base).map((g) => g.id)).toEqual(["grupo-perfil", "grupo-configuracoes", "grupo-empresa", "grupo-sistema", "grupo-ajuda", "grupo-sair"]);
  });

  it("sem empresa, sem o grupo da empresa", () => {
    expect(montarMenuDaConta({ ...base, empresas: [] }).map((g) => g.id)).not.toContain("grupo-empresa");
  });

  it("perfil com inicial e e-mail; empresa com ✓ na atual; tema com o rótulo da escolha", () => {
    const [perfil, , empresa, sistema] = montarMenuDaConta(base);
    expect(perfil.filhos?.[0]).toMatchObject({ id: "minha-conta", titulo: "Smoke Teste", avatar: "S", email: "smoke@fazenda" });
    expect(perfil.filhos).toHaveLength(1);
    expect(empresa.filhos?.[0].suspenso).toMatchObject({ tipo: "marcar", marcado: "empresa:e1" });
    const tema = sistema.filhos?.find((f) => f.id === "tema");
    expect(tema?.valor).toBe("Sistema");
    expect(tema?.suspenso?.opcoes.map((o) => o.rotulo)).toEqual(["Sistema", "Claro", "Escuro"]);
  });

  it("a sincronização mostra quantos aguardam envio", () => {
    const sistema = montarMenuDaConta({ ...base, naoEnviados: 3 })[3];
    expect(sistema.filhos?.find((f) => f.id === "sincronizacao")?.valor).toBe("3 aguardando envio");
  });

  it("nenhum item de Configurações Gerais ou de exclusão no menu (ficam no módulo e na Minha conta)", () => {
    const ids = montarMenuDaConta(base).flatMap((g) => (g.filhos ?? []).map((f) => f.id));
    expect(ids).not.toContain("configuracoes");
    expect(ids.some((id) => id.includes("excluir"))).toBe(false);
  });

  it("D-PROD-729: no computador só o que é da pessoa; a empresa se troca no topo", () => {
    const ids = menuDaContaNoComputador(montarMenuDaConta({ ...base, naoEnviados: 3 })).flatMap((g) => (g.filhos ?? []).map((f) => f.id));
    expect(ids).toEqual(["minha-conta", "central-de-configuracoes", "ajuda-e-suporte", "sair"]);
    expect(readFileSync("src/Layout.jsx", "utf8")).toContain("<SeletorDeEmpresa");
  });

  it("cada escolha tem uma ação", () => {
    expect(acaoDaEscolha("minha-conta")).toEqual({ tipo: "minha-conta" });
    expect(acaoDaEscolha("central-de-configuracoes")).toEqual({ tipo: "configuracoes" });
    expect(acaoDaEscolha("ajuda-e-suporte")).toEqual({ tipo: "configuracoes", valor: "ajuda" });
    expect(acaoDaEscolha("tema:escuro")).toEqual({ tipo: "tema", valor: "escuro" });
    expect(acaoDaEscolha("empresa:e2")).toEqual({ tipo: "empresa", valor: "e2" });
    expect(acaoDaEscolha("legal:termos")).toEqual({ tipo: "pagina", valor: "termos" });
    expect(acaoDaEscolha("outra")).toEqual({ tipo: "nada" });
  });

  it("versão: no app com o pacote; no site só o pacote; sem nada, null", () => {
    expect(rotuloDaVersao({ apk: "1.0.10", pacote: "abcdef123456" })).toBe("Versão 1.0.10 · abcdef1");
    expect(rotuloDaVersao({ apk: null, pacote: "abcdef123456" })).toBe("Versão abcdef1");
    expect(rotuloDaVersao(null)).toBeNull();
  });

  it("celular e computador saem do mesmo descritor (R14)", () => {
    const layout = readFileSync("src/Layout.jsx", "utf8");
    expect(layout).toContain("const itensDaConta = montarMenuDaConta(");
    expect(layout).toMatch(/<MenuDaContaSuspenso\s+grupos=\{menuDaContaNoComputador\(itensDaConta\)\}/);
    expect(layout).toMatch(/itens=\{itensDaConta\}/);
  });
});
