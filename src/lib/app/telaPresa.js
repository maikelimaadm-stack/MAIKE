/**
 * D-PROD-422 — a tela fica presa no lugar.
 *
 * A raiz da página (`html`, `body` e `#root`) tem `overflow: hidden`: a pessoa não rola a página inteira, só os
 * painéis de dentro. Mas o navegador ainda pode EMPURRAR a raiz por código: o teclado do celular trazendo um campo
 * para a vista, ou um `scrollIntoView` de um formulário. A raiz fica rolada para cima e não volta sozinha (não há
 * barra para rolar de volta): a tela toda "sobe", o cabeçalho some e, no app, o buraco transparente por onde aparece o
 * mapa nativo do Google sai do lugar (o mapa fica atrás da página, preso na posição em que foi criado) — o mapa "some".
 *
 * Aqui a raiz volta ao zero sempre que for empurrada. Enquanto um campo de texto está em uso (o teclado pode precisar
 * do deslocamento para mostrar o campo), espera o campo perder o foco ou o teclado fechar.
 */

/** Tipos de `<input>` que não abrem teclado: com eles em foco a raiz volta na hora. */
const SEM_TECLADO = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

/** Depois do campo perder o foco ou o teclado fechar: o tempo de o teclado sair (ms). */
const ESPERA_TECLADO_MS = 150;

/**
 * As raízes da página que nunca devem ficar roladas (sem repetir).
 * @param {Document} doc
 * @returns {Element[]}
 */
export function raizesDaTela(doc) {
  const lista = [doc.scrollingElement, doc.documentElement, doc.body, doc.getElementById?.('root')];
  return [...new Set(lista.filter(Boolean))];
}

/**
 * Um campo que abre o teclado está em uso?
 * @param {Document} doc
 */
export function editandoTexto(doc) {
  const el = /** @type {any} */ (doc.activeElement);
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag !== 'INPUT') return false;
  return !SEM_TECLADO.has(String(el.type || 'text').toLowerCase());
}

/**
 * Devolve as raízes ao zero. `true` se alguma estava deslocada.
 * @param {Document} doc
 */
export function zerarRaizes(doc) {
  let mexeu = false;
  for (const el of raizesDaTela(doc)) {
    if (el.scrollTop || el.scrollLeft) {
      el.scrollTop = 0;
      el.scrollLeft = 0;
      mexeu = true;
    }
  }
  return mexeu;
}

let instalada = false;

/**
 * Liga a guarda (uma vez por página). Devolve a função que a desliga (testes).
 * @param {{ janela?: any, doc?: Document }} [opcoes]
 */
export function prenderTela({ janela = typeof window !== 'undefined' ? window : undefined, doc = typeof document !== 'undefined' ? document : undefined } = {}) {
  if (!janela || !doc || instalada) return () => {};
  instalada = true;
  const quadro = typeof janela.requestAnimationFrame === 'function' ? (fn) => janela.requestAnimationFrame(fn) : (fn) => janela.setTimeout(fn, 16);
  let marcado = false;

  const conferir = () => {
    marcado = false;
    if (!editandoTexto(doc)) zerarRaizes(doc);
  };
  const conferirNoProximoQuadro = () => {
    if (marcado) return;
    marcado = true;
    quadro(conferir);
  };
  const conferirDepoisDoTeclado = () => janela.setTimeout(conferir, ESPERA_TECLADO_MS);

  /** @param {Event} e */
  const aoRolar = (e) => {
    const alvo = e.target;
    if (alvo === doc || raizesDaTela(doc).includes(/** @type {Element} */ (alvo))) conferirNoProximoQuadro();
  };
  const aoVoltar = () => {
    if (doc.visibilityState !== 'hidden') conferir();
  };

  doc.addEventListener('scroll', aoRolar, { capture: true, passive: true });
  doc.addEventListener('focusout', conferirDepoisDoTeclado, true);
  doc.addEventListener('visibilitychange', aoVoltar);
  janela.addEventListener('resize', conferirDepoisDoTeclado);
  janela.visualViewport?.addEventListener('resize', conferirDepoisDoTeclado);
  conferir();

  return () => {
    instalada = false;
    doc.removeEventListener('scroll', aoRolar, { capture: true });
    doc.removeEventListener('focusout', conferirDepoisDoTeclado, true);
    doc.removeEventListener('visibilitychange', aoVoltar);
    janela.removeEventListener('resize', conferirDepoisDoTeclado);
    janela.visualViewport?.removeEventListener('resize', conferirDepoisDoTeclado);
  };
}
