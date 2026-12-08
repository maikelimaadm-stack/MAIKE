/**
 * D-PROD-463: a grade virtualizada não pisca ao rolar.
 *
 * As linhas vazias acima e abaixo das linhas desenhadas guardam o espaço das que não estão na tela.
 * Uma regra de 35px com !important esmagava essas linhas: a área de rolagem ficava mais curta do que
 * devia e mudava de tamanho a cada passo, e a tabela mostrava faixas em branco.
 */
import { describe, it, expect, afterEach, beforeAll, afterAll } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import Base1Grid from "@/components/cadastro/base1/Base1Grid";

const AJUSTES = readFileSync(join(process.cwd(), "src/styles/base1-design-ajustes.css"), "utf8");
const GRADE = readFileSync(join(process.cwd(), "src/components/cadastro/base1/Base1Grid.jsx"), "utf8");

/** Quantos :not(#...) o seletor tem: é o que decide entre regras !important nesta folha. */
const idsDoSeletor = (sel) => (sel.match(/#[\w-]+/g) || []).length;

/** Separa uma lista de seletores nas vírgulas de fora dos parênteses (as de :is(a, b) ficam). */
function separarSeletores(lista) {
  const out = [];
  let nivel = 0;
  let atual = "";
  for (const ch of lista) {
    if (ch === "(") nivel += 1;
    if (ch === ")") nivel -= 1;
    if (ch === "," && nivel === 0) {
      out.push(atual.trim());
      atual = "";
    } else atual += ch;
  }
  if (atual.trim()) out.push(atual.trim());
  return out;
}

/** Os seletores (antes da chave) de toda regra cujo corpo tem `trecho`. */
function seletoresCom(css, trecho) {
  const out = [];
  const semComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(semComentarios))) if (m[2].includes(trecho)) out.push(m[1].trim());
  return out;
}

describe("D-PROD-463 — linhas vazias da grade virtualizada", () => {
  it("a regra das linhas vazias vence a regra de 35px das células", () => {
    const de35 = seletoresCom(AJUSTES, "height: 35px !important").flatMap(separarSeletores).filter((s) => s.includes("tbody td"));
    expect(de35.length).toBeGreaterThan(0);
    const espacador = seletoresCom(AJUSTES, "height: var(--mg-virt-altura");
    expect(espacador.length).toBe(1);
    const seletores = separarSeletores(espacador[0]);
    expect(seletores.length).toBe(2);
    for (const s of seletores) {
      expect(s).toContain("tr.mg-grid-virt-spacer > td");
      for (const outro of de35) expect(idsDoSeletor(s)).toBeGreaterThan(idsDoSeletor(outro));
    }
  });

  it("a linha vazia não tem fundo, borda nem espaço interno", () => {
    const corpo = AJUSTES.slice(AJUSTES.indexOf("height: var(--mg-virt-altura"));
    const regra = corpo.slice(0, corpo.indexOf("}"));
    expect(regra).toMatch(/padding:\s*0\s*!important/);
    expect(regra).toMatch(/border:\s*0\s*!important/);
    expect(regra).toMatch(/background:\s*transparent\s*!important/);
  });

  it("a estimativa da linha é uma só (35px) e cada linha é medida", () => {
    expect(GRADE).toMatch(/const ROW_ESTIMATE_PX = 35;/);
    expect(GRADE).toMatch(/estimateSize: \(\) => ROW_ESTIMATE_PX,/);
    expect(GRADE).not.toMatch(/\? 41 : ROW_ESTIMATE_PX/);
    expect(GRADE).toMatch(/rowVirtualizer\.measureElement\(el\)/);
  });
});

describe("D-PROD-463 — a grade desenha as linhas vazias com a altura calculada", () => {
  // O virtualizador lê o tamanho da área de rolagem em clientHeight e o de cada linha em offsetHeight;
  // o jsdom devolve 0 para os dois, então a área ganha 600px e cada linha 35px.
  const original = {};
  const trocar = (prop, valor) => {
    original[prop] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop);
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get() { return valor(this); } });
  };
  beforeAll(() => {
    trocar("clientHeight", (el) => (el.classList?.contains("mg-grid-wrap") ? 600 : 0));
    trocar("clientWidth", (el) => (el.classList?.contains("mg-grid-wrap") ? 1200 : 0));
    trocar("offsetHeight", (el) => (el.tagName === "TR" ? 35 : 0));
  });
  afterAll(() => {
    for (const [prop, desc] of Object.entries(original)) {
      if (desc) Object.defineProperty(HTMLElement.prototype, prop, desc);
      else delete HTMLElement.prototype[prop];
    }
  });
  afterEach(cleanup);

  it("200 linhas: só uma parte é desenhada e a linha vazia de baixo leva a altura na variável", () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, nome: `Item ${i + 1}` }));
    const { container } = render(
      <Base1Grid columns={[{ key: "nome", label: "Nome" }]} rows={rows} loading={false} selected={new Set()} />,
    );
    const linhas = container.querySelectorAll('tr[data-testid="b1-row"]');
    expect(linhas.length).toBeGreaterThan(0);
    expect(linhas.length).toBeLessThan(200);
    expect(linhas[0].getAttribute("data-index")).toBe("0");
    const vazias = container.querySelectorAll("tr.mg-grid-virt-spacer > td");
    expect(vazias.length).toBeGreaterThan(0);
    const ultima = vazias[vazias.length - 1];
    const altura = ultima.style.getPropertyValue("--mg-virt-altura");
    expect(altura).toMatch(/^\d+px$/);
    expect(altura).toBe(ultima.style.height);
    // 200 linhas de 35px: o que não está desenhado fica guardado na linha vazia de baixo.
    expect(parseInt(altura, 10)).toBe((200 - linhas.length) * 35);
  });

  it("menos de 80 linhas: não virtualiza, nem linha vazia nem data-index", () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, nome: `Item ${i + 1}` }));
    const { container } = render(
      <Base1Grid columns={[{ key: "nome", label: "Nome" }]} rows={rows} loading={false} selected={new Set()} />,
    );
    expect(container.querySelectorAll('tr[data-testid="b1-row"]').length).toBe(20);
    expect(container.querySelectorAll("tr.mg-grid-virt-spacer").length).toBe(0);
    expect(container.querySelector('tr[data-testid="b1-row"]').hasAttribute("data-index")).toBe(false);
  });
});
