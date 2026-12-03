/**
 * D-PROD-422 — a altura da tela medida pelo próprio app.
 *
 * As telas usavam a unidade `dvh` do navegador (1% da altura visível). Num celular do proprietário ela veio, de vez em
 * quando, muito menor que a tela (no Chrome e no app): o Mapa Geral ficava só com a barra Lotes · Pontos · Tarefas, o
 * botão de baixo subia para cima dela e o resto ficava vazio; outras telas com `dvh` também quebravam.
 *
 * Aqui a altura vem da própria página (`documentElement.clientHeight`, a área onde o app é desenhado) e fica na
 * variável `--mk-dvh` (1% dela, em px). O CSS usa `calc(N * var(--mk-dvh, 1dvh))`: sem a variável, vale o `dvh` de antes.
 * A medida é refeita a cada mudança de tamanho, ao girar, ao voltar para o app e a cada abertura.
 */

/** Abaixo disso a medida é tida como errada (a página ainda montando): fica a medida anterior. */
const ALTURA_MINIMA_PX = 200;

/**
 * A altura útil da tela, em px, ou `null` se não há como medir com confiança.
 * @param {{ documentElement?: { clientHeight?: number } }} doc
 * @param {{ innerHeight?: number }} janela
 */
export function medirAlturaDaTela(doc, janela) {
  const candidatas = [doc?.documentElement?.clientHeight, janela?.innerHeight];
  for (const h of candidatas) {
    if (Number.isFinite(h) && /** @type {number} */ (h) >= ALTURA_MINIMA_PX) return Math.round(/** @type {number} */ (h));
  }
  return null;
}

let ligada = false;

/**
 * Liga a medida (uma vez por página). Devolve a função que a desliga (testes).
 * @param {{ janela?: any, doc?: Document }} [opcoes]
 */
export function ligarAlturaDaTela({ janela = typeof window !== 'undefined' ? window : undefined, doc = typeof document !== 'undefined' ? document : undefined } = {}) {
  if (!janela || !doc || ligada) return () => {};
  ligada = true;
  let ultima = 0;
  const aplicar = () => {
    const h = medirAlturaDaTela(doc, janela);
    if (!h || h === ultima) return;
    ultima = h;
    doc.documentElement.style.setProperty('--mk-dvh', `${h / 100}px`);
  };
  const quadro = typeof janela.requestAnimationFrame === 'function' ? (fn) => janela.requestAnimationFrame(fn) : (fn) => janela.setTimeout(fn, 16);
  const aplicarDepois = () => quadro(aplicar);
  const aoVoltar = () => {
    if (doc.visibilityState !== 'hidden') aplicarDepois();
  };

  janela.addEventListener('resize', aplicarDepois);
  janela.addEventListener('orientationchange', aplicarDepois);
  janela.addEventListener('pageshow', aplicarDepois);
  janela.visualViewport?.addEventListener('resize', aplicarDepois);
  doc.addEventListener('visibilitychange', aoVoltar);
  aplicar();

  return () => {
    ligada = false;
    janela.removeEventListener('resize', aplicarDepois);
    janela.removeEventListener('orientationchange', aplicarDepois);
    janela.removeEventListener('pageshow', aplicarDepois);
    janela.visualViewport?.removeEventListener('resize', aplicarDepois);
    doc.removeEventListener('visibilitychange', aoVoltar);
    doc.documentElement.style.removeProperty('--mk-dvh');
  };
}
