/**
 * Quando a página `/` é o site institucional e quando é o aplicativo.
 *
 * O site (www.makgestao.com, `/` para quem não entrou) só aparece no navegador
 * comum. Quem abre o aplicativo nativo (Capacitor) ou o PWA instalado nunca vê
 * o site: segue direto para o login ou para o sistema, como antes.
 */

import { isAppNativo } from '@/config/runtimeConfig';

/**
 * PWA instalado: a janela abre sem barra de endereço (`display-mode: standalone`)
 * ou, no iOS, `navigator.standalone` é verdadeiro.
 *
 * @param {Window | undefined} [janela]
 * @returns {boolean}
 */
export const estaNoPwaInstalado = (janela = typeof window !== 'undefined' ? window : undefined) => {
  if (!janela) return false;
  // `standalone` é próprio do Safari no iOS: não existe no tipo padrão de Navigator.
  if (/** @type {any} */ (janela.navigator)?.standalone === true) return true;
  return typeof janela.matchMedia === 'function' && janela.matchMedia('(display-mode: standalone)').matches === true;
};

/**
 * Aplicativo nativo ou PWA instalado.
 *
 * @param {Window | undefined} [janela]
 * @returns {boolean}
 */
export const ehContextoDoApp = (janela) => isAppNativo() || estaNoPwaInstalado(janela);

/**
 * `/` deslogado no navegador comum mostra o site. Enquanto a sessão carrega, e
 * quando a validação falhou (tela de indisponibilidade), não mostra o site.
 *
 * @param {{
 *   caminho: string,
 *   autenticado: boolean,
 *   carregando: boolean,
 *   erroDeSessao: string | null | undefined,
 *   doApp?: boolean,
 * }} estado `caminho` já normalizado (minúsculas, sem barra final).
 * @returns {boolean}
 */
export const deveMostrarSiteInstitucional = ({ caminho, autenticado, carregando, erroDeSessao, doApp }) =>
  caminho === '/' &&
  !autenticado &&
  !carregando &&
  !erroDeSessao &&
  !(doApp ?? ehContextoDoApp());
