/**
 * D-PROD-482 — no iPhone, o topo é o do sistema: o mesmo cabeçalho, desenhado pelo aparelho.
 *
 * Este módulo lê o cabeçalho da página (o que ele mostra agora) e o descreve para a barra do sistema: título,
 * subtítulo, os botões de cada lado e os menus. O toque na barra do sistema volta para cá e vira o toque no botão
 * correspondente da página: a regra (permissão, salvar, voltar) continua num lugar só.
 *
 * Não pergunta em que aparelho está: quem liga é o `useTopoNativoIos`.
 */

import { textoEmPortugues } from "@/lib/i18n";
import { SF_DA_CLASSE } from "@/lib/icones/iconesDoSistema";

/**
 * O símbolo do sistema de cada ícone que o cabeçalho usa (pelo nome da classe do ícone da página). D-PROD-565: vem
 * da biblioteca única de ícones (um conceito, o mesmo desenho na página e no iPhone).
 */
export const SIMBOLO_DO_ICONE = SF_DA_CLASSE;

/** Sem ícone conhecido: um símbolo neutro (um teste cobra os ícones que o cabeçalho usa hoje). */
export const SIMBOLO_PADRAO = "circle";

/** @typedef {{ id: string, titulo: string, subtitulo?: string, simbolo?: string, marcado?: boolean, destrutivo?: boolean, desativado?: boolean, emLinha?: boolean, filhos?: ItemDeMenu[] }} ItemDeMenu */
/** @typedef {{ titulo?: string, itens: ItemDeMenu[], aoEscolher: (id: string) => void }} MenuDoTopo */

/** @type {Map<string, MenuDoTopo>} */
const menus = new Map();
/** @type {Set<() => void>} */
const ouvintes = new Set();

/**
 * Um menu do cabeçalho, pelo nome que o botão da página carrega em `data-topo-menu`.
 * @param {string} nome
 * @param {MenuDoTopo} menu
 * @returns {() => void} desfaz
 */
export function registrarMenuDoTopo(nome, menu) {
  menus.set(nome, menu);
  ouvintes.forEach((avisar) => avisar());
  return () => {
    if (menus.get(nome) === menu) {
      menus.delete(nome);
      ouvintes.forEach((avisar) => avisar());
    }
  };
}

/** @param {string | null | undefined} nome */
export const menuDoTopo = (nome) => (nome ? menus.get(nome) || null : null);

/**
 * Avisa quando um menu muda (a barra do sistema precisa ler de novo).
 * @param {() => void} avisar
 */
export function ouvirMenusDoTopo(avisar) {
  ouvintes.add(avisar);
  return () => {
    ouvintes.delete(avisar);
  };
}

/** @param {Element | null | undefined} no */
const texto = (no) => (no?.textContent || "").replace(/\s+/g, " ").trim();

/**
 * D-PROD-488 — uma cor do Design System, lida da página (um lugar só): "#rrggbb" ou nada.
 * @param {string} nome a variável, como "--ds-acento"
 * @param {Document | null} [doc]
 */
