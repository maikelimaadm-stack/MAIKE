/**
 * iOS: o seletor de data nativo (roda do sistema) no lugar do calendário próprio (`MgDatePicker`).
 *
 * Decisão sobre digitar: o ícone do calendário (`.mg-dp-icon`) sempre abre o seletor nativo. O campo
 * (`.mg-dp-field`) abre o nativo ao toque só quando ainda NÃO está focado: se já tem foco (teclado aberto, o usuário
 * está digitando) o toque passa direto, para não atrapalhar o cursor. Como interceptar o toque impede o foco, quem
 * quiser digitar numa data usa um campo já focado (ex.: Tab/teclado externo). Para um campo que precisa sempre de
 * digitação, ponha `data-data-nativa="digitar"` nele e o toque passa livre.
 *
 * Toque no iPhone (D-PROD-468): no WKWebView, o foco do campo de texto vem do toque (touchend), não do pointerdown,
 * e `showPicker()` não abre o seletor de data. Por isso o toque curto (sem arrastar) é barrado no touchend, e o
 * seletor abre dando foco ao `<input type="date">` do sistema dentro desse mesmo toque: o iPhone só abre o seletor
 * para um campo de data focado por um gesto do usuário. O clique que viria depois do toque é engolido. Mouse,
 * trackpad e teclado externo seguem pelo click, como antes.
 *
 * O seletor não fecha sozinho (D-PROD-469): o campo de data do sistema fica ao lado do campo de texto, dentro do
 * mesmo contêiner, e não solto no fim da página. Assim uma janela ou folha que prende o foco dentro dela (as janelas
 * de lançamento) não puxa o foco de volta, o que fechava o seletor. E, se o foco abriu o seletor, `showPicker()` não é
 * chamado de novo: um segundo pedido de abrir fechava o primeiro.
 */
import { ehIos } from "./escolhaNativaIos.js";

const ALVO = ".mg-dp-field,.mg-dp-icon";
/** Mais que isso entre o começo e o fim do toque é arrastar (rolar a tela), não tocar. */
const ARRASTE_PX = 10;
/** Depois de um toque tratado, o click sintético que o iPhone ainda mandar é engolido por este tempo. */
const ENGOLE_CLIQUE_MS = 800;

const pad = (n) => String(n).padStart(2, "0");

