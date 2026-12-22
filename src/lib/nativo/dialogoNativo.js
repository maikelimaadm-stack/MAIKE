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
import { ehAppNativo } from "./plataforma.js";
import { Dialog } from "@capacitor/dialog";
import { ehIos } from "./escolhaNativaIos.js";
import { t } from "@/lib/i18n";

export const TITULO_PADRAO = "MAK Gestão";

export { ehAppNativo };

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
        cancelButtonTitle: textoCancelar || t("common.cancelar", "Cancelar"),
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
        cancelButtonTitle: t("common.cancelar", "Cancelar"),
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

/**
 * D-PROD-568 — no app do iPhone, a confirmação e o aviso da página (`confirmar()`, `avisar()`, a exclusão do motor e
 * o aviso de exclusão bloqueada) abrem na caixa do sistema, com o mesmo texto da janela da página. Na web e no
 * Android segue a janela da página (`MaikeAvisosHost`).
 * @returns {boolean}
 */
export function caixaDoSistemaNoIphone() {
  return ehAppNativo() && ehIos();
}

/**
 * Abre o pedido na caixa do sistema do iPhone. Fora do app do iPhone devolve `null`: quem chamou mostra a janela da
 * página. O botão de confirmar fica vermelho quando a ação exclui (`perigo`), pelo plugin do app; o app instalado
 * antes dele abre a caixa do plugin de diálogo, sem o vermelho. Se tudo falhar, resolve como cancelado.
 * @param {{ titulo?: string, descricao: string, textoConfirmar?: string, textoCancelar?: string, perigo?: boolean, soInformar?: boolean }} pedido
 * @returns {Promise<boolean> | null}
 */
export function confirmarNoIphone(pedido) {
  if (!caixaDoSistemaNoIphone()) return null;
  return caixaDoIphone(pedido);
}

/** @param {{ titulo?: string, descricao: string, textoConfirmar?: string, textoCancelar?: string, perigo?: boolean, soInformar?: boolean }} pedido */
async function caixaDoIphone(pedido) {
  // Os mesmos textos padrão da janela da página (`MaikeAvisosHost`).
  const titulo = pedido.titulo || (pedido.perigo ? t("common.confirmeAExclusao", "Confirme a exclusão") : t("common.confirmacao", "Confirmação"));
  const mensagem = String(pedido.descricao ?? "");
  const textoConfirmar = pedido.textoConfirmar || (pedido.perigo ? t("common.excluir", "Excluir") : t("common.confirmar", "Confirmar"));
  const textoCancelar = pedido.textoCancelar || t("common.cancelar", "Cancelar");
  const soInformar = pedido.soInformar === true;
  try {
    // Carregado só no iPhone: a ponte do plugin do app (fora dele, nada é registrado).
    const ponte = await import("./abasNativasIos.js");
    if (ponte.dialogoDoSistemaDisponivel()) {
      const r = await ponte.confirmarNoSistema({
        titulo,
        mensagem,
        textoConfirmar,
        textoCancelar,
        destrutivo: pedido.perigo === true,
        soInformar,
      });
      return r?.confirmou === true;
    }
  } catch {
    // segue na caixa do plugin de diálogo
  }
  if (soInformar) {
    try {
      await Dialog.alert({ title: titulo, message: mensagem, buttonTitle: textoConfirmar });
      return true;
    } catch {
      return false;
    }
  }
  return confirmarNativo({ titulo, mensagem, textoConfirmar, textoCancelar });
}
