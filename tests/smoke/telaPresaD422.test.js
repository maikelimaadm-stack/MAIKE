/**
 * D-PROD-422 — a raiz da página nunca fica rolada.
 *  TP1. `zerarRaizes` devolve html, body e #root ao zero; `editandoTexto` só conta campos que abrem teclado.
 *  TP2. A guarda: a raiz empurrada volta ao zero; com um campo de texto em uso espera ele perder o foco.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { editandoTexto, prenderTela, raizesDaTela, zerarRaizes } from "@/lib/app/telaPresa";

/** jsdom não guarda scrollTop: um valor que se pode ler e escrever. */
function rolavel(el) {
  let topo = 0;
  let lado = 0;
  Object.defineProperty(el, "scrollTop", { configurable: true, get: () => topo, set: (v) => { topo = v; } });
  Object.defineProperty(el, "scrollLeft", { configurable: true, get: () => lado, set: (v) => { lado = v; } });
  return el;
}

let desligar = () => {};
afterEach(() => {
  desligar();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

function montar() {
  document.body.innerHTML = '<div id="root"><input id="texto" /><input id="caixa" type="checkbox" /><button id="botao">ok</button></div>';
  const root = rolavel(document.getElementById("root"));
  rolavel(document.documentElement);
  rolavel(document.body);
  return root;
}

describe("TP1 — D422 regra", () => {
  it("as raízes sem repetir e de volta ao zero", () => {
    const root = montar();
    expect(raizesDaTela(document)).toContain(root);
    expect(new Set(raizesDaTela(document)).size).toBe(raizesDaTela(document).length);
    root.scrollTop = 840;
    document.body.scrollLeft = 5;
    expect(zerarRaizes(document)).toBe(true);
    expect(root.scrollTop).toBe(0);
    expect(document.body.scrollLeft).toBe(0);
    expect(zerarRaizes(document)).toBe(false);
  });

  it("só campo que abre teclado conta como digitando", () => {
    montar();
    document.getElementById("texto").focus();
    expect(editandoTexto(document)).toBe(true);
    document.getElementById("caixa").focus();
    expect(editandoTexto(document)).toBe(false);
    document.getElementById("botao").focus();
    expect(editandoTexto(document)).toBe(false);
  });
});

describe("TP2 — D422 guarda", () => {
  it("a raiz empurrada volta; com o campo em uso espera ele sair", () => {
    vi.useFakeTimers();
    const root = montar();
    const janela = { requestAnimationFrame: (fn) => setTimeout(fn, 16), setTimeout: (fn, ms) => setTimeout(fn, ms), addEventListener() {}, removeEventListener() {} };
    desligar = prenderTela({ janela, doc: document });

    root.scrollTop = 900;
    root.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(20);
    expect(root.scrollTop).toBe(0);

    const campo = document.getElementById("texto");
    campo.focus();
    root.scrollTop = 300;
    root.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(20);
    expect(root.scrollTop).toBe(300); // o teclado pode precisar mostrar o campo

    campo.blur();
    vi.advanceTimersByTime(200);
    expect(root.scrollTop).toBe(0);
  });

  it("um painel de dentro rola à vontade", () => {
    vi.useFakeTimers();
    montar();
    const painel = rolavel(document.createElement("div"));
    document.getElementById("root").appendChild(painel);
    const janela = { requestAnimationFrame: (fn) => setTimeout(fn, 16), setTimeout: (fn, ms) => setTimeout(fn, ms), addEventListener() {}, removeEventListener() {} };
    desligar = prenderTela({ janela, doc: document });
    painel.scrollTop = 500;
    painel.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(20);
    expect(painel.scrollTop).toBe(500);
  });
});
