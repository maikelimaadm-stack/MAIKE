/**
 * D-PROD-480 — no iPhone, a barra de baixo é a do sistema: a mesma lista de abas, desenhada pelo aparelho.
 *
 * A página manda as abas, a aba ativa e se a barra aparece; o sistema desenha. O toque numa aba volta como o
 * evento "abaTocada" e quem navega continua sendo a página (as mesmas regras do site e do Android).
 *
 * Só existe no app do iPhone com o build que traz a barra (ios/App/App/NavegacaoNativa.swift). Em qualquer outro
 * lugar, e se uma chamada falhar, vale a barra da página, como sempre.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";
import { ehIos } from "./escolhaNativaIos.js";
import { coresDoSalvar, corDoToken } from "./topoNativoIos.js";
import { ICONE_DA_ABA } from "@/lib/icones/iconesDoSistema";

const NOME = "NavegacaoNativa";

/** @type {any} */
let plugin = null;
/**
 * O plugin é registrado no primeiro uso, não ao carregar o arquivo: os seletores da página importam este arquivo
 * em todo lugar (D-PROD-485) e, no site e no Android, nada é registrado.
 * @type {any}
 */
const NavegacaoNativa = new Proxy(
  {},
  {
    get(_alvo, nome) {
      if (!plugin) plugin = registerPlugin(NOME);
      return plugin[nome];
    },
  },
);

/**
 * O símbolo do sistema de cada aba (o mesmo desenho do ícone da barra da página), da biblioteca única
 * (`ICONE_DA_ABA`, D-PROD-565).
 */
export const SIMBOLO_DA_ABA = Object.freeze(Object.fromEntries(Object.entries(ICONE_DA_ABA).map(([id, c]) => [id, c.sf])));

/** O app do iPhone instalado traz a barra do sistema? */
export function abasNativasDisponiveis() {
  try {
    return ehIos() && Capacitor.isPluginAvailable(NOME);
  } catch {
    return false;
  }
}

/**
 * As abas da página no formato da barra do sistema.
 * @param {{ id: string, label: string, url?: string | null }[]} paginas
 * @param {(url: string) => boolean} temAcesso
 */
export function abasParaOSistema(paginas, temAcesso) {
  return paginas.map((p) => ({
    id: p.id,
    titulo: p.label,
    simbolo: SIMBOLO_DA_ABA[/** @type {keyof typeof SIMBOLO_DA_ABA} */ (p.id)] || "circle",
    travada: p.url ? !temAcesso(p.url) : false,
  }));
}

/** A cor da aba ativa: o verde de texto do Design System, lido da página (um lugar só). */
export function corDaAbaAtiva(doc = typeof document === "undefined" ? null : document) {
  return corDoToken("--ds-acento-texto", doc);
}

export { coresDoSalvar };

/** "rgba(r, g, b, a)" → a (0 a 1); "rgb(...)" → 1; o resto → 0. */
function alfaDoFundo(/** @type {string} */ cor) {
  const m = /^rgba?\(([^)]*)\)/.exec(String(cor || "").trim());
  if (!m) return 0;
  const partes = m[1].split(/[\s,/]+/).filter(Boolean);
  if (partes.length < 4) return 1;
  const a = partes[3].endsWith("%") ? Number.parseFloat(partes[3]) / 100 : Number.parseFloat(partes[3]);
  return Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 0;
}

/**
 * D-PROD-488 — o que está por cima de um ponto da âncora:
 * - nada que receba toque (a página travada por um menu que não cobre o ponto): `aparece`;
 * - o fundo escuro de uma janela (camada da tela toda, meio transparente): `esmaecida`, com o escuro dele;
 * - qualquer outra coisa (a própria janela, um painel, um aviso): `coberta`.
 * @param {Element} alvo o elemento por cima do ponto
 * @param {Window} win
 * @returns {{ como: "aparece" | "coberta" } | { como: "esmaecida", quanto: number }}
 */
