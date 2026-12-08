/**
 * Caixas de aviso/confirmação/pergunta do sistema.
 *
 * No WKWebView do iPhone, `window.alert/confirm/prompt` mostram o endereço da página (capacitor://localhost) como
 * título. No app nativo usamos o plugin `@capacitor/dialog` (título "MAK Gestão"); na web fica o comportamento do
 * navegador. Este é o único lugar de `src/` que chama `window.confirm/alert/prompt` (o teste-guarda de
 * `tests/smoke/notificacoesConfirmacoes.test.jsx` o ignora, assim como `maikeConfirmar.js`).
 *
 * No nativo, se o plugin falhar, resolve como cancelado (false/null): nunca cai na caixa do navegador.
 */
import { Capacitor } from "@capacitor/core";
import { Dialog } from "@capacitor/dialog";

export const TITULO_PADRAO = "MAK Gestão";

/** @returns {boolean} */
export function ehAppNativo() {
  try {
    return Capacitor.isNativePlatform() === true;
  } catch {
    return false;
  }
}

/**
 * @param {{ titulo?: string, mensagem: string, textoConfirmar?: string, textoCancelar?: string }} p
 * @returns {Promise<boolean>}
 */
export async function confirmarNativo({ titulo, mensagem, textoConfirmar, textoCancelar } = /** @type {any} */ ({})) {
  if (ehAppNativo()) {
    try {
      const r = await Dialog.confirm({
        title: titulo || TITULO_PADRAO,
        message: String(mensagem ?? ""),
        okButtonTitle: textoConfirmar || "OK",
        cancelButtonTitle: textoCancelar || "Cancelar",
      });
      return r?.value === true;
    } catch {
      return false;
    }
  }
  if (typeof window !== "undefined" && typeof window.confirm === "function") return window.confirm(String(mensagem ?? ""));
  return false;
}

/**
 * @param {{ titulo?: string, mensagem: string }} p
 * @returns {Promise<void>}
 */
export async function avisarNativo({ titulo, mensagem } = /** @type {any} */ ({})) {
  if (ehAppNativo()) {
    try {
      await Dialog.alert({ title: titulo || TITULO_PADRAO, message: String(mensagem ?? ""), buttonTitle: "OK" });
    } catch {
      /* resolve como cancelado */
    }
    return;
  }
  if (typeof window !== "undefined" && typeof window.alert === "function") window.alert(String(mensagem ?? ""));
}

/**
 * @param {{ titulo?: string, mensagem: string, valorInicial?: string }} p
 * @returns {Promise<string | null>} o texto digitado, ou null se cancelou
 */
export async function perguntarNativo({ titulo, mensagem, valorInicial } = /** @type {any} */ ({})) {
  if (ehAppNativo()) {
    try {
      const r = await Dialog.prompt({
        title: titulo || TITULO_PADRAO,
        message: String(mensagem ?? ""),
        okButtonTitle: "OK",
        cancelButtonTitle: "Cancelar",
        inputText: valorInicial ?? "",
      });
      return r?.cancelled ? null : (r?.value ?? "");
    } catch {
      return null;
    }
  }
  if (typeof window !== "undefined" && typeof window.prompt === "function") {
    return window.prompt(String(mensagem ?? ""), valorInicial ?? "");
  }
  return null;
}
