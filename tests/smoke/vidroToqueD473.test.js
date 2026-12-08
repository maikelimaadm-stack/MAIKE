// @vitest-environment jsdom
/**
 * D-PROD-473 — vidro e toque no estilo do iPhone em todos os aparelhos (app do iPhone, app do Android e site).
 *   T1: o iPhone (4 núcleos informados, sem memória informada) e o Android de 6 GB (informa 4) têm vidro; só até 2
 *       é aparelho fraco. Antes (até 4) o iPhone ficava sem vidro nenhum.
 *   T2: tokens das opções (claro e escuro), do desfoque e da mola; os três casos sem vidro trocam também os novos.
 *   T3: vidro nas opções (menus, popovers, listas, calendário), na folha de baixo e nas janelas; o desenho sólido
 *       antigo dessas famílias não volta a ganhar delas.
 *   T4: abrir com mola: as opções surgem do ponto de onde abriram e somem rápido; só `scale` e `opacity` mexem;
 *       nada anima com "reduzir movimento"; a lista do <Select> no celular continua subindo como folha.
 *   T5: toque dos botões (dedo, mouse, caneta): aperta, solta e volta; o dedo espera um instante (rolar não aperta);
 *       botão grande encolhe menos; desligado, campos, itens de menu/lista, abas e interruptores ficam fora.
 *   T6: ligado na abertura (iniciarTema), sem perguntar pela plataforma (R14).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aparelhoSemVidro } from "@/lib/tema";
import { ESPERA_DEDO_MS, VOLTA_MS, botaoDoToque, ligarToque } from "@/lib/tema/toque";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = ler("src/styles/ds-tokens.css");
const vidro = semComentario(ler("src/styles/ds-vidro.css"));
const movimento = semComentario(ler("src/styles/ds-movimento.css"));

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36";

describe("T1: quem tem vidro", () => {
  it("iPhone e Android de 6 GB têm vidro; só até 2 é fraco", () => {
    expect(aparelhoSemVidro({ hardwareConcurrency: 4, userAgent: IPHONE })).toBe(false);
    expect(aparelhoSemVidro({ deviceMemory: 4, hardwareConcurrency: 8, userAgent: ANDROID })).toBe(false);
    expect(aparelhoSemVidro({ deviceMemory: 2, hardwareConcurrency: 8, userAgent: ANDROID })).toBe(true);
    expect(aparelhoSemVidro({ hardwareConcurrency: 2 })).toBe(true);
  });
});

describe("T2: tokens", () => {
  it("vidro das opções no claro e no escuro, desfoque e mola", () => {
    const escuro = tokens.slice(tokens.indexOf('[data-tema="escuro"]'));
    // D-PROD-478: o vidro das opções ficou mais líquido (mais translúcido, desfoque mais forte)
    expect(tokens).toMatch(/--ds-vidro-menu:rgba\(255,255,255,\.68\)/);
    expect(escuro).toMatch(/--ds-vidro-menu:rgba\(30,30,29,\.66\)/);
    expect(tokens).toMatch(/--ds-blur-menu:blur\(30px\) saturate\(200%\)/);
    for (const t of ["--ds-mola:", "--ds-mola-suave:", "--ds-dur-abrir:", "--ds-dur-fechar:", "--ds-dur-apertar:", "--ds-dur-soltar:"]) {
      expect(tokens).toContain(t);
    }
  });
  it("sem vidro (aparelho fraco, sem desfoque, menos transparência): as opções ficam sólidas", () => {
    expect(vidro.match(/--ds-vidro-menu: var\(--ds-superficie\);/g)).toHaveLength(3);
    expect(vidro.match(/--ds-blur-menu: none;/g)).toHaveLength(3);
  });
});

describe("T3: onde está o vidro", () => {
  it("opções, folha de baixo e janelas", () => {
    const so = vidro.replace(/\s+/g, " ");
    for (const familia of [".mk-menu", ".mk-topnav-sub", ".mg-b1-glass-pop", ".fpc--pop", ".cadastro-b1.b1-calendario", ".mk-sel-pop.b1-lista-pop"]) {
      expect(so).toContain(familia);
    }
    expect(so).toMatch(/background: var\(--ds-vidro-menu\) !important; background-color: var\(--ds-vidro-menu\) !important; -webkit-backdrop-filter: var\(--ds-blur-menu\) !important; backdrop-filter: var\(--ds-blur-menu\) !important;/);
    expect(so).toMatch(/:where\(\.mk-select\)[^{]*\{ background: var\(--ds-vidro-menu\) !important;/);
    expect(so).toMatch(/:where\(\.mk-sheet, \.ds-janela\)[^{]*\{ background: var\(--ds-vidro-forte\) !important; background-color: var\(--ds-vidro-forte\) !important; -webkit-backdrop-filter: var\(--ds-blur\) !important;/);
    expect(ler("src/components/ui/popover.jsx")).toMatch(/bg-\[color:var\(--ds-vidro-menu\)\].*\[backdrop-filter:var\(--ds-blur-menu\)\]/);
  });
  it("o desenho sólido das opções saiu de ds-navegacao.css e ds-campos.css (campos e buscas continuam sólidos)", () => {
    expect(semComentario(ler("src/styles/ds-navegacao.css"))).not.toMatch(/backdrop-filter:\s*none/);
    const campos = semComentario(ler("src/styles/ds-campos.css"));
    for (const familia of [":where(.mk-select)", ":where(.mk-sel-pop.b1-lista-pop)"]) {
      const i = campos.indexOf(familia);
      expect(i).toBeGreaterThan(0);
      const corpo = campos.slice(i, campos.indexOf("}", i));
      expect(corpo).not.toMatch(/background(-color)?:\s*var\(--ds-superficie\)/);
      expect(corpo).not.toMatch(/backdrop-filter:\s*none/);
    }
  });
});

describe("T4: abrir com mola", () => {
  it("importado depois do vidro e antes da ponte dos tokens antigos", () => {
    const imports = [...ler("src/index.css").matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    const i = imports.indexOf("./styles/ds-movimento.css");
    expect(i).toBeGreaterThan(imports.indexOf("./styles/ds-vidro.css"));
    expect(i).toBeLessThan(imports.indexOf("./styles/ds-legado.css"));
  });
  it("as opções abrem do ponto de origem como gota (D-PROD-478) e fecham rápido; só scale e opacity", () => {
    expect(movimento).toMatch(/transform-origin: var\(--radix-popper-transform-origin, 50% 0\);\s*animation: ds-gota-abrir var\(--ds-dur-gota\) var\(--ds-curva-gota\) both !important;/);
    expect(movimento).toMatch(/\[data-state="closed"\][^{]*\{\s*animation: ds-gota-fechar var\(--ds-dur-gota-fechar\)/);
    const quadros = [...movimento.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
    expect(quadros).toMatch(/scale:/);
    expect(quadros).not.toMatch(/\btransform:/);
  });
  it("a lista do <Select> só abre com mola fora do celular (no celular ela sobe como folha)", () => {
    const sem640 = movimento.slice(0, movimento.indexOf("@media (min-width: 640px)"));
    expect(sem640).not.toMatch(/\.mk-select[,)]/);
    expect(movimento.slice(movimento.indexOf("@media (min-width: 640px)"))).toMatch(/:where\(\.mk-select\)/);
  });
  it("com reduzir movimento, nada anima", () => {
    const i = movimento.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(i).toBeGreaterThan(0);
    expect(movimento.slice(i)).toMatch(/\[data-ds-toque\][\s\S]*animation: none !important;/);
  });
});

/** Evento de ponteiro (o jsdom não monta PointerEvent). */
function ponteiro(el, tipo, pointerType = "mouse") {
  const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, button: 0 });
  Object.defineProperty(e, "pointerType", { value: pointerType });
  el.dispatchEvent(e);
}

