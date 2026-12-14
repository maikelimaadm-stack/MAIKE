/**
 * D-PROD-532 — tabela padrão, registro e lançamento no modelo aprovado.
 *
 * A tabela (Base1Grid) num padrão só em todas as larguras: cabeçalho cinza claro de 40px, linhas de 46px no toque,
 * números à direita, total no cinza do cabeçalho e, no celular, o cartão de cantos de 16px. No celular, os campos do
 * lançamento e do registro aberto viram linhas agrupadas (nome em cima, valor embaixo, fio entre as linhas).
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import Base1Grid, { ehColunaDeNumero } from "@/components/cadastro/base1/Base1Grid";

const CSS = readFileSync(join(process.cwd(), "src/styles/ds-tabela-registro-d532.css"), "utf8");
const INDEX = readFileSync(join(process.cwd(), "src/index.css"), "utf8");
const AJUSTES = readFileSync(join(process.cwd(), "src/styles/base1-design-ajustes.css"), "utf8");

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
    } else atual += c;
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
const CELULAR = "@media (max-width: 767px)";
const TOQUE = "@media (max-width: 1023px)";
const SUFIXO = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";

/** A regra cujo seletor contém todos os trechos (e, se dado, dentro do @media). */
const achar = (trechos, media) =>
  TODAS.find((r) => (media === undefined ? true : media === "" ? r.media === "" : r.media.includes(media)) && r.seletores.some((s) => trechos.every((t) => s.includes(t))));