/** dd/mm/aaaa → aaaa-mm-dd ("" se inválida). */
export function brParaIso(s) {
  const m = String(s ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return "";
  const iso = `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) || d.getDate() !== Number(m[1]) ? "" : iso;
}

/** aaaa-mm-dd → dd/mm/aaaa. */
export function isoParaBr(iso) {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso ?? "") ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";
}

/**
 * @param {Document} [doc]
 * @returns {() => void} desliga
 */
export function ligarDataNativaIos(doc = document) {
  if (!ehIos() || !doc) return () => {};

  /** @type {HTMLInputElement | null} */
  let nativo = null;
  /** @type {HTMLInputElement | null} */
  let campoAtual = null;

  /** Acha o campo de texto e se este toque deve virar seletor nativo. */
  const alvoDoToque = (e) => {
    const el = e.target?.closest?.(ALVO);
    if (!el || el.disabled) return null;
    const campo = el.classList.contains("mg-dp-field") ? el : el.parentElement?.querySelector?.(".mg-dp-field");
    if (!campo || campo.disabled) return null;
    if (campo.dataset?.dataNativa === "digitar") return null;
    if (el === campo && doc.activeElement === campo) return null; // já digitando
    return { el, campo };
  };

  /**
   * O campo de data do sistema, posto em cima do campo de texto e dentro do mesmo contêiner (o do `MgDatePicker` é
   * `relative`): o foco fica dentro da janela ou folha do formulário e o campo acompanha a rolagem.
   * @param {HTMLInputElement} campo
   */
  const garantirNativo = (campo) => {
    const lugar = campo.parentElement ?? doc.body;
    if (!nativo) {
      nativo = doc.createElement("input");
      nativo.type = "date";
      nativo.tabIndex = -1;
      nativo.setAttribute("aria-hidden", "true");
      nativo.setAttribute("data-data-nativa-sistema", "");
      nativo.addEventListener("change", aoMudarNativo);
    }
    if (nativo.parentElement !== lugar) lugar.appendChild(nativo);
    // Com !important: as regras de formulário que pegam `input` não podem mostrar nem mover o campo do sistema.
    const estilo = {
      position: "absolute",
      left: `${campo.offsetLeft}px`,
      top: `${campo.offsetTop}px`,
      width: `${campo.offsetWidth}px`,
      height: `${campo.offsetHeight}px`,
      opacity: "0",
      "pointer-events": "none",
      border: "0",
      padding: "0",
      margin: "0",
      "font-size": "16px", // abaixo de 16px o iPhone dá zoom no foco
    };
    for (const [nome, valor] of Object.entries(estilo)) nativo.style.setProperty(nome, valor, "important");
    return nativo;
  };

  function aoMudarNativo() {
    const campo = campoAtual;
    if (!campo || !nativo?.value) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    const texto = isoParaBr(nativo.value);
    if (setter) setter.call(campo, texto);
    else campo.value = texto;
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  }

  const abrir = (campo) => {
    const input = garantirNativo(campo);
    campoAtual = campo;
    if (campo.dataset?.min) input.min = campo.dataset.min;
    else input.removeAttribute("min");
    if (campo.dataset?.max) input.max = campo.dataset.max;
    else input.removeAttribute("max");
    input.value = brParaIso(campo.value);
    // Tira o foco do campo de texto (fecha o teclado) e foca o campo de data do sistema: no iPhone é o foco, dentro
    // do gesto, que abre o seletor. Só se o foco não pegou, pede o seletor de outro jeito: pedir de novo com ele
    // aberto o fechava (D-PROD-469).
    const ativo = /** @type {HTMLElement | null} */ (doc.activeElement);
    if (ativo && ativo !== input && typeof ativo.blur === "function") ativo.blur();
    try {
      input.focus({ preventScroll: true });
    } catch {
      /* sem foco */
    }
    if (doc.activeElement === input) return;
    try {
      if (typeof input.showPicker === "function") input.showPicker();
      else input.click();
    } catch {
      /* não há seletor */
    }
  };

  /** @type {{ x: number, y: number, alvo: { el: Element, campo: HTMLInputElement } } | null} */
  let toque = null;
  let engolirCliqueAte = 0;
  const ponto = (e) => {
    const t = e.changedTouches?.[0] ?? e.touches?.[0];
    return t ? { x: t.clientX, y: t.clientY } : null;
  };

  const aoComecarToque = (e) => {
    const alvo = alvoDoToque(e);
    const p = ponto(e);
    toque = alvo && p ? { ...p, alvo } : null;
  };
  const aoMoverToque = (e) => {
    if (!toque) return;
    const p = ponto(e);
    if (!p || Math.abs(p.x - toque.x) > ARRASTE_PX || Math.abs(p.y - toque.y) > ARRASTE_PX) toque = null;
  };
  // O fim do toque: barra o foco do campo de texto (teclado) e o calendário próprio, e abre o seletor do sistema.
  const aoTerminarToque = (e) => {
    const atual = toque;
    toque = null;
    if (!atual) return;
    const p = ponto(e);
    if (p && (Math.abs(p.x - atual.x) > ARRASTE_PX || Math.abs(p.y - atual.y) > ARRASTE_PX)) return;
    if (!alvoDoToque(e)) return;
    e.preventDefault();
    e.stopPropagation();
    engolirCliqueAte = Date.now() + ENGOLE_CLIQUE_MS;
    abrir(atual.alvo.campo);
  };
  const aoCancelarToque = () => {
    toque = null;
  };

  // Mouse, trackpad e caneta: bloqueia o foco/teclado e o calendário próprio (que abre no click/focus do React).
  const aoPressionar = (e) => {
    if (!alvoDoToque(e)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  // Mouse, trackpad e teclado externo: o seletor abre no click. O dedo abre no touchend (acima).
  const aoClicar = (e) => {
    if (Date.now() < engolirCliqueAte && e.target?.closest?.(ALVO)) {
      // o toque já abriu o seletor: o click sintético que vem atrás não reabre nem chega ao React
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const alvo = alvoDoToque(e);
    if (!alvo) return;
    e.preventDefault();
    e.stopPropagation();
    abrir(alvo.campo);
  };

  const comToque = { capture: true, passive: false };
  doc.addEventListener("pointerdown", aoPressionar, true);
  doc.addEventListener("click", aoClicar, true);
  doc.addEventListener("touchstart", aoComecarToque, { capture: true, passive: true });
  doc.addEventListener("touchmove", aoMoverToque, { capture: true, passive: true });
  doc.addEventListener("touchend", aoTerminarToque, comToque);
  doc.addEventListener("touchcancel", aoCancelarToque, true);
  return () => {
    doc.removeEventListener("pointerdown", aoPressionar, true);
    doc.removeEventListener("click", aoClicar, true);
    doc.removeEventListener("touchstart", aoComecarToque, true);
    doc.removeEventListener("touchmove", aoMoverToque, true);
    doc.removeEventListener("touchend", aoTerminarToque, true);
    doc.removeEventListener("touchcancel", aoCancelarToque, true);
    nativo?.remove();
    nativo = null;
    campoAtual = null;
  };
}