function oQueCobre(alvo, win) {
  const doc = alvo.ownerDocument;
  if (alvo === doc.documentElement || alvo === doc.body) return { como: "aparece" };
  const largura = win.innerWidth || 0;
  const altura = win.innerHeight || 0;
  let opaco = false;
  for (let no = /** @type {Element | null} */ (alvo); no && no !== doc.body && no !== doc.documentElement; no = no.parentElement) {
    const estilo = win.getComputedStyle(no);
    const alfa = alfaDoFundo(estilo.backgroundColor);
    const cheio = alfa >= 0.99 || Boolean(estilo.backgroundImage && estilo.backgroundImage !== "none");
    const r = no.getBoundingClientRect();
    const telaToda = largura > 0 && altura > 0 && r.width >= largura * 0.9 && r.height >= altura * 0.9;
    if (!telaToda) {
      if (cheio) opaco = true;
      continue;
    }
    // A camada da tela toda: o fundo de uma janela. Transparente, só pega o toque: o fundo pode estar por baixo.
    if (opaco || cheio) return { como: "coberta" };
    if (alfa > 0.01) return { como: "esmaecida", quanto: Math.round(alfa * 100) / 100 };
  }
  return { como: "coberta" };
}

/**
 * Como está a barra da página agora. Ela fica no lugar, invisível, como âncora:
 * - `aparece`: nada por cima;
 * - `esmaecida`: o fundo de uma janela por cima (diálogo, folha); `quanto` é o escuro do fundo;
 * - `coberta`: um pedaço opaco por cima (a própria folha, um painel);
 * - `fora`: saiu da tela (registro aberto, tela larga) ou não existe.
 * @param {HTMLElement | null | undefined} ancora
 * @returns {{ como: "aparece" | "coberta" | "fora" } | { como: "esmaecida", quanto: number }}
 */
export function estadoDaAncora(ancora) {
  try {
    if (!ancora || !ancora.isConnected) return { como: "fora" };
    const doc = ancora.ownerDocument;
    const win = doc.defaultView || window;
    if (win.getComputedStyle(ancora).display === "none") return { como: "fora" };
    const r = ancora.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return { como: "fora" };
    const alvo = doc.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 24));
    if (!alvo) return { como: "fora" };
    if (alvo === ancora || ancora.contains(alvo)) return { como: "aparece" };
    return oQueCobre(alvo, win);
  } catch {
    return { como: "fora" };
  }
}

/**
 * A barra da página apareceria agora (nada por cima)?
 * @param {HTMLElement | null | undefined} ancora
 */
export function ancoraAparece(ancora) {
  return estadoDaAncora(ancora).como === "aparece";
}

/**
 * D-PROD-488 — o que pedir a uma barra do sistema para um estado da âncora. Com o fundo de uma janela por cima, a
 * barra do sistema escurece junto com ele (app que sabe) ou some (app de antes); a da página continua invisível,
 * então por baixo da janela não volta o modelo antigo. `esmaecido` só vai quando há o que escurecer.
 * @param {ReturnType<typeof estadoDaAncora>} estado
 * @param {boolean} sabeEsmaecer
 * @returns {{ visivel: boolean, esmaecido?: number }}
 */
export function pedidoDaBarra(estado, sabeEsmaecer) {
  if (estado.como === "aparece") return { visivel: true };
  if (estado.como === "esmaecida" && sabeEsmaecer) return { visivel: true, esmaecido: estado.quanto };
  return { visivel: false };
}

/** Uma janela que trava a página está aberta (menu, lista)? Aí o primeiro toque só fecha a janela, como na página. */
export function paginaTravada(doc = typeof document === "undefined" ? null : document) {
  try {
    return Boolean(doc) && getComputedStyle(/** @type {Document} */ (doc).body).pointerEvents === "none";
  } catch {
    return false;
  }
}

/** Fecha a janela de cima (o mesmo que a tecla Esc). */
export function fecharJanelaDeCima(doc = typeof document === "undefined" ? null : document) {
  try {
    doc?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  } catch {
    // sem teclado sintético: a janela fecha no próximo toque nela
  }
}

/** @param {{ itens: { id: string, titulo: string, simbolo: string, travada: boolean }[], ativa?: string, cor?: string, visivel?: boolean }} p */
export const definirAbasNativas = (p) => NavegacaoNativa.definirAbas(p);
/** @param {string} id */
export const marcarAbaNativa = (id) => NavegacaoNativa.marcarAba({ id });
/** @param {boolean | { visivel: boolean, esmaecido?: number }} p */
export const mostrarAbasNativas = (p) => NavegacaoNativa.mostrarAbas(typeof p === "boolean" ? { visivel: p } : p);
/** @param {string} tema "claro" | "escuro" | "sistema" */
export const definirTemaDasAbas = (tema) => NavegacaoNativa.definirTema({ tema });