export function corDoToken(nome, doc = typeof document === "undefined" ? null : document) {
  try {
    if (!doc) return undefined;
    const v = getComputedStyle(doc.documentElement).getPropertyValue(nome).trim();
    return /^#[0-9a-f]{6}$/i.test(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * D-PROD-488 — as cores do Salvar: as do botão da página (um lugar só). Desde D-PROD-551 é a ação principal escura
 * (--ds-primario) com o ✓ branco (--ds-primario-sobre); sem esses tokens, o verde de antes.
 * @param {Document | null} [doc]
 * @returns {{ cor?: string, corDoIcone?: string }}
 */
export function coresDoSalvar(doc = typeof document === "undefined" ? null : document) {
  const primario = corDoToken("--ds-primario", doc);
  const cor = primario || corDoToken("--ds-acento", doc);
  const corDoIcone = primario ? corDoToken("--ds-primario-sobre", doc) : corDoToken("--ds-acento-sobre", doc);
  return { ...(cor ? { cor } : {}), ...(cor && corDoIcone ? { corDoIcone } : {}) };
}

/** "rgb(r, g, b)" → "#rrggbb". Qualquer outra coisa: sem cor. */
export function corEmHex(/** @type {string} */ rgb) {
  const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(String(rgb || ""));
  if (!m) return undefined;
  return `#${[m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}`;
}

/** @param {Element} botao */
function simboloDoBotao(botao) {
  const declarado = botao.getAttribute("data-topo-simbolo");
  if (declarado) return declarado;
  const icone = botao.querySelector("svg");
  if (icone) {
    for (const classe of Array.from(icone.classList)) {
      const simbolo = SIMBOLO_DO_ICONE[/** @type {keyof typeof SIMBOLO_DO_ICONE} */ (classe)];
      if (simbolo) return simbolo;
    }
  }
  return SIMBOLO_PADRAO;
}

/** D-PROD-564: o botão é o voltar da página (pelo nome que ele dá a quem ouve a tela)? */
export const ehVoltar = (/** @type {string} */ rotulo) => /^\s*voltar\b/i.test(textoEmPortugues(rotulo));

/** O botão está na tela (não escondido pelo estilo)? */
function desenhado(/** @type {HTMLElement} */ no) {
  try {
    const estilo = getComputedStyle(no);
    return estilo.display !== "none" && estilo.visibility !== "hidden";
  } catch {
    return true;
  }
}

/**
 * Lê o cabeçalho da página.
 * @param {HTMLElement} ancora o cabeçalho (`.mk-mhdr`)
 * @returns {{ descricao: { titulo: string, subtitulo: string, tituloTocavel: boolean, tituloDoMenu: string, menuDoTitulo: ItemDeMenu[], esquerda: any[], direita: any[] }, alvos: Map<string, HTMLElement> }}
 */
export function lerTopo(ancora) {
  /** @type {Map<string, HTMLElement>} */
  const alvos = new Map();
  const salvar = coresDoSalvar(ancora.ownerDocument);
  const noTitulo = ancora.querySelector(".mk-mhdr__title");
  const principal = /** @type {HTMLElement | null} */ (ancora.querySelector(".mk-mhdr__main"));
  const centro = principal || ancora.querySelector(".mk-mhdr__center") || noTitulo;

  const menuTitulo = menuDoTopo(principal?.getAttribute("data-topo-menu"));
  const tocavel = Boolean(principal?.hasAttribute("data-topo-toque")) && !menuTitulo;
  if (principal) alvos.set("titulo", principal);

  /** @type {any[]} */
  const esquerda = [];
  /** @type {any[]} */
  const direita = [];
  let n = 0;
  for (const botao of /** @type {HTMLButtonElement[]} */ (Array.from(ancora.querySelectorAll("button")))) {
    if (botao === principal || !desenhado(botao)) continue;
    const id = `b${n++}`;
    alvos.set(id, botao);
    const icone = botao.querySelector("svg");
    const girando = Boolean(icone?.classList.contains("animate-spin"));
    const menu = menuDoTopo(botao.getAttribute("data-topo-menu"));
    const selo = texto(botao.querySelector("[data-topo-selo]"));
    const corPropria = botao.hasAttribute("data-topo-cor") && icone ? corEmHex(getComputedStyle(icone).color) : undefined;
    const destaque = botao.classList.contains("mk-mhdr__round--salvar");
    const rotulo = botao.getAttribute("aria-label") || botao.getAttribute("title") || texto(botao);
    // D-PROD-564: o voltar da página é o voltar do sistema — só a seta, sempre à esquerda.
    const voltar = !menu && ehVoltar(rotulo);
    const item = {
      id,
      simbolo: voltar ? "chevron.left" : simboloDoBotao(botao),
      rotulo,
      desativado: Boolean(botao.disabled),
      destaque,
      girando,
      ...(selo ? { selo } : {}),
      ...(corPropria ? { cor: corPropria } : {}),
      // D-PROD-488: o Salvar é o verde do botão da página, com o ✓ escuro (sem isso o sistema o pinta de azul).
      ...(destaque ? salvar : {}),
      ...(menu ? { menu: menu.itens } : {}),
      ...(voltar ? { voltar: true } : {}),
    };
    const depoisDoCentro = centro ? Boolean(centro.compareDocumentPosition(botao) & Node.DOCUMENT_POSITION_FOLLOWING) : true;
    if (voltar) esquerda.unshift(item);
    else (depoisDoCentro ? direita : esquerda).push(item);
  }

  return {
    descricao: {
      titulo: texto(noTitulo),
      subtitulo: texto(ancora.querySelector(".mk-mhdr__sub")),
      tituloTocavel: tocavel,
      tituloDoMenu: menuTitulo?.titulo || "",
      menuDoTitulo: menuTitulo ? menuTitulo.itens : [],
      esquerda,
      direita,
    },
    alvos,
  };
}

/** O meio do cabeçalho na tela, de cima para baixo (a barra do sistema se alinha por ele). */
export function centroDoTopo(/** @type {HTMLElement} */ ancora) {
  const r = ancora.getBoundingClientRect();
  return Math.round((r.top + r.height / 2) * 2) / 2;
}

/**
 * O toque num botão da barra do sistema: vira o toque no botão da página.
 * Um botão que abre um menu da página (sem menu do sistema registrado) recebe o gesto que o abre.
 * @param {HTMLElement | undefined | null} alvo
 */
export function acionar(alvo) {
  if (!alvo || !alvo.isConnected || /** @type {any} */ (alvo).disabled) return false;
  if (alvo.getAttribute("aria-haspopup") === "menu") {
    try {
      const Evento = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
      alvo.dispatchEvent(new Evento("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
      return true;
    } catch {
      // sem gesto sintético: cai no clique
    }
  }
  alvo.click();
  return true;
}

/**
 * D-PROD-567 — a guarda das escolhas no menu da barra do sistema. A escolha não passa por um clique na página (vai
 * direto a `aoEscolher`), então a guarda de permissão da página não a vê: quem cuida da permissão (o `Layout`)
 * registra aqui a mesma conferência. Ela recebe o título do item e o botão da página que abriu o menu, e devolve
 * `false` para barrar (e avisar).
 * @typedef {(rotulo: string, botao: HTMLElement | null) => boolean} GuardaDoMenuDoTopo
 */
/** @type {GuardaDoMenuDoTopo | null} */
let guardaDoMenu = null;

/**
 * Registra a guarda das escolhas do menu da barra do sistema.
 * @param {GuardaDoMenuDoTopo} guarda
 * @returns {() => void} desfaz
 */
export function definirGuardaDoMenuDoTopo(guarda) {
  guardaDoMenu = guarda;
  return () => {
    if (guardaDoMenu === guarda) guardaDoMenu = null;
  };
}

/** O item do menu (também num submenu), pelo id. @param {ItemDeMenu[] | undefined} itens @param {string} id @returns {ItemDeMenu | null} */
const itemDoMenu = (itens, id) => {
  for (const i of Array.isArray(itens) ? itens : []) {
    if (i.id === id) return i;
    const filho = itemDoMenu(i.filhos, id);
    if (filho) return filho;
  }
  return null;
};

/**
 * A escolha num menu da barra do sistema. D-PROD-567: passa antes pela guarda de permissão (a mesma da página).
 * @param {Map<string, HTMLElement>} alvos
 * @param {string} botao id do botão (ou "titulo")
 * @param {string} item id do item
 */
export function escolher(alvos, botao, item) {
  const alvo = alvos.get(botao) ?? null;
  const menu = menuDoTopo(alvo?.getAttribute("data-topo-menu"));
  if (!menu) return false;
  const escolhido = itemDoMenu(menu.itens, item);
  if (guardaDoMenu && escolhido && guardaDoMenu(escolhido.titulo, alvo) === false) return true;
  menu.aoEscolher(item);
  return true;
}
