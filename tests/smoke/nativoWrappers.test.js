// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const cap = { native: false, platform: "web" };
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => cap.native, getPlatform: () => cap.platform },
}));
const Dialog = { confirm: vi.fn(), alert: vi.fn(), prompt: vi.fn() };
vi.mock("@capacitor/dialog", () => ({ Dialog }));
const ActionSheet = { showActions: vi.fn() };
vi.mock("@capacitor/action-sheet", () => ({
  ActionSheet,
  ActionSheetButtonStyle: { Default: "DEFAULT", Destructive: "DESTRUCTIVE", Cancel: "CANCEL" },
}));
const Haptics = { impact: vi.fn(async () => {}), selectionChanged: vi.fn(async () => {}), notification: vi.fn(async () => {}) };
vi.mock("@capacitor/haptics", () => ({
  Haptics,
  ImpactStyle: { Light: "LIGHT" },
  NotificationType: { Success: "SUCCESS" },
}));

const { confirmarNativo, avisarNativo, perguntarNativo } = await import("@/lib/nativo/dialogoNativo");
const { escolherOpcaoNativaIos, ehIos } = await import("@/lib/nativo/escolhaNativaIos");
const { hapticaLeve, hapticaSucesso, ligarHapticaIos } = await import("@/lib/nativo/hapticaIos");
const { ligarDataNativaIos } = await import("@/lib/nativo/dataNativaIos");
const { ligarComportamentoNativoIos } = await import("@/lib/nativo/comportamentoNativoIos");
const { confirmar } = await import("@/lib/maikeConfirmar");

beforeEach(() => {
  cap.native = false;
  cap.platform = "web";
  vi.clearAllMocks();
  document.body.innerHTML = "";
});
afterEach(() => vi.restoreAllMocks());

describe("dialogoNativo", () => {
  it("nativo usa o plugin com título MAK Gestão", async () => {
    cap.native = true;
    Dialog.confirm.mockResolvedValue({ value: true });
    await expect(confirmarNativo({ mensagem: "Ok?" })).resolves.toBe(true);
    expect(Dialog.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "MAK Gestão", okButtonTitle: "OK", cancelButtonTitle: "Cancelar" }));
    Dialog.prompt.mockResolvedValue({ value: "x", cancelled: false });
    await expect(perguntarNativo({ mensagem: "Nome?", valorInicial: "a" })).resolves.toBe("x");
    await avisarNativo({ mensagem: "Oi" });
    expect(Dialog.alert).toHaveBeenCalledWith(expect.objectContaining({ title: "MAK Gestão" }));
  });
  it("nativo: falha do plugin resolve cancelado, sem window.confirm", async () => {
    cap.native = true;
    window.confirm = vi.fn(() => true);
    Dialog.confirm.mockRejectedValue(new Error("x"));
    Dialog.prompt.mockRejectedValue(new Error("x"));
    await expect(confirmarNativo({ mensagem: "?" })).resolves.toBe(false);
    await expect(perguntarNativo({ mensagem: "?" })).resolves.toBeNull();
    expect(window.confirm).not.toHaveBeenCalled();
  });
  it("web usa window.confirm/alert/prompt", async () => {
    window.confirm = vi.fn(() => true);
    window.alert = vi.fn();
    window.prompt = vi.fn(() => "v");
    await expect(confirmarNativo({ mensagem: "?" })).resolves.toBe(true);
    await avisarNativo({ mensagem: "a" });
    await expect(perguntarNativo({ mensagem: "p", valorInicial: "i" })).resolves.toBe("v");
    expect(window.prompt).toHaveBeenCalledWith("p", "i");
    expect(Dialog.confirm).not.toHaveBeenCalled();
  });
  it("confirmar() do maikeConfirmar usa o plugin no app e window.confirm na web", async () => {
    cap.native = true;
    Dialog.confirm.mockResolvedValue({ value: false });
    await expect(confirmar({ titulo: "T", descricao: "D" })).resolves.toBe(false);
    expect(Dialog.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "T", message: "D" }));
    cap.native = false;
    window.confirm = vi.fn(() => true);
    await expect(confirmar({ descricao: "D" })).resolves.toBe(true);
  });
});