/**
 * D-PROD-482 — a barra de cima do sistema (o mesmo plugin).
 * @param {Record<string, unknown>} descricao o que `lerTopo` devolve, mais `centroY`, `cor` e `visivel`
 */
export const definirTopoNativo = (descricao) => NavegacaoNativa.definirTopo(descricao);
/** @param {boolean | { visivel: boolean, esmaecido?: number }} p */
export const mostrarTopoNativo = (p) => NavegacaoNativa.mostrarTopo(typeof p === "boolean" ? { visivel: p } : p);

/**
 * @param {{ aoTocar: (id: string) => void, aoEscolher: (botao: string, item: string) => void }} p
 * @returns {Promise<() => void>} desliga
 */
export async function ouvirTopoNativo({ aoTocar, aoEscolher }) {
  const toque = await NavegacaoNativa.addListener("topoTocado", (/** @type {any} */ e) => {
    if (e && typeof e.id === "string") aoTocar(e.id);
  });
  const escolha = await NavegacaoNativa.addListener("topoMenuEscolhido", (/** @type {any} */ e) => {
    if (e && typeof e.botao === "string" && typeof e.item === "string") aoEscolher(e.botao, e.item);
  });
  return () => {
    for (const ouvinte of [toque, escolha]) {
      try {
        ouvinte?.remove?.();
      } catch {
        // já saiu
      }
    }
  };
}

/**
 * D-PROD-485 — a lista de opções do sistema (o mesmo plugin). O app instalado pode ser de antes dela: a página
 * pergunta uma vez, ao abrir, o que este app sabe fazer. Sem resposta, vale a folha da página.
 */
let temLista = false;
/** D-PROD-488 — o app instalado sabe escurecer as barras com o fundo de uma janela da página? */
let temEsmaecer = false;
/** D-PROD-505 — o app instalado abre o pop-up do sistema preso a um botão da página? */
let temMenu = false;
/** D-PROD-564 — a lista do app instalado desenha linhas com a chave liga/desliga do sistema? */
let temChave = false;
/** D-PROD-568 — o app instalado tem a caixa de confirmação do sistema com o botão vermelho de excluir? */
let temDialogo = false;

/** O app do iPhone instalado tem a caixa de confirmação do sistema com o botão vermelho de excluir (D-PROD-568)? */
export function dialogoDoSistemaDisponivel() {
  return temDialogo;
}

/** O app do iPhone instalado abre o pop-up do sistema preso a um botão (D-PROD-505)? */
export function menuDoSistemaDisponivel() {
  return temMenu;
}

/** A lista do sistema do app instalado desenha linhas com a chave liga/desliga do sistema (D-PROD-564)? */
export function listaComChaveDisponivel() {
  return temLista && temChave;
}

/** O app do iPhone instalado traz a lista de opções do sistema? */
export function listaDoSistemaDisponivel() {
  return temLista;
}

/** O app do iPhone instalado escurece as barras com o fundo de uma janela da página (D-PROD-488)? */
export function esmaecerDisponivel() {
  return temEsmaecer;
}

/** Pergunta ao app instalado o que ele sabe fazer além das barras. Fora do iPhone não pergunta nada. */
export function conferirRecursosNativos() {
  if (!abasNativasDisponiveis()) return Promise.resolve(false);
  return Promise.resolve()
    .then(() => NavegacaoNativa.recursos())
    .then((/** @type {any} */ r) => {
      temLista = Number(r?.lista) >= 1;
      temEsmaecer = Number(r?.esmaecer) >= 1;
      temMenu = Number(r?.menu) >= 1;
      temChave = Number(r?.chave) >= 1;
      temDialogo = Number(r?.dialogo) >= 1;
      return temLista;
    })
    .catch(() => {
      temLista = false;
      temEsmaecer = false;
      temMenu = false;
      temChave = false;
      temDialogo = false;
      return false;
    });
}

