// @vitest-environment jsdom
/**
 * D-PROD-469 — No iPhone, o seletor de data do sistema abre e não fecha sozinho.
 *   T1: o campo de data do sistema fica ao lado do campo de texto, no mesmo contêiner (não solto no fim da página),
 *       em cima dele e invisível, mesmo com regra de formulário pegando `input`.
 *   T2: dentro de uma janela que prende o foco (como as janelas de lançamento), o foco fica no campo de data do
 *       sistema: a janela não o puxa de volta.
 *   T3: se o foco abriu o seletor, ele não é pedido de novo (`showPicker()` não é chamado); só sem foco ele é pedido.
 *   T4: outra data, em outro contêiner, leva o campo do sistema junto, e a data escolhida volta para o campo certo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cap = { platform: "ios" };
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => cap.platform !== "web", getPlatform: () => cap.platform },
}));

const { ligarDataNativaIos } = await import("@/lib/nativo/dataNativaIos");

function toque(el, tipo, x = 50, y = 20) {
  const e = new Event(tipo, { bubbles: true, cancelable: true });
  const pontos = [{ clientX: x, clientY: y }];
  Object.defineProperty(e, "changedTouches", { value: pontos });
  Object.defineProperty(e, "touches", { value: tipo === "touchend" ? [] : pontos });
  el.dispatchEvent(e);
  return e;
}
const tocar = (el) => {
  toque(el, "touchstart");
  return toque(el, "touchend");
};

const nativo = () => document.querySelector('input[type="date"]');
let desligar = () => {};
let soltarArmadilha = () => {};

/** Uma janela que prende o foco: foco fora dela volta para o último elemento de dentro (como a janela modal). */
function prenderFocoEm(janela) {
  let ultimo = janela.querySelector("input");
  const aoFocar = (e) => {
    if (janela.contains(e.target)) ultimo = e.target;
    else ultimo?.focus();
  };
  document.addEventListener("focusin", aoFocar);
  return () => document.removeEventListener("focusin", aoFocar);
}

beforeEach(() => {
  cap.platform = "ios";
  document.head.innerHTML = "<style>.form input{opacity:1!important;position:static!important}</style>";
  document.body.innerHTML =
    '<div class="form" role="dialog" id="janela">' +
    '<input id="nome">' +
    '<div class="relative" id="caixa1"><input class="mg-dp-field" id="d1" value="05/03/2026"><button class="mg-dp-icon">i</button></div>' +
    '<div class="relative" id="caixa2"><input class="mg-dp-field" id="d2" value=""><button class="mg-dp-icon">i</button></div>' +
    "</div>";
});
afterEach(() => {
  desligar();
  desligar = () => {};
  soltarArmadilha();
  soltarArmadilha = () => {};
  delete HTMLInputElement.prototype.showPicker;
  vi.restoreAllMocks();
});

describe("O seletor de data do iPhone não fecha sozinho (D-PROD-469)", () => {
  it("T1: o campo de data do sistema fica no contêiner do campo, em cima dele e invisível", () => {
    desligar = ligarDataNativaIos(document);
    tocar(document.getElementById("d1"));
    const data = nativo();
    expect(data.parentElement).toBe(document.getElementById("caixa1"));
    expect(data.parentElement).not.toBe(document.body);
    expect(data.style.getPropertyValue("position")).toBe("absolute");
    expect(data.style.getPropertyPriority("position")).toBe("important");
    expect(data.style.getPropertyValue("opacity")).toBe("0");
    expect(data.style.getPropertyPriority("opacity")).toBe("important");
    expect(data.style.getPropertyValue("pointer-events")).toBe("none");
    expect(data.style.getPropertyValue("font-size")).toBe("16px");
  });

  it("T2: numa janela que prende o foco, o foco fica no campo de data do sistema", () => {
    soltarArmadilha = prenderFocoEm(document.getElementById("janela"));
    desligar = ligarDataNativaIos(document);
    document.getElementById("nome").focus();
    tocar(document.getElementById("d1"));
    expect(document.activeElement).toBe(nativo());
  });

  it("T3: com o foco no campo do sistema, o seletor não é pedido de novo; sem foco, é pedido", () => {
    HTMLInputElement.prototype.showPicker = vi.fn();
    desligar = ligarDataNativaIos(document);
    tocar(document.getElementById("d1"));
    expect(document.activeElement).toBe(nativo());
    expect(HTMLInputElement.prototype.showPicker).not.toHaveBeenCalled();

    document.getElementById("nome").focus();
    vi.spyOn(HTMLInputElement.prototype, "focus").mockImplementation(() => {});
    tocar(document.getElementById("d2"));
    expect(HTMLInputElement.prototype.showPicker).toHaveBeenCalledTimes(1);
  });

  it("T4: outra data leva o campo do sistema junto e a data volta para o campo certo", () => {
    desligar = ligarDataNativaIos(document);
    tocar(document.getElementById("d1"));
    tocar(document.getElementById("d2"));
    const data = nativo();
    expect(document.querySelectorAll('input[type="date"]')).toHaveLength(1);
    expect(data.parentElement).toBe(document.getElementById("caixa2"));
    data.value = "2026-07-09";
    data.dispatchEvent(new Event("change"));
    expect(document.getElementById("d2").value).toBe("09/07/2026");
    expect(document.getElementById("d1").value).toBe("05/03/2026");
  });
});
