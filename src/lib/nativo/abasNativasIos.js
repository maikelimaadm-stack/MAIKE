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

/** O símbolo do sistema de cada aba (o mesmo desenho do ícone da barra da página). */
export const SIMBOLO_DA_ABA = Object.freeze({
  "pec-mapa-geral": "map",
  __modulos: "folder",
  "pec-lotes": "square.grid.2x2",
  "pec-bebedouros": "drop",
});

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
  try {
    if (!doc) return undefined;
    const v = getComputedStyle(doc.documentElement).getPropertyValue("--ds-acento-texto").trim();
    return /^#[0-9a-f]{6}$/i.test(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A barra da página apareceria agora? Ela fica no lugar, invisível, como âncora: se saiu da tela (registro aberto,
 * tela larga) ou se uma janela a cobre (folha, diálogo), a barra do sistema some junto.
 * @param {HTMLElement | null | undefined} ancora
 */
export function ancoraAparece(ancora) {
  try {
    if (!ancora || !ancora.isConnected) return false;
    const doc = ancora.ownerDocument;
    if (getComputedStyle(ancora).display === "none") return false;
    const r = ancora.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const alvo = doc.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 24));
    return Boolean(alvo) && (alvo === ancora || ancora.contains(alvo));
  } catch {
    return false;
  }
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
/** @param {boolean} visivel */
export const mostrarAbasNativas = (visivel) => NavegacaoNativa.mostrarAbas({ visivel });
/** @param {string} tema "claro" | "escuro" | "sistema" */
export const definirTemaDasAbas = (tema) => NavegacaoNativa.definirTema({ tema });

/**
 * D-PROD-482 — a barra de cima do sistema (o mesmo plugin).
 * @param {Record<string, unknown>} descricao o que `lerTopo` devolve, mais `centroY`, `cor` e `visivel`
 */
export const definirTopoNativo = (descricao) => NavegacaoNativa.definirTopo(descricao);
/** @param {boolean} visivel */
export const mostrarTopoNativo = (visivel) => NavegacaoNativa.mostrarTopo({ visivel });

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

/** O app do iPhone instalado traz a lista de opções do sistema? */
export function listaDoSistemaDisponivel() {
  return temLista;
}

/** Pergunta ao app instalado o que ele sabe fazer além das barras. Fora do iPhone não pergunta nada. */
export function conferirRecursosNativos() {
  if (!abasNativasDisponiveis()) return Promise.resolve(false);
  return Promise.resolve()
    .then(() => NavegacaoNativa.recursos())
    .then((/** @type {any} */ r) => {
      temLista = Number(r?.lista) >= 1;
      return temLista;
    })
    .catch(() => {
      temLista = false;
      return false;
    });
}

/** @param {Record<string, unknown>} pedido o que `descreverLista` devolve */
export const abrirListaNativa = (pedido) => NavegacaoNativa.abrirLista(pedido);
/** @param {Record<string, unknown>} troca só o que mudou: `opcoes`, `marcados`, `carregando`, `temMais`, `rodape` */
export const atualizarListaNativa = (troca) => NavegacaoNativa.atualizarLista(troca);
export const fecharListaNativa = () => NavegacaoNativa.fecharLista();

/**
 * @param {{ aoMarcar: (ids: string[]) => void, aoPesquisar: (texto: string) => void, aoPedirMais: () => void }} p
 * @returns {Promise<() => void>} desliga
 */
export async function ouvirListaNativa({ aoMarcar, aoPesquisar, aoPedirMais }) {
  const marcou = await NavegacaoNativa.addListener("listaMarcou", (/** @type {any} */ e) => {
    if (e && Array.isArray(e.ids)) aoMarcar(e.ids.map(String));
  });
  const pesquisou = await NavegacaoNativa.addListener("listaPesquisou", (/** @type {any} */ e) => {
    aoPesquisar(typeof e?.texto === "string" ? e.texto : "");
  });
  const pediuMais = await NavegacaoNativa.addListener("listaPediuMais", () => aoPedirMais());
  return () => {
    for (const ouvinte of [marcou, pesquisou, pediuMais]) {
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
