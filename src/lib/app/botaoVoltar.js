/**
 * D-PROD-427 — o botão (ou gesto) VOLTAR do Android, pelo Capacitor.
 *
 * Sem isto, o voltar do celular fazia o que o navegador interno faz: saía da página ou fechava o app, mesmo com uma
 * janela, folha ou menu aberto por cima. Agora ele anda UM passo para trás, como o ✕ / ‹ da própria tela:
 *
 *   1. a camada aberta mais de cima (janela, folha, menu, lista de opções) fecha — ou volta um nível, se ela tem telas
 *      empilhadas. Camada que registrou o próprio voltar (`useVoltar` com `camada`) recebe a ação dela; as outras
 *      recebem um Esc, que todas as janelas do sistema já entendem como "fechar/voltar". Se a camada não reagir ao Esc,
 *      o botão Voltar/Fechar/Cancelar dela é tocado;
 *   2. sem camada aberta: o passo da tela (`useVoltar` sem `camada`, o último registrado primeiro) — sair do modo de
 *      mover lotes, o editor do mapa voltando um passo, a tela voltando para os módulos (o mesmo ‹ do cabeçalho);
 *   3. sem nada disso (o Mapa Geral sem nada aberto): o app vai para o fundo, como o botão de início — continua aberto
 *      e volta na hora, sem abrir de novo.
 */
import { textoEmPortugues } from "@/lib/i18n";
import { useEffect, useRef } from 'react';

/**
 * O que conta como camada aberta por cima da tela. Listas e menus só quando são os que abrem e fecham (o Radix marca
 * `data-state="open"`): uma lista fixa no meio de uma tela não é camada.
 */
const SELETOR_CAMADAS = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '.mk-sheet',
  '[role="menu"][data-state="open"]',
  '[role="listbox"][data-state="open"]',
  '[data-radix-popper-content-wrapper]',
].join(', ');

/** Botões que fecham a camada, na ordem de preferência (o ‹ antes do ✕). */
const ROTULOS_DE_FECHAR = Object.freeze(['Voltar', 'Fechar', 'Cancelar', 'Descartar', 'Close']);

/** Quanto se espera a camada reagir ao Esc antes de tocar no botão de fechar dela (ms). */
export const ESPERA_REACAO_MS = 300;

/** @type {Map<string, () => void>} */
const acoesDasCamadas = new Map();
/** @type {Array<{ acao: () => boolean | void }>} */
const passosDaTela = [];
let proximoId = 0;

/** @param {Element} el */
const escondida = (el) => {
  if (!(el instanceof HTMLElement) || !el.isConnected) return true;
  if (el.closest('[hidden], [inert], [aria-hidden="true"], [data-state="closed"]')) return true;
  const vista = el.ownerDocument?.defaultView;
  for (let atual = /** @type {HTMLElement | null} */ (el); atual; atual = atual.parentElement) {
    const estilo = vista?.getComputedStyle?.(atual);
    if (estilo && (estilo.display === 'none' || estilo.visibility === 'hidden')) return true;
  }
  return false;
};

/**
 * A camada aberta mais de cima: a última na ordem da página (o que abre depois entra depois, e o que abre dentro de
 * outra vem depois dela). As de baixo de uma janela modal ficam com `aria-hidden` e não contam.
 * @param {Document} [doc]
 * @returns {HTMLElement | null}
 */
export function camadaDoTopo(doc = document) {
  const lista = Array.from(doc.querySelectorAll(SELETOR_CAMADAS)).filter((el) => !escondida(el));
  return /** @type {HTMLElement | null} */ (lista.at(-1) ?? null);
}