describe("D-PROD-532 — a folha e a importação", () => {
  it("a folha nova entra logo depois da D-PROD-521 no index.css", () => {
    const a = INDEX.indexOf('@import "./styles/ds-celular-d521.css";');
    const b = INDEX.indexOf('@import "./styles/ds-tabela-registro-d532.css";');
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
  });

  it("toda regra usa o sufixo dos cinco ids, para vencer as folhas antigas", () => {
    const sem = TODAS.flatMap((r) => r.seletores).filter((s) => !s.includes(SUFIXO));
    expect(sem).toEqual([]);
  });

  it("sem cor literal: só var(--ds-*)", () => {
    const limpo = CSS.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(limpo).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(limpo).not.toMatch(/\b(rgba?|hsla?)\(/);
  });
});

describe("D-PROD-532 — tabela padrão (todas as larguras)", () => {
  it("cabeçalho cinza claro de 40px, 12px, peso 600, texto secundário e fio embaixo", () => {
    const r = achar([".mg-grid thead th" + SUFIXO], "");
    expect(r, "regra do cabeçalho").toBeTruthy();
    expect(r.corpo).toMatch(/height:\s*40px\s*!important/);
    expect(r.corpo).toMatch(/background:\s*var\(--ds-superficie-2\)\s*!important/);
    expect(r.corpo).toMatch(/color:\s*var\(--ds-texto-2\)/);
    expect(r.corpo).toMatch(/font-size:\s*var\(--ds-t-rotulo\)/);
    expect(r.corpo).toMatch(/font-weight:\s*var\(--ds-peso-rotulo\)/);
    expect(r.corpo).toMatch(/border-bottom:\s*1px solid var\(--ds-linha\)/);
  });

  it("corpo sem listras e sem linhas verticais, só o fio entre as linhas", () => {
    const r = achar([".mg-grid tbody td:not([colspan])"], "");
    expect(r).toBeTruthy();
    expect(r.corpo).toMatch(/background:\s*var\(--ds-superficie\)\s*!important/);
    expect(r.corpo).toMatch(/border-right:\s*0\s*!important/);
    expect(r.corpo).toMatch(/border-bottom:\s*1px solid var\(--ds-borda-cartao\)/);
  });

  it("linha marcada no verde claro do acento, opaca sobre o branco", () => {
    const r = achar(["tr.selected td"], "");
    expect(r.corpo).toMatch(/linear-gradient\(var\(--ds-acento-anel\), var\(--ds-acento-anel\)\), var\(--ds-superficie\)/);
  });

  it("números à direita com algarismos de mesma largura", () => {
    const r = achar(["td.b1-td--num", "th.b1-th--num"], "");
    expect(r.corpo).toMatch(/text-align:\s*right\s*!important/);
    expect(r.corpo).toMatch(/font-variant-numeric:\s*tabular-nums/);
  });

  it("o nome em peso 600 e a coluna presa sem a linha vertical (fica a sombra suave da regra antiga)", () => {
    expect(achar(["td.b1-td--nome"], "").corpo).toMatch(/font-weight:\s*var\(--ds-peso-rotulo\)/);
    const presa = achar([".is-frozen-anchor"], "");
    expect(presa.corpo).toMatch(/border-right:\s*0\s*!important/);
    expect(presa.corpo).not.toMatch(/box-shadow/);
    const BASE = readFileSync(join(process.cwd(), "src/styles/cadastro-base1.css"), "utf8");
    expect(BASE).toMatch(/td\.is-frozen-anchor \{\s*box-shadow: 4px 0 8px -4px/);
  });

  it("o total embaixo no cinza do cabeçalho e em negrito", () => {
    const r = achar(["tfoot :is(td, th)"], "");
    expect(r.corpo).toMatch(/background:\s*var\(--ds-superficie-2\)\s*!important/);
    expect(r.corpo).toMatch(/font-weight:\s*var\(--ds-peso-salvar\)/);
  });

  it("linhas de 46px no toque, sem tocar nas linhas vazias da grade virtualizada (D-PROD-463)", () => {
    const r = achar(["tbody tr:not(.mg-grid-virt-spacer) > td:not([colspan])"], TOQUE);
    expect(r).toBeTruthy();
    expect(r.corpo).toMatch(/height:\s*46px\s*!important/);
    // o computador fica nos 35px de hoje
    expect(AJUSTES).toMatch(/height: 35px !important/);
  });

  it("no celular: 14px e o cartão de cantos de 16px, com borda e fundo do cartão", () => {
    expect(achar([".mg-grid tbody td"], CELULAR).corpo).toMatch(/font-size:\s*var\(--ds-t-corpo\)/);
    const cartao = achar([".mg-shell__body:has(.mg-grid-wrap)"], CELULAR);
    expect(cartao.corpo).toMatch(/border-radius:\s*var\(--ds-r-card\)/);
    expect(cartao.corpo).toMatch(/border:\s*1px solid var\(--ds-borda-cartao\)/);
    expect(cartao.corpo).toMatch(/background:\s*var\(--ds-superficie\)/);
    expect(cartao.corpo).toMatch(/overflow:\s*hidden/);
    const margem = achar([".cadastro-b1--full-page", ".mg-shell__body:has(.mg-grid-wrap)"], CELULAR);
    expect(margem.corpo).toMatch(/margin-left:\s*12px/);
  });
});

describe("D-PROD-532 — lançamento e registro aberto no celular", () => {
  it("o cartão de fora some e a grade de campos vira o cartão do grupo", () => {
    const fora = achar([".b1-aba-cartao", ".b1-secao__cartao", ".b1-cartao-campos"], CELULAR);
    expect(fora.corpo).toMatch(/background:\s*transparent/);
    const grade = achar([".mg-b1-form-grid:not(.mk-gf__cartoes):not(:has(> .b1-secao-form))" + SUFIXO], CELULAR);
    expect(grade.corpo).toMatch(/gap:\s*0\s*!important/);
    expect(grade.corpo).toMatch(/border-radius:\s*var\(--ds-r-card\)/);
    expect(grade.corpo).toMatch(/background:\s*var\(--ds-superficie\)/);
    const fio = achar([":not(:has(> .b1-secao-form)) > * + *"], CELULAR);
    expect(fio.corpo).toMatch(/border-top:\s*1px solid var\(--ds-linha\)/);
  });

  it("com títulos de seção dentro da grade, cada trecho vira um cartão e o título fica acima", () => {
    expect(achar([":has(> .b1-secao-form) > :is(:first-child, .b1-secao-form + *)"], CELULAR).corpo).toMatch(/border-top-left-radius:\s*var\(--ds-r-card\)/);
    expect(achar([":has(> .b1-secao-form) > :is(:last-child, :has(+ .b1-secao-form))"], CELULAR).corpo).toMatch(/border-bottom-left-radius:\s*var\(--ds-r-card\)/);
    const titulo = achar([".b1-secao-form > .b1-grupo__titulo"], CELULAR);
    expect(titulo.corpo).toMatch(/text-transform:\s*uppercase/);
    expect(titulo.corpo).toMatch(/font-size:\s*var\(--ds-t-botao\)/);
    expect(titulo.corpo).toMatch(/color:\s*var\(--ds-texto-2\)/);
  });

  it("a linha do campo: 60px, 8px 14px, sem caixa; nome em cima (12px, 600) e valor embaixo em 16px", () => {
    const linha = achar([".mg-field:not(.mg-field--switch)" + SUFIXO], CELULAR);
    expect(linha.corpo).toMatch(/min-height:\s*60px\s*!important/);
    expect(linha.corpo).toMatch(/padding:\s*8px 14px\s*!important/);
    expect(linha.corpo).toMatch(/background:\s*transparent\s*!important/);
    expect(linha.corpo).toMatch(/border:\s*0\s*!important/);
    const nome = achar([".mg-field:not(.mg-field--switch) .mg-field__label"], CELULAR);
    expect(nome.corpo).toMatch(/grid-row:\s*1\s*!important/);
    expect(nome.corpo).toMatch(/font-size:\s*var\(--ds-t-rotulo\)/);
    expect(nome.corpo).toMatch(/font-weight:\s*var\(--ds-peso-rotulo\)/);
    expect(nome.corpo).toMatch(/color:\s*var\(--ds-texto-2\)/);
    const valor = achar([".mg-field__control :is(input, select"], CELULAR);
    // 16px: o iPhone não dá zoom no campo
    expect(valor.corpo).toMatch(/font-size:\s*var\(--ds-t-campo-mobile\)\s*!important/);
  });

  it("foco sem pular: fundo suave e a barra do acento à esquerda, por cima da linha", () => {
    const foco = achar([".mg-field--locked)" + SUFIXO], CELULAR);
    expect(foco.corpo).toMatch(/background:\s*var\(--ds-superficie-suave\)/);
    expect(foco.corpo).not.toMatch(/padding|height|border/);
    const barra = achar([":is(:focus-within, .is-open)", SUFIXO + "::before"], CELULAR);
    expect(barra.corpo).toMatch(/position:\s*absolute/);
    expect(barra.corpo).toMatch(/width:\s*3px/);
    expect(barra.corpo).toMatch(/background:\s*var\(--ds-acento\)/);
  });

  it("erro: nome em vermelho e a mensagem embaixo da linha", () => {
    expect(achar([".mg-field.is-invalid .mg-field__label"], CELULAR).corpo).toMatch(/color:\s*var\(--ds-erro\)/);
    expect(achar([":is(.mg-b1-field-msg, .b1-campo-dica)"], CELULAR).corpo).toMatch(/padding:\s*0 14px 8px/);
  });

  it("nada disso vale no computador: as regras dos campos ficam dentro do @media do celular", () => {
    const fora = TODAS.filter((r) => r.media === "" && r.seletores.some((s) => s.includes(".mg-field")));
    expect(fora).toEqual([]);
  });
});

describe("D-PROD-532 — colunas de número na Base1Grid", () => {
  afterEach(cleanup);

  it("ehColunaDeNumero: alinhada à direita ou marcada como número", () => {
    expect(ehColunaDeNumero({ align: "right" })).toBe(true);
    expect(ehColunaDeNumero({ numero: true })).toBe(true);
    expect(ehColunaDeNumero({ align: "center" })).toBe(false);
    expect(ehColunaDeNumero({})).toBe(false);
  });

  it("a coluna de número ganha b1-th--num e b1-td--num; a de texto não", () => {
    const rows = [
      { id: 1, nome: "Retiro 1", cab: 182, peso: "62,4" },
      { id: 2, nome: "Retiro 2", cab: 96, peso: "71,0" },
    ];
    const { container } = render(
      <Base1Grid
        columns={[
          { key: "nome", label: "Lote", papel: "titulo" },
          { key: "cab", label: "Cab.", align: "right" },
          { key: "peso", label: "Peso @", numero: true },
        ]}
        rows={rows}
        loading={false}
        selected={new Set()}
        onSelectClick={() => {}}
        onToggle={() => {}}
        onToggleAll={() => {}}
      />,
    );
    const ths = [...container.querySelectorAll("thead th")].filter((th) => !th.classList.contains("th-select"));
    expect(ths.map((th) => th.classList.contains("b1-th--num"))).toEqual([false, true, true]);
    const tds = [...container.querySelector('tr[data-testid="b1-row"]').querySelectorAll("td")].filter((td) => !td.classList.contains("td-select"));
    expect(tds.map((td) => td.classList.contains("b1-td--num"))).toEqual([false, true, true]);
    expect(tds[0].classList.contains("b1-td--nome")).toBe(true);
  });

  it("sem listras: a coluna presa da linha ímpar tem o fundo branco do sistema", () => {
    const rows = [{ id: 1, nome: "A" }, { id: 2, nome: "B" }];
    const { container } = render(
      <Base1Grid
        columns={[{ key: "nome", label: "Nome", pinned: "left" }]}
        rows={rows}
        loading={false}
        selected={new Set(["2"])}
        onSelectClick={() => {}}
        onToggle={() => {}}
        onToggleAll={() => {}}
      />,
    );
    const linhas = container.querySelectorAll('tr[data-testid="b1-row"]');
    expect(linhas[0].querySelector("td.is-frozen").style.background).toBe("var(--ds-superficie)");
    expect(linhas[1].querySelector("td.is-frozen").style.background).toBe("var(--mg-selection-bg)");
  });
});
