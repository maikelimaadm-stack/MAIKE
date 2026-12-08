/**
 * Toque dos botões (D-PROD-473; como no iPhone desde a D-PROD-476): ao apertar, o botão escurece na hora e, ao soltar,
 * clareia devagar; o botão que flutua é líquido (D-PROD-478): incha e, ao soltar, balança como uma gota até assentar.
 *
 * Vale igual no app do iPhone, no app do Android e no site, com dedo, mouse ou caneta (R14: nada aqui pergunta pela
 * plataforma). Este módulo só marca o botão: `data-ds-toque="aperta"` enquanto está apertado e
 * `data-ds-toque="solta"` ao soltar, até a volta terminar. O desenho do movimento está em src/styles/ds-movimento.css
 * e mexe só nas propriedades `opacity` e `scale` (o `transform` de cada botão não é tocado).
 *
 * - Com o dedo, o aperto espera um instante (`ESPERA_DEDO_MS`): quem começa a rolar a tela num botão não vê o botão
 *   reagir, porque a rolagem cancela o toque antes. Um toque rápido ainda mostra a volta.
 * - Botão grande (linha, cartão, botão da largura da tela) escurece menos e encolhe um pouco: `data-ds-toque-leve`.
 * - Fora: botão desligado, campos, itens de menu e de lista, abas, interruptores e caixas de seleção (eles já têm o
 *   realce deles), e quem tiver `data-sem-toque`.
 */

const ALVO = 'button, [role="button"], a.tb-btn, a.mk-tabbar__item, a.mk-rail__item';
const FORA =
  '[data-sem-toque], input, textarea, select, [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="tab"], [role="switch"], [role="checkbox"]';
/** Com o dedo, o botão só encolhe se o toque durar isto (antes disso pode ser o começo de uma rolagem). */
export const ESPERA_DEDO_MS = 60;
/** Tempo da volta: o maior entre --ds-dur-soltar e --ds-dur-gota-soltar (ds-tokens.css), com folga. */
export const VOLTA_MS = 560;
/** Botão maior que isto (em qualquer lado) encolhe menos. */
const GRANDE_ALTURA_PX = 64;
const GRANDE_LARGURA_FRACAO = 0.6;

/**
 * O botão que este evento aperta, ou null.
 * @param {EventTarget | null} alvo
 * @returns {HTMLElement | null}
 */
export function botaoDoToque(alvo) {
  const el = /** @type {Element | null} */ (alvo instanceof Element ? alvo : null);
  const botao = /** @type {HTMLElement | null} */ (el?.closest?.(ALVO) ?? null);
  if (!botao) return null;
  // o próprio botão, ou um campo/item dentro dele, que já tem o realce dele
  const fora = el?.closest?.(FORA);
  if (fora && (fora === botao || botao.contains(fora))) return null;
  if (botao.closest("[data-sem-toque]")) return null;
  if (/** @type {HTMLButtonElement} */ (botao).disabled || botao.getAttribute("aria-disabled") === "true") return null;
  if (botao.closest("fieldset[disabled]")) return null;
  return botao;
}

/**
 * Liga o toque dos botões no documento. Chamado uma vez na abertura (iniciarTema).
 * @param {Document} [doc]
 * @returns {() => void} desliga
 */
export function ligarToque(doc = typeof document === "undefined" ? undefined : document) {
  if (!doc) return () => {};
  const janela = doc.defaultView;
  /** @type {HTMLElement | null} */
  let apertado = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let espera = null;
  /** @type {WeakMap<HTMLElement, ReturnType<typeof setTimeout>>} */
  const voltas = new WeakMap();

  const limparEspera = () => {
    if (espera) clearTimeout(espera);
    espera = null;
  };

  /** @param {HTMLElement} botao */
  const apertar = (botao) => {
    const volta = voltas.get(botao);
    if (volta) clearTimeout(volta);
    const r = botao.getBoundingClientRect();
    const largura = janela?.innerWidth || 0;
    const grande = r.height > GRANDE_ALTURA_PX || (largura > 0 && r.width > largura * GRANDE_LARGURA_FRACAO);
    if (grande) botao.setAttribute("data-ds-toque-leve", "");
    else botao.removeAttribute("data-ds-toque-leve");
    botao.setAttribute("data-ds-toque", "aperta");
  };

  /** @param {HTMLElement} botao */
  const soltar = (botao) => {
    botao.setAttribute("data-ds-toque", "solta");
    const volta = setTimeout(() => {
      if (botao.getAttribute("data-ds-toque") === "solta") {
        botao.removeAttribute("data-ds-toque");
        botao.removeAttribute("data-ds-toque-leve");
      }
      voltas.delete(botao);
    }, VOLTA_MS);
    voltas.set(botao, volta);
  };

  /** @param {PointerEvent} e */
  const aoPressionar = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const botao = botaoDoToque(e.target);
    if (apertado && apertado !== botao) {
      if (apertado.getAttribute("data-ds-toque") === "aperta") soltar(apertado);
      apertado = null;
    }
    limparEspera();
    if (!botao) return;
    apertado = botao;
    if (e.pointerType === "touch") {
      espera = setTimeout(() => {
        espera = null;
        if (apertado === botao) apertar(botao);
      }, ESPERA_DEDO_MS);
    } else {
      apertar(botao);
    }
  };

  // Soltou: o botão volta (um toque rápido, antes da espera do dedo, também mostra a volta).
  const aoSoltar = () => {
    const botao = apertado;
    apertado = null;
    if (!botao) return;
    if (espera) {
      limparEspera();
      apertar(botao);
    }
    soltar(botao);
  };

  // Cancelou (a tela começou a rolar, o toque saiu da janela): volta sem a espera ter apertado.
  const aoCancelar = () => {
    const botao = apertado;
    apertado = null;
    const esperando = Boolean(espera);
    limparEspera();
    if (botao && !esperando) soltar(botao);
  };

  // Sem um ouvinte de toque o iPhone não liga o :active dos botões (o realce que muitos já têm).
  const aoTocar = () => {};

  const opcoes = { capture: true, passive: true };
  doc.addEventListener("pointerdown", aoPressionar, opcoes);
  doc.addEventListener("pointerup", aoSoltar, opcoes);
  doc.addEventListener("pointercancel", aoCancelar, opcoes);
  doc.addEventListener("touchstart", aoTocar, { passive: true });
  return () => {
    limparEspera();
    doc.removeEventListener("pointerdown", aoPressionar, true);
    doc.removeEventListener("pointerup", aoSoltar, true);
    doc.removeEventListener("pointercancel", aoCancelar, true);
    doc.removeEventListener("touchstart", aoTocar);
  };
}