/** @param {HTMLElement} camada */
const dispararEsc = (camada) => {
  const doc = camada.ownerDocument;
  const ativo = doc.activeElement;
  const alvo = ativo instanceof HTMLElement && camada.contains(ativo) ? ativo : camada;
  const Teclado = doc.defaultView?.KeyboardEvent ?? KeyboardEvent;
  alvo.dispatchEvent(new Teclado('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));
};

/** @param {HTMLElement} camada */
const botaoDeFechar = (camada) => {
  const botoes = Array.from(camada.querySelectorAll('button, [role="button"]')).filter(
    (b) => b instanceof HTMLElement && !escondida(b) && !(/** @type {any} */ (b).disabled)
  );
  for (const rotulo of ROTULOS_DE_FECHAR) {
    const achado = botoes.find((b) => textoEmPortugues(b.getAttribute('aria-label') || b.textContent).trim() === rotulo);
    if (achado) return /** @type {HTMLElement} */ (achado);
  }
  return null;
};

/**
 * Manda o Esc para a camada; se em `ESPERA_REACAO_MS` nada mudou nela (nem fechou, nem trocou de tela), toca no
 * botão de fechar dela.
 * @param {HTMLElement} camada
 */
const fecharCamada = (camada) => {
  const vista = camada.ownerDocument.defaultView;
  let reagiu = false;
  const Observador = vista?.MutationObserver ?? (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
  const observador = Observador ? new Observador(() => (reagiu = true)) : null;
  observador?.observe(camada, { subtree: true, childList: true, attributes: true, characterData: true });
  dispararEsc(camada);
  (vista ?? globalThis).setTimeout(() => {
    observador?.disconnect();
    if (reagiu || !camada.isConnected || camadaDoTopo(camada.ownerDocument) !== camada) return;
    botaoDeFechar(camada)?.click();
  }, ESPERA_REACAO_MS);
};

/**
 * Um passo para trás (ver o topo do arquivo). Devolve o que fez.
 * @param {{ doc?: Document, sair?: () => void }} [opcoes]
 * @returns {'camada' | 'tela' | 'sair'}
 */
export function voltarUmPasso({ doc = document, sair = () => {} } = {}) {
  const topo = camadaDoTopo(doc);
  if (topo) {
    const registrada = topo.closest('[data-voltar]');
    const acao = registrada ? acoesDasCamadas.get(registrada.getAttribute('data-voltar') || '') : undefined;
    if (acao) acao();
    else fecharCamada(topo);
    return 'camada';
  }
  for (let i = passosDaTela.length - 1; i >= 0; i -= 1) {
    if (passosDaTela[i].acao() !== false) return 'tela';
  }
  sair();
  return 'sair';
}

/**
 * Registra o voltar de quem está aberto.
 *  - com `camada` (ref do elemento da janela/folha): o voltar dessa camada, quando ela for a de cima;
 *  - sem `camada`: um passo da tela (ex.: sair de um modo). A ação devolve `false` quando não tinha o que voltar.
 * @param {() => boolean | void} acao
 * @param {{ ativo?: boolean, camada?: { current: HTMLElement | null } | null }} [opcoes]
 */
export function useVoltar(acao, { ativo = true, camada = null } = {}) {
  const acaoRef = useRef(acao);
  acaoRef.current = acao;
  useEffect(() => {
    if (!ativo) return undefined;
    if (camada) {
      const el = camada.current;
      if (!el) return undefined;
      const id = `v${(proximoId += 1)}`;
      el.setAttribute('data-voltar', id);
      acoesDasCamadas.set(id, () => {
        acaoRef.current?.();
      });
      return () => {
        acoesDasCamadas.delete(id);
        if (el.getAttribute('data-voltar') === id) el.removeAttribute('data-voltar');
      };
    }
    const passo = { acao: () => acaoRef.current?.() };
    passosDaTela.push(passo);
    return () => {
      const i = passosDaTela.indexOf(passo);
      if (i >= 0) passosDaTela.splice(i, 1);
    };
  }, [ativo, camada]);
}

let ligado = false;

/**
 * Liga o botão voltar do Android (uma vez; só no app). No fim da pilha o app vai para o fundo.
 * @param {{ App: { addListener: Function, minimizeApp: () => Promise<void> } }} capacitor
 */
export function ligarBotaoVoltar({ App }) {
  if (ligado) return;
  ligado = true;
  const sair = () => {
    App.minimizeApp().catch(() => {});
  };
  Promise.resolve(App.addListener('backButton', () => voltarUmPasso({ sair }))).catch(() => {
    ligado = false;
  });
}
