/**
 * D-PROD-651 — contratos funcionais de aparência no <html> (Sistema, etapa 4).
 *
 * A parte funcional diz QUAL é o estado; o Design System decide COMO desenhar (tokens em src/styles/*). Nada aqui
 * escreve CSS nem cor. Segue o padrão do tema (`data-tema`, D-PROD-462):
 *
 *   data-densidade-app   compacta | padrao | confortavel   (preferência guardada; padrão "padrao")
 *   data-tamanho-texto   pequeno | padrao | grande         (preferência guardada; padrão "padrao")
 *   data-contraste       padrao | alto                     (guardada; "sistema" segue `prefers-contrast: more`)
 *   data-movimento       normal | reduzido                 (guardada; "sistema" segue `prefers-reduced-motion`)
 *   data-conexao         online | offline                  (estado do aparelho)
 *   data-faixa           celular | tablet | computador     (D-PROD-654: largura da janela, `src/lib/tela/faixas.js`)
 *
 * As preferências ficam no aparelho (`mk-aparencia`, JSON, só valores conhecidos). Enquanto não há tela para
 * escolhê-las, valem os padrões: densidade e tamanho "padrao", contraste e movimento seguindo o sistema. O nome
 * `data-densidade` (dos formulários, B1Field) continua como está; este é o da aplicação inteira.
 */

import { faixaDaLargura } from "@/lib/tela/faixas";

export const CHAVE_APARENCIA = "mk-aparencia";

export const OPCOES_DE_APARENCIA = Object.freeze({
  densidade: Object.freeze(["compacta", "padrao", "confortavel"]),
  tamanhoTexto: Object.freeze(["pequeno", "padrao", "grande"]),
  contraste: Object.freeze(["sistema", "padrao", "alto"]),
  movimento: Object.freeze(["sistema", "normal", "reduzido"]),
});

const PADRAO = Object.freeze({ densidade: "padrao", tamanhoTexto: "padrao", contraste: "sistema", movimento: "sistema" });

/**
 * @typedef {{ densidade: string, tamanhoTexto: string, contraste: string, movimento: string }} PreferenciasDeAparencia
 * @returns {PreferenciasDeAparencia}
 */
export function lerPreferenciasDeAparencia() {
  /** @type {Record<string, unknown>} */
  let guardado = {};
  try {
    const bruto = window.localStorage.getItem(CHAVE_APARENCIA);
    const lido = bruto ? JSON.parse(bruto) : null;
    if (lido && typeof lido === "object") guardado = lido;
  } catch {
    guardado = {};
  }
  /** @type {any} */
  const p = { ...PADRAO };
  for (const campo of /** @type {(keyof typeof OPCOES_DE_APARENCIA)[]} */ (Object.keys(OPCOES_DE_APARENCIA))) {
    const v = guardado[campo];
    if (typeof v === "string" && OPCOES_DE_APARENCIA[campo].includes(v)) p[campo] = v;
  }
  return p;
}

/** @param {string} consulta */
const casa = (consulta) => {
  try {
    return Boolean(window.matchMedia?.(consulta)?.matches);
  } catch {
    return false;
  }
};

/**
 * Os valores finais dos atributos.
 * @param {PreferenciasDeAparencia} p
 * @param {{ contrasteAlto?: boolean, menosMovimento?: boolean, online?: boolean, largura?: number }} [sistema]
 */
export function resolverContratos(p, sistema = {}) {
  const contrasteAlto = sistema.contrasteAlto ?? casa("(prefers-contrast: more)");
  const menosMovimento = sistema.menosMovimento ?? casa("(prefers-reduced-motion: reduce)");
  const online = sistema.online ?? (typeof navigator === "undefined" || navigator.onLine !== false);
  return {
    "data-densidade-app": p.densidade,
    "data-tamanho-texto": p.tamanhoTexto,
    "data-contraste": p.contraste === "sistema" ? (contrasteAlto ? "alto" : "padrao") : p.contraste,
    "data-movimento": p.movimento === "sistema" ? (menosMovimento ? "reduzido" : "normal") : p.movimento === "reduzido" ? "reduzido" : "normal",
    "data-conexao": online ? "online" : "offline",
    "data-faixa": faixaDaLargura(sistema.largura ?? (typeof window === "undefined" ? 1280 : window.innerWidth)),
  };
}

/** Põe os atributos no <html>, mexendo só no que mudou. */
export function aplicarContratos() {
  if (typeof document === "undefined") return null;
  const valores = resolverContratos(lerPreferenciasDeAparencia());
  const raiz = document.documentElement;
  for (const [nome, valor] of Object.entries(valores)) {
    if (raiz.getAttribute(nome) !== valor) raiz.setAttribute(nome, valor);
  }
  return valores;
}

/**
 * Guarda uma preferência (valor desconhecido é ignorado) e reaplica. Pronto para a tela de Aparência usar quando o
 * Design System tiver os valores visuais.
 * @param {keyof typeof OPCOES_DE_APARENCIA} campo
 * @param {string} valor
 */
export function salvarPreferenciaDeAparencia(campo, valor) {
  if (!OPCOES_DE_APARENCIA[campo]?.includes(valor)) return lerPreferenciasDeAparencia();
  const atual = { ...lerPreferenciasDeAparencia(), [campo]: valor };
  try {
    window.localStorage.setItem(CHAVE_APARENCIA, JSON.stringify(atual));
  } catch {
    /* sem armazenamento: vale só nesta abertura */
  }
  aplicarContratos();
  return atual;
}

let ligado = false;

/** Aplica e passa a acompanhar o aparelho (contraste, movimento, conexão) e as outras abas. Uma vez só. */
export function iniciarContratos() {
  aplicarContratos();
  if (ligado || typeof window === "undefined") return;
  ligado = true;
  const reaplicar = () => aplicarContratos();
  for (const consulta of ["(prefers-contrast: more)", "(prefers-reduced-motion: reduce)"]) {
    try {
      const mq = window.matchMedia?.(consulta);
      if (mq?.addEventListener) mq.addEventListener("change", reaplicar);
      else mq?.addListener?.(reaplicar);
    } catch {
      /* sem matchMedia */
    }
  }
  window.addEventListener("online", reaplicar);
  window.addEventListener("resize", reaplicar, { passive: true });
  window.addEventListener("offline", reaplicar);
  window.addEventListener("storage", (e) => {
    if (e.key === CHAVE_APARENCIA || e.key === null) reaplicar();
  });
}
