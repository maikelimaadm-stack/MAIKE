/** D-PROD-812 — o aplicativo no menu. Num arquivo sem dependências, porque o menu abre com o app. */

/** O aplicativo serve a este aparelho? @param {any} d @param {string} plataforma */
export const serveNesteAparelho = (d, plataforma) => (d?.documento?.plataformas ?? []).includes(plataforma);
/** Com um item e um atalho só, ele seria um passo a mais antes do módulo, que já está no menu. @param {any} doc */
export const temInicioProprio = (doc) => (doc?.itens?.length ?? 0) > 1 || (doc?.acoes_rapidas?.length ?? 0) > 1;
/** O que o menu mostra: os módulos e os aplicativos que ganham tela de início. @param {any[]} todos @param {string} plataforma */
export const noMenu = (todos, plataforma) => todos.filter((d) => d.tipo === 'modulo' || (d.tipo === 'aplicativo' && serveNesteAparelho(d, plataforma) && temInicioProprio(d.documento)));
