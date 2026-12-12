/**
 * D-PROD-464 — no celular, a tabela das listas vai até embaixo e o + flutua por cima, como nos cards.
 *
 * Antes, o cartão da tabela (`.mg-shell__body`) tinha 96px de padding embaixo: a grade (`.mg-grid-wrap`, que é quem
 * rola) parava 96px antes do fim do cartão e sobrava um vão branco com o + dentro. Agora a folga do + fica no fim da
 * rolagem da própria grade (`::after`), como nos cards, que já a tinham no fim da rolagem (`.mg-shell__scroll`).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const CSS = readFileSync(resolve(process.cwd(), "src/styles/base1-design-ajustes.css"), "utf8");

/** Separa seletores só nas vírgulas de fora dos parênteses (`:is(a, b)` fica inteiro). */
function separarSeletores(texto) {
  const partes = [];
  let nivel = 0;
  let atual = "";
  for (const c of texto) {
    if (c === "(") nivel += 1;
    if (c === ")") nivel -= 1;
    if (c === "," && nivel === 0) {
      partes.push(atual.trim());
      atual = "";
    } else {
      atual += c;
    }
  }
  if (atual.trim()) partes.push(atual.trim());
  return partes;
}

/** Regras do CSS com o @media em volta (sem comentários). */
function regras(css) {
  const limpo = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const saida = [];
  const pilha = [];
  let inicio = 0;
  for (let i = 0; i < limpo.length; i += 1) {
    const c = limpo[i];
    if (c === "{") {
      const cabeca = limpo.slice(inicio, i).trim();
      const fim = limpo.indexOf("}", i);
      const proxAbre = limpo.indexOf("{", i + 1);
      if (cabeca.startsWith("@") || (proxAbre !== -1 && proxAbre < fim)) {
        pilha.push(cabeca);
        inicio = i + 1;
        continue;
      }
      saida.push({ seletores: separarSeletores(cabeca), corpo: limpo.slice(i + 1, fim), media: pilha.join(" ") });
      i = fim;
      inicio = fim + 1;
    } else if (c === "}") {
      pilha.pop();
      inicio = i + 1;
    }
  }
  return saida;
}

const TODAS = regras(CSS);
const CELULAR = "@media (max-width: 639px)";
// D-PROD-527: vale também para a barra de ferramentas atual (`.mk-ferr`).
const LISTA_V2 = ".cadastro-b1 .mg-shell--join-table:has(> :is(.mk-v2-linha, .mk-ferr)) >";

describe("D-PROD-464 — tabela do celular até embaixo, + por cima", () => {
  it("nenhuma regra põe padding embaixo no cartão da tabela da lista do celular", () => {
    const culpadas = TODAS.filter(
      (r) =>
        /padding-bottom/.test(r.corpo) &&
        r.seletores.some((s) => s.includes(".mk-v2-linha") && /\.mg-shell__body(?![\w-])/.test(s) && !s.includes(".mg-grid-wrap")),
    );
    expect(culpadas.map((r) => r.seletores.join(", "))).toEqual([]);
  });

  // D-PROD-568: a folga segue a altura medida da pilha de botões flutuantes (68px sem medida + 28px = os 96px de antes).
  it("os cards continuam com a folga no fim da própria rolagem (altura da pilha + 28px)", () => {
    const r = TODAS.find((x) => x.seletores.includes(`${LISTA_V2} .mg-shell__scroll`));
    expect(r, "regra dos cards").toBeTruthy();
    expect(r.media).toContain(CELULAR);
    expect(r.corpo).toMatch(/padding-bottom:\s*calc\(var\(--mk-altura-da-pilha, 68px\) \+ 28px\)\s*!important/);
  });

  it("a tabela tem a folga no fim da rolagem da grade (D-PROD-559: --mk-folga-grade, 0 sem a barra de seleção), só no celular", () => {
    const r = TODAS.find((x) => x.seletores.includes(`${LISTA_V2} .mg-shell__body .mg-grid-wrap::after`));
    expect(r, "regra da tabela").toBeTruthy();
    expect(r.media).toContain(CELULAR);
    expect(r.corpo).toMatch(/content:\s*""/);
    expect(r.corpo).toMatch(/display:\s*block/);
    expect(r.corpo).toMatch(/height:\s*var\(--mk-folga-grade\)/);
  });
});
