/**
 * Modelo Base1 do celular — a configuração única e o guarda do "um modelo só":
 *  1. as medidas de src/lib/base1/modeloMobile.js e as variáveis --b1l-* do CSS são as mesmas;
 *  2. o CSS do modelo não escreve medida solta onde existe variável;
 *  3. "celular" é a MESMA largura na peça (useCelular), na configuração e no CSS;
 *  4. o CSS do modelo não tem regra de linha por tela ou por família de tela: linha e cartão de formulário só
 *     existem no bloco "3. O MODELO" (classes b1l…) e saem da peça B1Linha.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ACOES_DO_MODELO, CARTOES_DO_MOTOR, CONSULTA_DO_CELULAR, CORES_DO_MODELO, LARGURA_DO_CELULAR, MEDIDAS_DO_MODELO, RECORTE_DA_SETA, TRACO_DA_SETA, VAZIO_DO_MODELO, variaveisDoModelo } from "../../src/lib/base1/modeloMobile.js";
import { ehCaixaDecimal, unidadeDoNome } from "../../src/lib/base1/unidadeDoCampo.js";

const ler = (/** @type {string} */ caminho) => readFileSync(resolve(__dirname, "../..", caminho), "utf8");
const css = ler("src/styles/base1-modelo-linhas.css");
const raiz = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")));
const corpo = css.slice(css.indexOf("/* ── 2. "));
const semComentario = css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("modelo Base1 do celular — configuração única", () => {
  it("toda medida da configuração está no :root do CSS com o mesmo valor", () => {
    for (const [nome, valor] of Object.entries(variaveisDoModelo())) {
      const achado = raiz.match(new RegExp(`${nome}:\\s*([^;]+);`));
      expect(achado, nome).toBeTruthy();
      expect(String(achado?.[1]).trim(), nome).toBe(valor);
    }
  });

  it("o corpo do CSS usa as variáveis, não a medida solta", () => {
    const soltas = [
      /font-size:\s*17px/,
      /line-height:\s*22px/,
      /letter-spacing:\s*-0\.35px/,
      /letter-spacing:\s*-0\.43px/,
      /font-size:\s*13px/,
      /font-size:\s*14px/,
      /font-size:\s*12px/,
      /(?:min-)?height:\s*52px/,
      /border-radius:\s*25px/,
      /border-radius:\s*26px/,
      /font-family:\s*-apple-system/,
    ];
    for (const r of soltas) expect(corpo.match(r)?.[0] ?? null, String(r)).toBeNull();
  });

  it("o padrão: tela a 16 px, cartão de canto 25, 35 px entre cartões, linha de 52 com 14 em cima e embaixo, nome de 30% a 57%", () => {
    expect(MEDIDAS_DO_MODELO).toMatchObject({
      borda: "16px", recuo: "16px", canto: "25px", linha: "52px", linhaRespiro: "14px", entreNomeValor: "10px",
      entreCartoes: "35px", secaoAbaixo: "6px", notaAcima: "8px",
      letra: "17px", letraAltura: "22px", letraEspaco: "-0.35px", secaoLetra: "17px", secaoPeso: "600", notaLetra: "13px",
      leituraLetra: "12px", acaoLetra: "14px", reqLetra: "14px",
      minNome: "30%", maxNome: "57%", minValor: "43%",
      // a setinha do iPhone: desenho de 7 × 12, 12 px depois do valor (7 + 12 = 19), traço de 2 px na tela
      setaLargura: "7px", setaAltura: "12px", setaEspaco: "19px", setaTraco: "2.4",
      chaveLargura: "62px", chaveAltura: "28px", chaveBola: "36px",
    });
    // 1 linha = 52 (mínimo); 2 = 72; 3 = 94; 4 = 116: 14 + n × 22 + 14
    const px = (/** @type {string} */ v) => Number.parseFloat(v);
    const altura = (/** @type {number} */ n) => Math.max(px(MEDIDAS_DO_MODELO.linha), px(MEDIDAS_DO_MODELO.linhaRespiro) * 2 + n * px(MEDIDAS_DO_MODELO.letraAltura));
    expect([1, 2, 3, 4].map(altura)).toEqual([52, 72, 94, 116]);
  });

  it("o valor nunca é cortado: sem limite de linhas e sem reticências na linha de campo", () => {
    const bloco3 = css.slice(css.indexOf("/* ── 3. O MODELO"), css.indexOf("/* ── 4. ")).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(/line-clamp/.test(bloco3)).toBe(false);
    const texto = bloco3.match(/\.b1l__texto \{[^}]*\}/)?.[0] ?? "";
    expect(texto).toMatch(/white-space:\s*normal/);
    expect(texto).not.toMatch(/overflow:\s*hidden|ellipsis/);
  });

  it("as cores do padrão (tema claro) são as mesmas na configuração e no CSS", () => {
    const esperado = { fundoTela: "rgb(242, 242, 247)", rotulo: "rgb(0, 0, 0)", valor: "rgb(133, 133, 139)", seta: "rgb(196, 196, 198)", divisoria: "rgb(231, 231, 232)", acao: "rgb(0, 122, 255)", erro: "rgb(194, 45, 40)", chaveDesligada: "rgb(197, 197, 200)" };
    expect(CORES_DO_MODELO).toMatchObject(esperado);
    for (const [nome, valor] of Object.entries(CORES_DO_MODELO)) {
      const variavel = `--b1l-${nome.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`)}`;
      const achado = raiz.match(new RegExp(`${variavel}:\\s*([^;]+);`));
      expect(String(achado?.[1]).trim(), variavel).toBe(valor);
    }
  });

  it("o campo vazio diz 'Digitar', 'Selecionar', '0,00' ou 'Adicionar' (nada de exemplo comprido)", () => {
    expect(VAZIO_DO_MODELO).toMatchObject({ digitar: "Digitar", escolher: "Selecionar", decimal: "0,00", adicionar: "Adicionar" });
  });

  it("as ações de texto do modelo têm o mesmo nome em toda tela", () => {
    expect(ACOES_DO_MODELO).toEqual({ limpar: "Limpar seleção", recolher: "Recolher", expandir: "Expandir", tirarFoto: "Tirar foto", daGaleria: "Escolher da galeria" });
  });

  it("a setinha é a do iPhone: o traço é o do modelo (passa por cima da regra geral dos ícones) e o desenho ocupa a caixa", () => {
    expect(css).toMatch(/\.b1l \.b1l__seta[^{]*\{[^}]*stroke-width:\s*var\(--b1l-seta-traco\)\s*!important/);
    expect(String(TRACO_DA_SETA)).toBe(MEDIDAS_DO_MODELO.setaTraco);
    // o recorte é a seta do ícone (6 × 12, de 9,6 a 15,18) mais meio traço de cada lado
    const [x, y, largura, altura] = RECORTE_DA_SETA.split(" ").map(Number);
    expect([x, y, largura, altura]).toEqual([9 - TRACO_DA_SETA / 2, 6 - TRACO_DA_SETA / 2, 6 + TRACO_DA_SETA, 12 + TRACO_DA_SETA]);
    // na caixa de 7 × 12 a escala é uma só e o traço dá 2 px
    expect(7 / largura).toBeCloseTo(12 / altura, 5);
    expect(TRACO_DA_SETA * (7 / largura)).toBeCloseTo(2, 5);
  });

  it("os botões redondos do topo ficam a 16 px da borda (a margem da tela), na página e na janela", () => {
    expect(css).toMatch(/\.mk-mhdr\.mk-mhdr--edit[^{]*\.mk-ll-dlg\.is-tela \.mk-ll-dlg__head[^{]*\{[^}]*padding-left:\s*max\(var\(--b1l-borda\),\s*var\(--mk-safe-left, 0px\)\)\s*!important;\s*padding-right:\s*max\(var\(--b1l-borda\),\s*var\(--mk-safe-right, 0px\)\)\s*!important/);
    expect(css).toMatch(/\.mk-ll-dlg\.is-tela \.mk-ll-dlg__head[^{]*\{\s*grid-template-columns:\s*44px minmax\(0, 1fr\) 44px\s*!important/);
  });

  it("a unidade do número decimal sai do nome do campo: só unidade de medida curta, no fim e entre parênteses", () => {
    expect(unidadeDoNome("Peso médio (kg)")).toEqual({ nome: "Peso médio", unidade: "kg" });
    expect(unidadeDoNome("Área feita (ha)")).toEqual({ nome: "Área feita", unidade: "ha" });
    expect(unidadeDoNome("GMD de janeiro (kg/dia)")).toEqual({ nome: "GMD de janeiro", unidade: "kg/dia" });
    expect(unidadeDoNome("Massa hoje (kg MS/ha)")).toEqual({ nome: "Massa hoje", unidade: "kg MS/ha" });
    expect(unidadeDoNome("Faixa de tolerância (%)")).toEqual({ nome: "Faixa de tolerância", unidade: "%" });
    for (const fica of ["Valor (R$)", "Carência (dias)", "Hora do prazo (opcional)", "Densidade (kg MS/ha por cm)", "Limite (kg) para todos", "Nome"]) expect(unidadeDoNome(fica), fica).toBeNull();
    const caixa = (/** @type {Record<string, string>} */ a) => ({ getAttribute: (/** @type {string} */ n) => a[n] ?? null });
    expect(ehCaixaDecimal(caixa({ inputmode: "decimal" }))).toBe(true);
    expect(ehCaixaDecimal(caixa({ type: "number", step: "0.01" }))).toBe(true);
    expect(ehCaixaDecimal(caixa({ type: "number", step: "any" }))).toBe(true);
    expect(ehCaixaDecimal(caixa({ type: "number" }))).toBe(false);
    expect(ehCaixaDecimal(caixa({ type: "number", inputmode: "numeric", step: "0.1" }))).toBe(false);
    expect(ehCaixaDecimal(caixa({ type: "text" }))).toBe(false);
  });

  it("'celular' é a mesma largura na peça, na configuração e no CSS", () => {
    expect(CONSULTA_DO_CELULAR).toBe(`(max-width: ${LARGURA_DO_CELULAR}px)`);
    expect(ler("src/components/common/MobileSheet.jsx")).toContain("return useMediaQuery(CONSULTA_DO_CELULAR);");
    const larguras = [...semComentario.matchAll(/@media[^{]*\(max-width:\s*(\d+)px\)/g)].map((m) => Number(m[1]));
    expect(larguras.length).toBeGreaterThan(0);
    for (const l of larguras) expect(l).toBe(LARGURA_DO_CELULAR);
  });
});

describe("modelo Base1 do celular — um modelo só (sem ajuste por tela)", () => {
  // Classes de linha e de cartão que as telas escreviam antes. No celular elas não são mais desenhadas: toda linha é
  // a peça B1Linha. Se alguma voltar a aparecer no CSS do modelo, alguém está ajustando tela por tela de novo.
  const PROIBIDAS = [
    ".mg-field", ".mk-mv__campo", ".mk-mv__card", ".mk-mv__cat", ".mk-mv__resumo", ".mk-mv__rotulo", ".mk-mv__valor",
    ".mk-entrada__", ".mk-atp__dado", ".mk-atp__resumo", ".mk-atp__receita", ".mk-ati__chave", ".mk-ati__pasto-fixo", ".mk-ati__servico",
    ".mk-lt__cartao", ".mk-lt__sob", ".mk-lt__nota", ".mk-lanc", ".b1-select-btn", ".cmd-display", ".b1-secao__cartao", ".b1-aba-cartao",
    ".mk-gf__", "data-testid",
  ];

  it("o CSS do modelo não tem regra para linha ou cartão de uma tela específica", () => {
    const achadas = PROIBIDAS.filter((c) => semComentario.includes(c));
    expect(achadas).toEqual([]);
  });

  it("a linha e o cartão só existem no bloco 3 (classes b1l…) e nas marcas do lugar da linha", () => {
    const bloco3 = css.slice(css.indexOf("/* ── 3. O MODELO"), css.indexOf("/* ── 4. "));
    for (const peca of [".b1l {", ".b1l__rot", ".b1l__val", ".b1l__ctl", ".b1l__texto", ".b1l-grupo {", ".b1l-secao", "[data-b1-cartao]", "[data-b1-tela]", "[data-b1-fora]", "[data-b1-trilho]"]) {
      expect(bloco3.includes(peca), peca).toBe(true);
    }
    // fora do bloco 3 ninguém redefine a linha
    const fora = css.slice(css.indexOf("/* ── 6. "));
    expect(/(^|[\s,}])\.b1l(?![\w-])[^{]*\{/.test(fora.replace(/\/\*[\s\S]*?\*\//g, ""))).toBe(false);
  });

  it("os cartões conhecidos pela linha são só o do modelo, a grade de campos do motor e o formulário do editor do mapa", () => {
    expect([...CARTOES_DO_MOTOR]).toEqual([".b1l-grupo", ".mg-b1-form-grid", "form.mk-mapa-form"]);
  });
});
