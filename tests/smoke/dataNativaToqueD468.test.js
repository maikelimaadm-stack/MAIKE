// @vitest-environment jsdom
/**
 * D-PROD-468 — No iPhone, tocar numa data abre o seletor de data do sistema, sem teclado e sem o calendário do app.
 *   T1: o toque curto no campo é barrado no fim do toque (touchend) e o campo de data do sistema recebe o foco, com o
 *       valor, o mínimo e o máximo do campo. O campo de texto fica sem foco (sem teclado).
 *   T2: o click sintético que o iPhone manda depois do toque é engolido: não chega ao React nem reabre o seletor.
 *   T3: o foco vai para o campo de data mesmo sem showPicker() (no iPhone ele não abre o seletor).
 *   T4: arrastar (rolar a tela) começando numa data não abre nada.
 *   T5: campo já focado deixa digitar; fora do iOS e depois de desligar, o toque passa livre.
 *   T6: a data escolhida volta para o campo como dd/mm/aaaa.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cap = { platform: "ios" };
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => cap.platform !== "web", getPlatform: () => cap.platform },
}));

const { ligarDataNativaIos } = await import("@/lib/nativo/dataNativaIos");

/** Dispara um evento de toque com o ponto do dedo (o jsdom não monta Touch). */
function toque(el, tipo, x = 50, y = 20) {
  const e = new Event(tipo, { bubbles: true, cancelable: true });
  const pontos = [{ clientX: x, clientY: y }];
  Object.defineProperty(e, "changedTouches", { value: pontos });
  Object.defineProperty(e, "touches", { value: tipo === "touchend" ? [] : pontos });
  el.dispatchEvent(e);
  return e;
}

const nativo = () => document.querySelector('input[type="date"]');
let desligar = () => {};

beforeEach(() => {
  cap.platform = "ios";
  document.body.innerHTML =
    '<input id="outro"><div><input class="mg-dp-field" value="05/03/2026" data-min="2026-01-01" data-max="2026-12-31"><button class="mg-dp-icon">i</button></div>';
});
afterEach(() => {
  desligar();
  desligar = () => {};
  delete HTMLInputElement.prototype.showPicker;
  vi.restoreAllMocks();
});

describe("Data do sistema no toque do iPhone (D-PROD-468)", () => {
  it("T1: toque curto no campo barra o foco do texto e foca o campo de data do sistema", () => {
    HTMLInputElement.prototype.showPicker = vi.fn();
    desligar = ligarDataNativaIos(document);
    const campo = document.querySelector(".mg-dp-field");
    document.getElementById("outro").focus(); // teclado aberto em outro campo
    toque(campo, "touchstart");
    const fim = toque(campo, "touchend");
    expect(fim.defaultPrevented).toBe(true);
    const data = nativo();
    expect(data).toBeTruthy();
    expect(document.activeElement).toBe(data);
    expect(document.activeElement).not.toBe(campo);
    expect(data.value).toBe("2026-03-05");
    expect(data.min).toBe("2026-01-01");
    expect(data.max).toBe("2026-12-31");
    expect(data.style.fontSize).toBe("16px");
  });

  it("T2: o click que vem depois do toque não chega ao React nem reabre", () => {
    HTMLInputElement.prototype.showPicker = vi.fn();
    desligar = ligarDataNativaIos(document);
    const aoClickReact = vi.fn();
    document.body.addEventListener("click", aoClickReact);
    const icone = document.querySelector(".mg-dp-icon");
    toque(icone, "touchstart");
    toque(icone, "touchend");
    const clique = new MouseEvent("click", { bubbles: true, cancelable: true });
    icone.dispatchEvent(clique);
    expect(clique.defaultPrevented).toBe(true);
    expect(aoClickReact).not.toHaveBeenCalled();
    // o foco abriu o seletor: ele não é pedido de novo, nem pelo toque nem pelo click (D-PROD-469)
    expect(HTMLInputElement.prototype.showPicker).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(nativo());
  });

  it("T3: sem showPicker o foco ainda vai para o campo de data", () => {
    desligar = ligarDataNativaIos(document);
    const icone = document.querySelector(".mg-dp-icon");
    toque(icone, "touchstart");
    toque(icone, "touchend");
    expect(document.activeElement).toBe(nativo());
  });

  it("T4: arrastar começando numa data não abre nada", () => {
    desligar = ligarDataNativaIos(document);
    const campo = document.querySelector(".mg-dp-field");
    toque(campo, "touchstart", 50, 20);
    toque(campo, "touchmove", 50, 60);
    const fim = toque(campo, "touchend", 50, 60);
    expect(fim.defaultPrevented).toBe(false);
    expect(nativo()).toBeNull();
  });

  it("T5: campo focado deixa digitar; fora do iOS e desligado, o toque passa", () => {
    desligar = ligarDataNativaIos(document);
    const campo = document.querySelector(".mg-dp-field");
    campo.focus();
    toque(campo, "touchstart");
    expect(toque(campo, "touchend").defaultPrevented).toBe(false);
    campo.blur();
    desligar();
    desligar = () => {};
    toque(campo, "touchstart");
    expect(toque(campo, "touchend").defaultPrevented).toBe(false);
    cap.platform = "web";
    desligar = ligarDataNativaIos(document);
    toque(campo, "touchstart");
    expect(toque(campo, "touchend").defaultPrevented).toBe(false);
    expect(nativo()).toBeNull();
  });

  it("T6: a data escolhida volta para o campo como dd/mm/aaaa", () => {
    desligar = ligarDataNativaIos(document);
    const campo = document.querySelector(".mg-dp-field");
    const aoInput = vi.fn();
    campo.addEventListener("input", aoInput);
    toque(campo, "touchstart");
    toque(campo, "touchend");
    const data = nativo();
    data.value = "2026-07-09";
    data.dispatchEvent(new Event("change"));
    expect(campo.value).toBe("09/07/2026");
    expect(aoInput).toHaveBeenCalled();
  });
});