describe("escolhaNativaIos", () => {
  const opcoes = [{ valor: "a", rotulo: "A" }, { valor: "b", rotulo: "B", destrutivo: true }];
  it("iOS devolve o valor escolhido; cancelar = escolheu false", async () => {
    cap.platform = "ios";
    expect(ehIos()).toBe(true);
    ActionSheet.showActions.mockResolvedValueOnce({ index: 1 });
    await expect(escolherOpcaoNativaIos({ titulo: "T", opcoes })).resolves.toEqual({ escolheu: true, valor: "b" });
    ActionSheet.showActions.mockResolvedValueOnce({ index: 2 });
    await expect(escolherOpcaoNativaIos({ opcoes })).resolves.toEqual({ escolheu: false });
  });
  it("android/web não abre nada", async () => {
    for (const p of ["android", "web"]) {
      cap.platform = p;
      await expect(escolherOpcaoNativaIos({ opcoes })).resolves.toEqual({ escolheu: false });
    }
    expect(ActionSheet.showActions).not.toHaveBeenCalled();
  });
});

describe("hapticaIos", () => {
  it("só no iOS", async () => {
    await hapticaLeve();
    expect(Haptics.impact).not.toHaveBeenCalled();
    cap.platform = "ios";
    await hapticaLeve();
    await hapticaSucesso();
    expect(Haptics.impact).toHaveBeenCalledWith({ style: "LIGHT" });
    expect(Haptics.notification).toHaveBeenCalledWith({ type: "SUCCESS" });
  });
  it("clique em Salvar/switch dispara; outro botão não; android não liga", () => {
    cap.platform = "android";
    expect(ligarHapticaIos(document)).toBeTypeOf("function");
    document.body.innerHTML = '<button id="s"><span>Salvar tudo</span></button><button id="o">Cancelar</button><button id="w" role="switch"></button>';
    document.querySelector("#s span").click();
    expect(Haptics.impact).not.toHaveBeenCalled();
    cap.platform = "ios";
    const off = ligarHapticaIos(document);
    document.querySelector("#s span").click();
    document.querySelector("#o").click();
    expect(Haptics.impact).toHaveBeenCalledTimes(1);
    document.querySelector("#w").click();
    expect(Haptics.selectionChanged).toHaveBeenCalledTimes(1);
    off();
  });
});

describe("dataNativaIos", () => {
  const monta = () => {
    document.body.innerHTML =
      '<div><input class="mg-dp-field" value="05/03/2026" data-min="2026-01-01" data-max="2026-12-31"><button class="mg-dp-icon">i</button></div>';
  };
  it("iOS: toque no ícone abre o nativo e change escreve dd/mm/aaaa", () => {
    cap.platform = "ios";
    monta();
    const campo = document.querySelector(".mg-dp-field");
    const aoInput = vi.fn();
    campo.addEventListener("input", aoInput);
    const aoClickReact = vi.fn();
    document.body.addEventListener("click", aoClickReact);
    HTMLInputElement.prototype.showPicker = vi.fn();
    const off = ligarDataNativaIos(document);
    document.querySelector(".mg-dp-icon").click();
    const nativo = document.querySelector('input[type="date"]');
    expect(nativo).toBeTruthy();
    expect(nativo.min).toBe("2026-01-01");
    expect(nativo.max).toBe("2026-12-31");
    expect(nativo.value).toBe("2026-03-05");
    // abre pelo foco no campo de data do sistema; com o foco, o seletor não é pedido de novo (D-PROD-469)
    expect(document.activeElement).toBe(nativo);
    expect(HTMLInputElement.prototype.showPicker).not.toHaveBeenCalled();
    expect(aoClickReact).not.toHaveBeenCalled();
    nativo.value = "2026-07-09";
    nativo.dispatchEvent(new Event("change"));
    expect(campo.value).toBe("09/07/2026");
    expect(aoInput).toHaveBeenCalled();
    off();
    expect(document.querySelector('input[type="date"]')).toBeNull();
    delete HTMLInputElement.prototype.showPicker;
  });
  it("campo já focado deixa digitar; fora do iOS não intercepta", () => {
    cap.platform = "ios";
    monta();
    HTMLInputElement.prototype.showPicker = vi.fn();
    const off = ligarDataNativaIos(document);
    const campo = document.querySelector(".mg-dp-field");
    campo.focus();
    campo.click();
    expect(HTMLInputElement.prototype.showPicker).not.toHaveBeenCalled();
    off();
    cap.platform = "web";
    ligarDataNativaIos(document);
    document.querySelector(".mg-dp-icon").click();
    expect(HTMLInputElement.prototype.showPicker).not.toHaveBeenCalled();
    delete HTMLInputElement.prototype.showPicker;
  });
  it("ponto de entrada só liga no iOS", () => {
    const add = vi.spyOn(document, "addEventListener");
    ligarComportamentoNativoIos()();
    expect(add).not.toHaveBeenCalled();
    cap.platform = "ios";
    ligarComportamentoNativoIos()();
    expect(add).toHaveBeenCalled();
  });
});
