/**
 * D-PROD-496 — padronização do celular, terceira entrega: uma família só de botões até 767px de largura.
 *   F1: `<Button>` diz o papel pela variante (`ds-botao--*`); a tela troca passando outro papel no `className`.
 *   F2: a folha `ds-botoes-celular.css` — importada depois da navegação, toda dentro do corte do celular, com os
 *       cinco ids, só tokens; nada de opacidade, desfoque, `inset` ou gradiente escrito ali.
 *   F3: quem entra na família (botões do motor, do lançamento, da página de detalhes, os "Restaurar padrão") e os
 *       redondos do sistema com o mesmo tamanho.
 *   F4: ao tocar, a cor continua cheia: anel de luz e encolhe; desativado é sólido; menos movimento sem mola.
 *   F5: os tokens novos existem nos dois temas.
 *   F6: travas de tela — botão vermelho tem papel; `<button>` solto com cor fixa leva `ds-botao`; as constantes de
 *       botão das telas levam `ds-botao`. As exceções estão listadas aqui e só podem diminuir.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Button } from "@/components/ui/button";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CINCO_IDS = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";
const FOLHA = "src/styles/ds-botoes-celular.css";

afterEach(cleanup);

/** Os blocos de primeiro nível de um CSS: `{ cabeca, corpo }`. */
function blocosDeCima(/** @type {string} */ css) {
  /** @type {{ cabeca: string, corpo: string }[]} */
  const blocos = [];
  let fundo = 0;
  let inicio = 0;
  let cabeca = "";
  for (let i = 0; i < css.length; i += 1) {
    if (css[i] === "{") {
      if (fundo === 0) {
        cabeca = css.slice(inicio, i).trim();
        inicio = i + 1;
      }
      fundo += 1;
    } else if (css[i] === "}") {
      fundo -= 1;
      if (fundo === 0) {
        blocos.push({ cabeca, corpo: css.slice(inicio, i) });
        inicio = i + 1;
      }
    }
  }
  return blocos;
}

/** As regras (`seletor { declarações }`) de dentro de um bloco de mídia. */
function regras(/** @type {string} */ corpo) {
  return [...corpo.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ seletor: m[1].trim().replace(/\s+/g, " "), corpo: m[2] }));
}

/** Parte um seletor nas vírgulas de fora dos parênteses. */
function seletoresDe(/** @type {string} */ seletor) {
  /** @type {string[]} */
  const partes = [];
  let fundo = 0;
  let atual = "";
  for (const c of seletor) {
    if (c === "(") fundo += 1;
    if (c === ")") fundo -= 1;
    if (c === "," && fundo === 0) {
      partes.push(atual.trim());
      atual = "";
    } else atual += c;
  }
  if (atual.trim()) partes.push(atual.trim());
  return partes;
}

const folha = semComentario(ler(FOLHA));
const blocos = blocosDeCima(folha);
const todas = blocos.flatMap((b) => regras(b.corpo).map((r) => ({ ...r, midia: b.cabeca })));
/** A primeira regra cujo seletor contém todos os trechos. */
const regraCom = (/** @type {string[]} */ ...trechos) => todas.find((r) => trechos.every((t) => r.seletor.includes(t)));

describe("F1: <Button> diz o papel", () => {
  const classeDe = (/** @type {Record<string, any>} */ props) => {
    const { container } = render(React.createElement(Button, props, "Rótulo"));
    return /** @type {HTMLButtonElement} */ (container.querySelector("button")).className.split(/\s+/);
  };

  it.each([
    ["default", "ds-botao--principal"],
    ["outline", "ds-botao--secundario"],
    ["secondary", "ds-botao--secundario"],
    ["ghost", "ds-botao--secundario"],
    ["destructive", "ds-botao--perigo"],
    ["link", "ds-botao--texto"],
  ])("variante %s → %s", (variant, papel) => {
    const classes = classeDe({ variant });
    expect(classes).toContain(papel);
    expect(classes.filter((c) => /^ds-botao--(principal|secundario|perigo|texto)$/.test(c))).toEqual([papel]);
  });

  it("sem variante é o principal", () => {
    expect(classeDe({})).toContain("ds-botao--principal");
  });

  it("a tela troca o papel pelo className (só um papel fica)", () => {
    const classes = classeDe({ className: "ds-botao--perigo bg-red-600" });
    expect(classes).toContain("ds-botao--perigo");
    expect(classes).not.toContain("ds-botao--principal");
  });

  it("size=icon é o redondo; os outros tamanhos não", () => {
    expect(classeDe({ size: "icon", variant: "outline" })).toContain("ds-botao--icone");
    expect(classeDe({ size: "sm" })).not.toContain("ds-botao--icone");
  });

  it("continua levando a classe do sistema antigo (o computador não muda)", () => {
    expect(classeDe({})).toContain("mk-ui-button");
  });
});