describe("T5: toque dos botões", () => {
  let desligar = () => {};
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <button id="b">Salvar</button>
      <button id="off" disabled>Off</button>
      <div role="button" id="linha"><input id="caixa" type="checkbox"></div>
      <div role="menuitem" id="item">Item</div>
      <button role="tab" id="aba">Aba</button>
      <div data-sem-toque><button id="sem">Sem</button></div>
      <button id="grande">Grande</button>`;
    const grande = /** @type {HTMLElement} */ (document.getElementById("grande"));
    grande.getBoundingClientRect = () => /** @type {DOMRect} */ ({ width: 360, height: 48, top: 0, left: 0, right: 360, bottom: 48, x: 0, y: 0, toJSON() {} });
    Object.defineProperty(window, "innerWidth", { value: 393, configurable: true });
    desligar = ligarToque(document);
  });
  afterEach(() => {
    desligar();
    vi.useRealTimers();
  });
  const estado = (id) => document.getElementById(id)?.getAttribute("data-ds-toque");

  it("mouse: aperta na hora, solta e volta", () => {
    ponteiro(document.getElementById("b"), "pointerdown");
    expect(estado("b")).toBe("aperta");
    ponteiro(document.getElementById("b"), "pointerup");
    expect(estado("b")).toBe("solta");
    vi.advanceTimersByTime(VOLTA_MS + 1);
    expect(estado("b")).toBeNull();
  });
  it("dedo: espera um instante; rolar (cancelar) antes não aperta; toque rápido mostra a volta", () => {
    const b = document.getElementById("b");
    ponteiro(b, "pointerdown", "touch");
    expect(estado("b")).toBeNull();
    ponteiro(b, "pointercancel", "touch");
    vi.advanceTimersByTime(ESPERA_DEDO_MS + 5);
    expect(estado("b")).toBeNull();

    ponteiro(b, "pointerdown", "touch");
    ponteiro(b, "pointerup", "touch");
    expect(estado("b")).toBe("solta");

    vi.advanceTimersByTime(VOLTA_MS + 1);
    ponteiro(b, "pointerdown", "touch");
    vi.advanceTimersByTime(ESPERA_DEDO_MS + 5);
    expect(estado("b")).toBe("aperta");
  });
  it("botão grande encolhe menos", () => {
    ponteiro(document.getElementById("grande"), "pointerdown");
    expect(estado("grande")).toBe("aperta");
    expect(document.getElementById("grande").hasAttribute("data-ds-toque-leve")).toBe(true);
    expect(document.getElementById("b").hasAttribute("data-ds-toque-leve")).toBe(false);
  });
  it("fora: desligado, campo dentro do botão, item de menu, aba e data-sem-toque", () => {
    for (const id of ["off", "caixa", "item", "aba", "sem"]) {
      ponteiro(document.getElementById(id), "pointerdown");
      expect(estado(id)).toBeNull();
      expect(estado("linha")).toBeNull();
    }
    expect(botaoDoToque(document.getElementById("linha"))).toBe(document.getElementById("linha"));
  });
});

describe("T6: ligado na abertura, igual em todos os aparelhos", () => {
  it("iniciarTema liga o toque; nada pergunta pela plataforma", () => {
    expect(ler("src/lib/tema/index.js")).toMatch(/ligado = true;[\s\S]*ligarToque\(document\);/);
    expect(ler("src/main.jsx")).toMatch(/iniciarTema\(\)/);
    const codigo = ler("src/lib/tema/toque.js") + movimento;
    expect(codigo).not.toMatch(/Capacitor|getPlatform|ehIos|isNativePlatform|plataforma-ios/);
  });
});
