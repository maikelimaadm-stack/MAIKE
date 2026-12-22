/**
 * Confirmações e avisos no padrão do sistema (D-PROD-121), no lugar do
 * `window.confirm`/`alert` do navegador — que no celular mostra o endereço do
 * site numa caixa cinza. Quem mostra é o `MaikeAvisosHost`, montado uma vez no
 * App. Sem host montado (testes, SSR), cai no `window.confirm`. No app do iPhone, a caixa do
 * sistema (D-PROD-568, `confirmarNoIphone`), com o mesmo texto.
 *
 * @typedef {{ titulo?: string, descricao: string, textoConfirmar?: string, textoCancelar?: string, perigo?: boolean, soInformar?: boolean }} PedidoConfirmacao
 */

import { confirmarNativo, confirmarNoIphone } from "@/lib/nativo/dialogoNativo";
import { t } from "@/lib/i18n";

/** @type {null | ((pedido: PedidoConfirmacao) => Promise<boolean>)} */
let mostrar = null;

/** @param {null | ((pedido: PedidoConfirmacao) => Promise<boolean>)} fn */
export function registrarHostDeAvisos(fn) {
  mostrar = fn;
  return () => {
    if (mostrar === fn) mostrar = null;
  };
}

/**
 * Pede confirmação; resolve `true` se o usuário confirmou.
 * @param {PedidoConfirmacao} pedido
 * @returns {Promise<boolean>}
 */
export function confirmar(pedido) {
  // D-PROD-568 (R16): no app do iPhone, a caixa do sistema (botão vermelho ao excluir); fora dele, `null`.
  const doIphone = confirmarNoIphone(pedido);
  if (doIphone) return doIphone;
  if (mostrar) return mostrar(pedido);
  // Sem host: caixa do sistema. No app, título "MAK Gestão" (o window.confirm do WKWebView mostra "localhost");
  // no navegador, o window.confirm. Quem decide é `dialogoNativo.js` (aviso do sistema, R14).
  return confirmarNativo({
    titulo: pedido.titulo,
    mensagem: pedido.descricao,
    textoConfirmar: pedido.textoConfirmar,
    textoCancelar: pedido.textoCancelar,
  });
}

/** Pedido de exclusão (botão vermelho "Excluir"). @param {string} descricao @param {Partial<PedidoConfirmacao>} [extra] */
export function confirmarExclusao(descricao, extra = {}) {
  return confirmar({ titulo: t("common.confirmeAExclusao", "Confirme a exclusão"), descricao, textoConfirmar: t("common.excluir", "Excluir"), perigo: true, ...extra });
}

/** Aviso com um botão só ("Entendi"). @param {string} titulo @param {string} descricao */
export function avisar(titulo, descricao) {
  return confirmar({ titulo, descricao, textoConfirmar: t("common.entendi", "Entendi"), soInformar: true }).then(() => undefined);
}
