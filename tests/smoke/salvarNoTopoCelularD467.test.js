/**
 * D-PROD-467 — No celular, Cancelar/Salvar ficam só lá em cima (pedido do proprietário, 2026-12-08).
 *   T1: o registro em edição no celular não tem mais o par Cancelar/Salvar embaixo (.ds-barra-baixo) nem a reserva
 *       de espaço para ele (ds-com-barra-baixo), no Layout e nos CSS.
 *   T2: o cabeçalho de edição continua com o ✕ (descartar) e o ✓ (salvar: submit do mesmo formulário, com o mesmo
 *       bloqueio enquanto salva e a mesma marca de permissão).
 *   T3: o computador e o tablet não mudam: o cabeçalho de edição é só do celular (md:hidden).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { semTraducao } from "./helpers/semTraducao";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => semTraducao(fs.readFileSync(path.join(RAIZ, f), "utf8"));
const layout = ler("src/Layout.jsx");

/** Trecho do cabeçalho de edição do celular (do ✕ até o fim do ✓). */
function cabecalhoDeEdicao() {
  const i = layout.indexOf('className="mk-mhdr mk-mhdr--edit md:hidden"');
  expect(i, "cabeçalho de edição do celular").toBeGreaterThan(-1);
  const fim = layout.indexOf('<span className="mk-mhdr__round-gap"', i);
  expect(fim).toBeGreaterThan(i);
  return layout.slice(i, fim);
}

describe("Cancelar/Salvar só no topo no celular (D-PROD-467)", () => {
  it("T1: sem par Cancelar/Salvar embaixo e sem reserva de espaço para ele", () => {
    expect(layout).not.toContain("ds-barra-baixo");
    expect(layout).not.toContain("ds-com-barra-baixo");
    expect(layout).not.toContain("mostrarBarraDeBaixo");
    const css = fs
      .readdirSync(path.join(RAIZ, "src/styles"))
      .filter((f) => f.endsWith(".css"))
      .map((f) => ler(`src/styles/${f}`))
      .join("\n");
    expect(css).not.toContain("ds-barra-baixo");
    expect(css).not.toContain("ds-com-barra-baixo");
  });

  it("T2: o ✕ descarta e o ✓ salva o mesmo formulário, lá em cima", () => {
    const cab = cabecalhoDeEdicao();
    expect(cab).toContain('aria-label="Descartar"');
    expect(cab).toContain("onClick={() => mobileRecord.onBack?.()}");
    expect(cab).toContain('className="mk-mhdr__round mk-mhdr__round--salvar"');
    expect(cab).toContain('type="submit"');
    expect(cab).toContain("form={mobileRecord.formId}");
    expect(cab).toContain("disabled={mobileRecord.saving}");
    expect(cab).toContain('data-permissao-explicita={mobileRecord.permissaoExplicita ? "" : undefined}');
  });

  it("T3: o cabeçalho de edição é só do celular; o <main> não muda no computador", () => {
    expect(layout).toMatch(/<main ref=\{mainRef\} className=\{`[^`]*md:pb-0 \$\{mostrarNavInferior \? "mk-main--nav pb-\[calc\(58px\+var\(--mk-tabbar-fundo\)\)\]" : "pb-0"\}`\}>/);
  });
});