describe("F2: a folha dos botões do celular", () => {
  it("importada depois da navegação e antes do vidro; a última continua a do legado", () => {
    const imports = [...ler("src/index.css").matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    const i = (/** @type {string} */ f) => imports.indexOf(`./styles/${f}`);
    expect(i("ds-botoes-celular.css")).toBeGreaterThan(i("ds-navegacao.css"));
    expect(i("ds-botoes-celular.css")).toBeLessThan(i("ds-vidro.css"));
    expect(imports.at(-1)).toBe("./styles/ds-legado.css");
  });

  it("tudo dentro do corte do celular (no computador a folha não tem regra nenhuma)", () => {
    expect(blocos.length).toBeGreaterThan(0);
    for (const b of blocos) {
      expect(b.cabeca).toMatch(/^@media \(max-width: 767px\)( and \(prefers-reduced-motion: reduce\))?$/);
    }
    expect(folha.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").trim()).toBe("");
  });

  it("toda regra leva os cinco ids", () => {
    expect(todas.length).toBeGreaterThan(15);
    for (const r of todas) {
      for (const s of seletoresDe(r.seletor)) expect(s, r.seletor).toContain(CINCO_IDS);
    }
  });

  it("sem cor literal, sem gradiente escrito e sem inset: só tokens", () => {
    expect(folha).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?![-\w])|rgba?\(|hsla?\(/);
    expect(folha).not.toMatch(/gradient\(/);
    expect(folha).not.toMatch(/box-shadow:[^;]*\binset\b/);
    for (const r of todas) {
      for (const m of r.corpo.matchAll(/(?:background-color|color|border-color|stroke):\s*([^;]+);/g)) {
        expect(m[1].trim(), r.seletor).toMatch(/^(var\(--(ds|b1-btn)-[\w-]+\)|transparent|currentColor)( !important)?$/);
      }
    }
  });

  it("nada transparente: opacidade só 1 e desfoque só desligado", () => {
    const opacidades = [...folha.matchAll(/(?<![\w-])opacity:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(opacidades.length).toBeGreaterThan(0);
    for (const o of opacidades) expect(o).toBe("1 !important");
    const desfoques = [...folha.matchAll(/backdrop-filter:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(desfoques.length).toBeGreaterThan(0);
    for (const d of desfoques) expect(d).toBe("none !important");
  });
});

describe("F3: quem entra na família", () => {
  it("uma altura, uma forma, uma letra", () => {
    const forma = regraCom(".mk-ui-button", ".ds-botao,", ".tb-btn", "box-sizing") ?? todas.find((r) => /height: var\(--ds-h-botao\) !important/.test(r.corpo));
    expect(forma).toBeTruthy();
    const corpo = /** @type {{ corpo: string, seletor: string }} */ (forma).corpo;
    expect(corpo).toMatch(/height: var\(--ds-h-botao\) !important/);
    expect(corpo).toMatch(/min-height: var\(--ds-h-botao\) !important/);
    expect(corpo).toMatch(/border-radius: var\(--ds-r-pill\) !important/);
    expect(corpo).toMatch(/font-size: var\(--ds-t-botao-toque\) !important/);
    const seletor = /** @type {{ seletor: string }} */ (forma).seletor;
    for (const classe of [".mk-ui-button", ".ds-botao", ".tb-btn", ".mk-ll__btn", ".mk-editor-escolha__ok", ".mk-config-restore", ".mk-colcfg__restaurar", ".mk-dp-botao", ".mk-dp-hist__botao"]) {
      expect(seletor).toContain(classe);
    }
    // a barra de ferramentas da lista e os botões só de ícone do motor ficam de fora
    expect(seletor).toContain(".tb-btn:not(.tb-btn-icon):not(.mg-act-ic):not(.mg-toolbar *)");
  });

  it("os quatro papéis com os tokens do par Cancelar/Salvar", () => {
    const principal = todas.find((r) => r.seletor.includes(".ds-botao--principal,") && /--b1-btn-salvar-bg/.test(r.corpo));
    expect(principal?.corpo).toMatch(/background-image: var\(--b1-btn-salvar-grad\) !important/);
    expect(principal?.corpo).toMatch(/color: var\(--b1-btn-salvar-cor\) !important/);
    for (const classe of [".tb-btn:is(.tb-btn-green, .mg-act-salvar, .mg-act-novo)", ".mk-ll__btn--verde", ".mk-dp-botao--verde"]) expect(principal?.seletor).toContain(classe);

    const secundario = todas.find((r) => r.seletor.includes(".ds-botao--secundario,") && /--b1-btn-cancelar-bg/.test(r.corpo));
    expect(secundario?.corpo).toMatch(/border: 1px solid var\(--b1-btn-cancelar-borda\) !important/);
    for (const classe of [".mk-ll__btn--cinza", ".mk-config-restore", ".mk-colcfg__restaurar", ".mk-dp-botao--branco", ".mk-dp-hist__botao"]) expect(secundario?.seletor).toContain(classe);

    const perigo = todas.find((r) => r.seletor.includes(".ds-botao--perigo,") && /--ds-erro-fundo/.test(r.corpo));
    expect(perigo?.corpo).toMatch(/color: var\(--ds-erro\) !important/);
    expect(perigo?.corpo).toMatch(/border: 1px solid var\(--ds-erro-borda\) !important/);
    for (const classe of [".tb-btn.tb-btn-red", ".mk-ll__btn--ambar"]) expect(perigo?.seletor).toContain(classe);

    const texto = todas.find((r) => r.seletor.startsWith(":where(.ds-botao--texto):not(") && /transparent/.test(r.corpo));
    expect(texto?.corpo).toMatch(/color: var\(--ds-acento-texto\) !important/);
  });

  it("redondos: 44px para o `ds-botao--icone` e para os redondos que o sistema já tinha", () => {
    const icone = todas.find((r) => r.seletor.startsWith(":where(.ds-botao--icone):not("));
    expect(icone?.corpo).toMatch(/width: var\(--ds-h-icone\) !important/);
    expect(icone?.corpo).toMatch(/height: var\(--ds-h-icone\) !important/);
    const antigos = todas.find((r) => r.seletor.startsWith(":where(.mk-mhdr__round, .mk-sheet__close, .mk-sheet__new, .mk-ll-dlg__redondo):not("));
    expect(antigos?.corpo).toMatch(/width: var\(--ds-h-icone\) !important/);
    expect(antigos?.corpo).toMatch(/min-height: var\(--ds-h-icone\) !important/);
    const grande = todas.find((r) => r.seletor.startsWith(":where(.ds-botao--grande):not("));
    expect(grande?.corpo).toMatch(/height: var\(--ds-h-botao-grande\) !important/);
  });

  it("o desenho sobre o verde é escuro (o + e o ✓ das folhas)", () => {
    const verde = todas.find((r) => r.seletor.includes(".mk-sheet__new, .mk-btn-ok, .tb-btn.tb-btn-icon.tb-btn-green"));
    expect(verde?.corpo).toMatch(/color: var\(--ds-acento-sobre\) !important/);
  });
});

describe("F4: ao tocar e desativado", () => {
  const apertado = todas.filter((r) => r.seletor.includes(":active:not(:disabled)"));

  it("apertado: anel de luz e brilho, sem mexer na opacidade nem apagar o fundo", () => {
    expect(apertado.length).toBeGreaterThanOrEqual(4);
    const base = apertado.find((r) => /filter: brightness\(/.test(r.corpo));
    expect(base?.corpo).toMatch(/box-shadow: 0 0 0 6px var\(--ds-anel-neutro\), var\(--b1-btn-cancelar-sombra\) !important/);
    for (const classe of [".mk-ui-button", ".ds-botao", ".tb-btn:not(.mg-toolbar *)", ".mk-ll__btn", ".mk-sheet__new", ".mk-sheet__close", ".mk-mhdr__round", ".mk-ll-dlg__redondo", ".mk-dp-botao"]) {
      expect(base?.seletor).toContain(classe);
    }
    for (const r of apertado) expect(r.corpo, r.seletor).not.toMatch(/opacity|backdrop-filter/);
    const verde = apertado.find((r) => /var\(--ds-acento-anel\), var\(--b1-btn-salvar-sombra\)/.test(r.corpo));
    expect(verde?.seletor).toContain(".ds-botao--principal");
    const vermelho = apertado.find((r) => /var\(--ds-erro-anel\)/.test(r.corpo));
    expect(vermelho?.seletor).toContain(".ds-botao--perigo");
  });

  it("encolhe pela propriedade `scale`, sem !important (não briga com a animação dos cadastros)", () => {
    const encolhe = apertado.find((r) => /(?<![\w-])scale:/.test(r.corpo));
    expect(encolhe?.corpo.trim()).toBe("scale: 0.96;");
  });

  it("o + das listas não tem a transição trocada (o mesmo transform o esconde ao rolar): só ganha o anel e o brilho", () => {
    const comTransicao = todas.filter((r) => /(?<![\w-])transition(-duration|-timing-function)?:/.test(r.corpo));
    expect(comTransicao.length).toBeGreaterThanOrEqual(3);
    for (const r of comTransicao) expect(r.seletor, r.seletor).not.toContain(".mk-dial__fab");
    const verde = apertado.find((r) => /var\(--ds-acento-anel\), var\(--b1-btn-salvar-sombra\)/.test(r.corpo));
    expect(verde?.seletor).toContain(".mk-dial__fab");
    const brilho = apertado.find((r) => r.seletor.startsWith(":where(.mk-dial__fab):active"));
    expect(brilho?.corpo.trim()).toBe("filter: brightness(1.06) !important;");
    const aberto = apertado.find((r) => r.seletor.startsWith(":where(.mk-dial.is-open .mk-dial__fab):active"));
    expect(aberto?.corpo).toMatch(/box-shadow: 0 0 0 6px var\(--ds-anel-neutro\), var\(--ds-s-flutuante\) !important/);
    // nenhuma regra da folha mexe no transform (é dele a volta do botão ao rolar)
    for (const r of todas) expect(r.corpo, r.seletor).not.toMatch(/(?<![\w-])transform:/);
  });

  it("desativado é sólido: cinza do sistema, sem sombra", () => {
    const off = todas.find((r) => r.seletor.includes(":disabled:not(.ds-botao--texto)"));
    expect(off?.corpo).toMatch(/background-color: var\(--ds-botao-off\) !important/);
    expect(off?.corpo).toMatch(/color: var\(--ds-botao-off-texto\) !important/);
    expect(off?.corpo).toMatch(/box-shadow: none !important/);
    expect(off?.corpo).not.toMatch(/opacity/);
  });

  it("quem pediu menos movimento fica sem mola e sem encolher", () => {
    const calmo = todas.filter((r) => r.midia.includes("prefers-reduced-motion: reduce"));
    expect(calmo).toHaveLength(1);
    expect(calmo[0].corpo).toMatch(/transition: none !important/);
    expect(calmo[0].corpo).toMatch(/scale: none !important/);
  });
});

describe("F5: tokens", () => {
  const tokens = semComentario(ler("src/styles/ds-tokens.css"));
  const vezes = (/** @type {string} */ nome) => (tokens.match(new RegExp(`${nome}:`, "g")) ?? []).length;

  it("os de cor existem no claro e no escuro", () => {
    for (const nome of ["--ds-anel-neutro", "--ds-botao-off", "--ds-botao-off-texto"]) expect(vezes(nome), nome).toBe(2);
  });

  it("os de medida existem uma vez", () => {
    expect(tokens).toMatch(/--ds-t-botao-toque:15px;/);
    expect(tokens).toMatch(/--ds-h-botao-grande:56px;/);
  });

  it("todo token usado na folha existe (nos tokens do DS ou nos do par Cancelar/Salvar)", () => {
    const base1 = ler("src/styles/base1-design-tokens.css");
    for (const m of folha.matchAll(/var\((--[\w-]+)\)/g)) {
      const onde = m[1].startsWith("--b1-btn-") ? base1 : tokens;
      expect(onde.includes(`${m[1]}:`), m[1]).toBe(true);
    }
  });
});

/** Todos os `.jsx` de `src`, com o caminho a partir da raiz. */
function telas(dir = "src") {
  /** @type {string[]} */
  const lista = [];
  for (const e of fs.readdirSync(path.join(RAIZ, dir), { withFileTypes: true })) {
    const caminho = `${dir}/${e.name}`;
    if (e.isDirectory()) lista.push(...telas(caminho));
    else if (/\.jsx$/.test(e.name)) lista.push(caminho);
  }
  return lista;
}

/** As aberturas de `<Button …>` e `<button …>` de um arquivo. */
function aberturas(/** @type {string} */ texto) {
  /** @type {{ tag: string, abertura: string }[]} */
  const lista = [];
  const re = /<(Button|button)\b/g;
  let m;
  while ((m = re.exec(texto))) {
    let k = re.lastIndex;
    let chaves = 0;
    for (; k < texto.length; k += 1) {
      const c = texto[k];
      if (c === "{") chaves += 1;
      else if (c === "}") chaves -= 1;
      else if (c === ">" && chaves === 0 && texto[k - 1] !== "=") break;
    }
    lista.push({ tag: m[1], abertura: texto.slice(m.index, k + 1) });
  }
  return lista;
}

const COR_FIXA = /\bbg-(?:orange|amber|emerald|green|blue|red|indigo|purple|teal|sky|rose|yellow|lime|cyan|violet|fuchsia|pink)-[3-9]00\b|\bbg-\[#[0-9a-fA-F]{3,8}\]/;
const VERMELHO = /\bbg-red-[5-9]00\b/;
const PAPEL = /\bds-botao--(?:principal|secundario|perigo|texto)\b/;

describe("F6: travas de tela", () => {
  /** @type {Record<string, number>} */
  const vermelhoSemPapel = {};
  /** @type {Record<string, number>} */
  const soltoComCorFora = {};
  for (const arquivo of telas()) {
    for (const { tag, abertura } of aberturas(ler(arquivo))) {
      if (VERMELHO.test(abertura) && !PAPEL.test(abertura)) vermelhoSemPapel[arquivo] = (vermelhoSemPapel[arquivo] ?? 0) + 1;
      if (tag === "button" && COR_FIXA.test(abertura) && !/\bds-botao\b/.test(abertura)) soltoComCorFora[arquivo] = (soltoComCorFora[arquivo] ?? 0) + 1;
    }
  }

  it("botão vermelho diz o papel (sem papel viraria a ação verde no celular); a lista só diminui", () => {
    expect(vermelhoSemPapel).toEqual({
      // o filtro ligado da barra antiga do registro (só no computador; no celular é o escolhido cinza)
      "src/components/lotes/LegacyRecordToolbar.jsx": 1,
      // o ✕ pequeno sobre a miniatura da foto
      "src/components/mapa/AcoesTarefa.jsx": 1,
      "src/components/mapa/ComentariosTarefa.jsx": 1,
    });
  });

  it("<button> solto com cor fixa leva `ds-botao`; a lista só diminui", () => {
    expect(soltoComCorFora).toEqual({
      // a chave e a aba do configurador de layout (computador)
      "src/components/dynamic/LayoutConfiguratorDialog.jsx": 2,
      // as abas da ficha antiga
      "src/components/lotes/LegacyTabs.jsx": 1,
      // o ✕ pequeno sobre a miniatura da foto
      "src/components/mapa/AcoesTarefa.jsx": 1,
      "src/components/mapa/ComentariosTarefa.jsx": 1,
      // o ✕ de dentro da etiqueta do responsável
      "src/components/mapa/FormularioTarefaMapa.jsx": 1,
    });
  });

  it.each([
    ["src/components/financeiroGestao/DialogosLancamento.jsx", "BOTAO_PRIMARIO", "ds-botao ds-botao--principal"],
    ["src/components/financeiroGestao/DialogosLancamento.jsx", "BOTAO_PERIGO", "ds-botao ds-botao--perigo"],
    ["src/components/financeiroGestao/DialogosLancamento.jsx", "BOTAO_SECUNDARIO", "ds-botao ds-botao--secundario"],
    ["src/components/financeiroGestao/SecoesLancamento.jsx", "BOTAO_LINHA", "ds-botao ds-botao--secundario"],
    ["src/components/financeiroGestao/SecoesLancamento.jsx", "BOTAO_REMOVER", "ds-botao ds-botao--icone ds-botao--perigo"],
    ["src/components/financeiroGestao/SecoesLancamento.jsx", "BOTAO_ICONE", "ds-botao ds-botao--icone ds-botao--secundario"],
    ["src/components/financeiroGestao/ConsultaLancamento.jsx", "BOTAO", "ds-botao "],
    ["src/components/modelos-processo/FormularioModeloProcesso.jsx", "BOTAO_REMOVER", "ds-botao ds-botao--icone ds-botao--perigo"],
    ["src/components/modelos-processo/FormularioModeloProcesso.jsx", "BOTAO_ICONE", "ds-botao ds-botao--icone ds-botao--secundario"],
    ["src/components/processos-area/SecoesRecursos.jsx", "BOTAO_TIRAR", "ds-botao ds-botao--icone ds-botao--perigo"],
    ["src/components/offline/FilaDeEnvio.jsx", "ACAO", "ds-botao "],
  ])("%s: %s leva a família", (arquivo, constante, classes) => {
    const m = ler(arquivo).match(new RegExp(`const ${constante}\\s*=\\s*(?:\\n\\s*)?(["'\`])([^"'\`]*)\\1`));
    expect(m, `${arquivo}: ${constante}`).toBeTruthy();
    expect(/** @type {RegExpMatchArray} */ (m)[2].startsWith(classes)).toBe(true);
  });

  it("os botões do motor (`tb-btn`) das telas de processo e de patrimônio continuam sendo os do motor", () => {
    expect(ler("src/components/patrimonio/DialogosAbastecimento.jsx")).toMatch(/BOTAO_PRIMARIO = "tb-btn tb-btn-green"/);
    expect(ler("src/components/processos-area/DialogosEtapa.jsx")).toMatch(/const BOTAO = `tb-btn \$\{BOTAO_TOQUE\}`/);
  });

  it("a ação flutuante do mapa e a do login são o principal", () => {
    expect(ler("src/pages/MapaGeral.jsx")).toMatch(/className="mk-mapa-nova-tarefa ds-botao ds-botao--principal"/);
    expect(ler("src/components/auth/NativeLoginForm.jsx")).toMatch(/ds-botao ds-botao--principal/);
  });

  it("os botões de liga/desliga dizem o estado (`aria-pressed`), que é o que pinta o escolhido", () => {
    expect(ler("src/components/mapa/CapturaGPSPoligono.jsx")).toMatch(/aria-pressed=\{basemapId === BASEMAP_IDS\.SATELITE\}/);
    expect(ler("src/components/lotes/LegacyRecordToolbar.jsx")).toMatch(/aria-pressed=\{Boolean\(filterOpen \|\| filterActive\)\}/);
    const escolhido = todas.find((r) => r.seletor.includes('[aria-pressed="true"], [aria-checked="true"]'));
    expect(escolhido?.corpo).toMatch(/background-color: var\(--ds-superficie-3\) !important/);
    const mapa = todas.find((r) => r.seletor.startsWith(':where(.ds-botao--mapa)[aria-pressed="true"]'));
    expect(mapa?.corpo).toMatch(/background-color: var\(--ds-acento\) !important/);
  });
});
