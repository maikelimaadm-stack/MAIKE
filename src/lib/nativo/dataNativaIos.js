/**
 * iOS: o seletor de data nativo (roda do sistema) no lugar do calendário próprio (`MgDatePicker`).
 *
 * Decisão sobre digitar: o ícone do calendário (`.mg-dp-icon`) sempre abre o seletor nativo. O campo
 * (`.mg-dp-field`) abre o nativo ao toque só quando ainda NÃO está focado: se já tem foco (teclado aberto, o usuário
 * está digitando) o toque passa direto, para não atrapalhar o cursor. Como interceptar o toque impede o foco, quem
 * quiser digitar numa data usa um campo já focado (ex.: Tab/teclado externo). Para um campo que precisa sempre de
 * digitação, ponha `data-data-nativa="digitar"` nele e o toque passa livre.
 */
import { ehIos } from "./escolhaNativaIos.js";

const ALVO = ".mg-dp-field,.mg-dp-icon";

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

  const garantirNativo = () => {
    if (nativo && nativo.isConnected) return nativo;
    nativo = doc.createElement("input");
    nativo.type = "date";
    nativo.tabIndex = -1;
    nativo.setAttribute("aria-hidden", "true");
    Object.assign(nativo.style, {
      position: "fixed",
      opacity: "0",
      pointerEvents: "none",
      border: "0",
      padding: "0",
      margin: "0",
    });
    nativo.addEventListener("change", () => {
      const campo = campoAtual;
      if (!campo || !nativo?.value) return;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      const texto = isoParaBr(nativo.value);
      if (setter) setter.call(campo, texto);
      else campo.value = texto;
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    doc.body.appendChild(nativo);
    return nativo;
  };

  const abrir = (campo) => {
    const input = garantirNativo();
    campoAtual = campo;
    const r = campo.getBoundingClientRect();
    Object.assign(input.style, {
      left: `${r.left}px`,
      top: `${r.top}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
    });
    if (campo.dataset?.min) input.min = campo.dataset.min;
    else input.removeAttribute("min");
    if (campo.dataset?.max) input.max = campo.dataset.max;
    else input.removeAttribute("max");
    input.value = brParaIso(campo.value);
    try {
      if (typeof input.showPicker === "function") input.showPicker();
      else {
        input.focus();
        input.click();
      }
    } catch {
      try {
        input.focus();
        input.click();
      } catch {
        /* sem seletor */
      }
    }
  };

  // Bloqueia o foco/teclado e o calendário próprio (que abre no click/focus do React).
  const aoPressionar = (e) => {
    if (!alvoDoToque(e)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  // O seletor abre no click: é o gesto que o iOS aceita para `showPicker()` com toque.
  const aoClicar = (e) => {
    const alvo = alvoDoToque(e);
    if (!alvo) return;
    e.preventDefault();
    e.stopPropagation();
    abrir(alvo.campo);
  };

  doc.addEventListener("pointerdown", aoPressionar, true);
  doc.addEventListener("click", aoClicar, true);
  return () => {
    doc.removeEventListener("pointerdown", aoPressionar, true);
    doc.removeEventListener("click", aoClicar, true);
    nativo?.remove();
    nativo = null;
    campoAtual = null;
  };
}