/** @param {Record<string, unknown>} pedido o que `descreverLista` devolve */
export const abrirListaNativa = (pedido) => NavegacaoNativa.abrirLista(pedido);
/** @param {Record<string, unknown>} troca só o que mudou: `opcoes`, `marcados`, `carregando`, `temMais`, `rodape` */
export const atualizarListaNativa = (troca) => NavegacaoNativa.atualizarLista(troca);
/** D-PROD-571 — com `sessao`, fecha só a lista dessa abertura (o app antigo ignora e fecha a que estiver aberta). */
export const fecharListaNativa = (/** @type {string | undefined} */ sessao) =>
  NavegacaoNativa.fecharLista(sessao ? { sessao } : {});
/** @param {Record<string, unknown>} pedido `{ titulo, opcoes, x, y, largura, altura, sessao }` → `{ id }` | `{ cancelou }` */
export const abrirMenuNativo = (pedido) => NavegacaoNativa.abrirMenu(pedido);
/** D-PROD-571 — fecha o pop-up desta abertura sem escolha. O app de antes não tem: a falha é ignorada por quem chama. */
export const fecharMenuNativo = (/** @type {string} */ sessao) => NavegacaoNativa.fecharMenu({ sessao });

/** D-PROD-571 — um número para cada abertura da lista ou do pop-up do sistema. */
let ultimaSessao = 0;
export function novaSessaoNativa() {
  ultimaSessao += 1;
  return `s${Date.now().toString(36)}-${ultimaSessao}`;
}
/**
 * D-PROD-568 — a caixa de confirmação (ou de aviso) do sistema.
 * @param {{ titulo: string, mensagem: string, textoConfirmar: string, textoCancelar: string, destrutivo: boolean,
 *   soInformar: boolean }} pedido → `{ confirmou }`
 */
export const confirmarNoSistema = (pedido) => NavegacaoNativa.confirmar(pedido);

/**
 * @param {{ aoMarcar: (ids: string[]) => void, aoPesquisar: (texto: string) => void, aoPedirMais: () => void,
 *   aoChavear?: (id: string, ligado: boolean) => void, sessao?: string }} p `aoChavear`: D-PROD-564, a troca de uma
 *   chave da lista. `sessao`: D-PROD-571, só valem os avisos desta abertura (o app de antes manda sem sessão: valem)
 * @returns {Promise<() => void>} desliga
 */
export async function ouvirListaNativa({ aoMarcar, aoPesquisar, aoPedirMais, aoChavear, sessao }) {
  const desta = (/** @type {any} */ e) => !sessao || typeof e?.sessao !== "string" || e.sessao === sessao;
  const marcou = await NavegacaoNativa.addListener("listaMarcou", (/** @type {any} */ e) => {
    if (e && desta(e) && Array.isArray(e.ids)) aoMarcar(e.ids.map(String));
  });
  const pesquisou = await NavegacaoNativa.addListener("listaPesquisou", (/** @type {any} */ e) => {
    if (desta(e)) aoPesquisar(typeof e?.texto === "string" ? e.texto : "");
  });
  const pediuMais = await NavegacaoNativa.addListener("listaPediuMais", (/** @type {any} */ e) => {
    if (desta(e)) aoPedirMais();
  });
  const chaveou = aoChavear
    ? await NavegacaoNativa.addListener("listaChaveou", (/** @type {any} */ e) => {
        if (e && desta(e) && typeof e.id === "string") aoChavear(e.id, Boolean(e.ligado));
      })
    : null;
  return () => {
    for (const ouvinte of [marcou, pesquisou, pediuMais, chaveou]) {
      try {
        ouvinte?.remove?.();
      } catch {
        // já saiu
      }
    }
  };
}

/**
 * @param {(id: string) => void} aoTocar
 * @returns {Promise<() => void>} desliga
 */
export async function ouvirAbaTocada(aoTocar) {
  const ouvinte = await NavegacaoNativa.addListener("abaTocada", (/** @type {any} */ e) => {
    if (e && typeof e.id === "string") aoTocar(e.id);
  });
  return () => {
    try {
      ouvinte?.remove?.();
    } catch {
      // já saiu
    }
  };
}
