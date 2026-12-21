/**
 * D-PROD-647 — troca de empresa (fazenda) segura e uma porta só para a empresa ativa.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  avisoDeTrocaEmOutraAba,
  esquecerLeiturasDaEmpresa,
  planoDaTrocaDeEmpresa,
} from "@/lib/empresa/trocarEmpresa";
import {
  CHAVE_EMPRESA_SELECIONADA,
  lerEmpresaSelecionadaIdArmazenada,
  persistirEmpresaSelecionada,
} from "@/lib/empresa/empresaSelecionada";

const arquivos = (dir) =>
  readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
  });

describe("D-PROD-647 plano da troca de empresa", () => {
  it("sem registro aberto e sem fila: troca direto, sem pergunta nem aviso", () => {
    expect(planoDaTrocaDeEmpresa({ registroAberto: false, registroEmEdicao: false, naoEnviados: 0 })).toEqual({
      confirmar: null,
      fecharRegistro: false,
      aviso: null,
    });
  });

  it("registro só aberto: fecha sem perguntar", () => {
    const plano = planoDaTrocaDeEmpresa({ registroAberto: true, registroEmEdicao: false, naoEnviados: 0 });
    expect(plano.confirmar).toBeNull();
    expect(plano.fecharRegistro).toBe(true);
  });

  it("registro em edição: pergunta antes de descartar e fecha", () => {
    const plano = planoDaTrocaDeEmpresa({ registroAberto: true, registroEmEdicao: true, naoEnviados: 0 });
    expect(plano.confirmar?.textoConfirmar).toBe("Trocar e descartar");
    expect(plano.confirmar?.perigo).toBe(true);
    expect(plano.fecharRegistro).toBe(true);
  });

  it("fila com registros: avisa que seguem para a empresa em que foram feitos", () => {
    expect(planoDaTrocaDeEmpresa({ registroAberto: false, registroEmEdicao: false, naoEnviados: 1 }).aviso).toBe(
      "1 registro aguarda envio e segue para a empresa em que foi feito.",
    );
    expect(planoDaTrocaDeEmpresa({ registroAberto: false, registroEmEdicao: false, naoEnviados: 3 }).aviso).toBe(
      "3 registros aguardam envio e seguem para a empresa em que foram feitos.",
    );
  });
});

describe("D-PROD-647 leituras da empresa anterior", () => {
  it("remove só leituras paradas que citam a empresa anterior (também dentro de filtros)", () => {
    const removeQueries = vi.fn();
    esquecerLeiturasDaEmpresa({ removeQueries }, "emp-a");
    expect(removeQueries).toHaveBeenCalledTimes(1);
    const { type, predicate } = removeQueries.mock.calls[0][0];
    expect(type).toBe("inactive");
    expect(predicate({ queryKey: ["lotes", "emp-a"] })).toBe(true);
    expect(predicate({ queryKey: ["lotes", { empresa_id: "emp-a", ativo: true }] })).toBe(true);
    expect(predicate({ queryKey: ["lotes", "emp-b"] })).toBe(false);
    expect(predicate({ queryKey: ["empresas"] })).toBe(false);
  });

  it("sem empresa anterior não remove nada", () => {
    const removeQueries = vi.fn();
    esquecerLeiturasDaEmpresa({ removeQueries }, null);
    expect(removeQueries).not.toHaveBeenCalled();
  });
});

describe("D-PROD-647 troca feita em outra aba", () => {
  it("avisa só quando a empresa ativa muda de uma para outra", () => {
    expect(avisoDeTrocaEmOutraAba({ key: CHAVE_EMPRESA_SELECIONADA, oldValue: "a", newValue: "b" })).toMatch(/outra aba/);
    expect(avisoDeTrocaEmOutraAba({ key: CHAVE_EMPRESA_SELECIONADA, oldValue: "a", newValue: "a" })).toBeNull();
    expect(avisoDeTrocaEmOutraAba({ key: CHAVE_EMPRESA_SELECIONADA, oldValue: null, newValue: "a" })).toBeNull();
    expect(avisoDeTrocaEmOutraAba({ key: "mk-tema", oldValue: "a", newValue: "b" })).toBeNull();
  });
});

describe("D-PROD-647 uma porta só para a empresa ativa", () => {
  beforeEach(() => localStorage.clear());

  it("a leitura confere a organização que gravou", () => {
    persistirEmpresaSelecionada("emp-1", "cli-1");
    expect(lerEmpresaSelecionadaIdArmazenada("cli-1")).toBe("emp-1");
    expect(lerEmpresaSelecionadaIdArmazenada("cli-2")).toBeNull();
  });

  it("nenhum arquivo de src lê a chave direto do aparelho", () => {
    const leituras = arquivos("src")
      .filter((f) => /\.(js|jsx)$/.test(f) && !f.endsWith(join("lib", "empresa", "empresaSelecionada.js")))
      .filter((f) => /getItem\(\s*["']empresa_selecionada_id["']/.test(readFileSync(f, "utf8")));
    expect(leituras).toEqual([]);
  });

  it("formulários que gravam usam a empresa presa de quando abriram", () => {
    for (const f of [
      "src/components/bebedouros/FormularioLancamentoBebedouro.jsx",
      "src/components/lotes/FormularioMovimentacaoLote.jsx",
      "src/components/lotes/FormularioMudancaCategoria.jsx",
      "src/components/suplementacao/FormularioLancamentoSuplementacao.jsx",
    ]) {
      expect(readFileSync(f, "utf8"), f).toContain("useEmpresaDoFormulario()");
    }
  });

  it("o Layout troca a empresa pelo plano único", () => {
    const layout = readFileSync("src/Layout.jsx", "utf8");
    expect(layout).toContain("planoDaTrocaDeEmpresa(");
    expect(layout).toContain("esquecerLeiturasDaEmpresa(queryClient, anterior)");
    expect(layout).not.toContain("A troca recarrega os registros da empresa escolhida e limpa a seleção atual.");
  });
});
