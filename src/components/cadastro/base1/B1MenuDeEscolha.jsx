import React from "react";
import { createPortal } from "react-dom";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { abrirMenuDoSistema, menuDoSistemaLigado } from "@/lib/nativo/menuDoSistema";
import { t } from "@/lib/i18n";

const Check = ICONE_DO_CONTROLE.marcado.web;
const Search = ICONE_DA_ACAO.buscar.web;

/**
 * MODELO DE LINHAS DO MOTOR BASE1 — o MENU de escolha, colado no campo.
 *
 * A escolhida leva o ✓ à esquerda; a primeira linha é "Pesquisar" (quando `comPesquisa`), que entrega a vez à lista
 * em folha. Abre embaixo do campo, alinhado à direita dele; sem espaço embaixo, abre para cima. Tocar fora fecha.
 * Campo opcional com valor: logo depois de "Pesquisar" vem "Limpar seleção" (`limpar`), em azul.
 *
 * No app do iPhone o menu é o do sistema (R16): quem abre chama antes `abrirMenuDeEscolhaNoSistema` e só mostra
 * este quando o sistema não abre.
 */

export const ID_PESQUISAR = "__b1_pesquisar__";
export const ID_LIMPAR = "__b1_limpar__";

/**
 * "TR-01 · TRATOR 01 · 110 CV" → "TR-01 · Trator 01 · 110 CV": sem tudo em maiúsculas; códigos com número e a unidade, "(L)", ficam.
 * A ligação ("de", "a", "e") só vai para minúscula no meio do nome: no fim ela é código ("Setor A" fica "Setor A").
 */
const LIGA = new Set(["A", "E", "O", "DE", "DA", "DO", "DAS", "DOS", "EM", "NA", "NO", "COM", "PARA", "POR"]);
export const textoDeLinha = (/** @type {string} */ t) =>
  String(t || "")
    .split(" ")
    .map((p, k, todas) => (k > 0 && k < todas.length - 1 && LIGA.has(p) ? p.toLowerCase() : /\d|^\(?[A-Z]{1,2}\)?$/.test(p) || p !== p.toUpperCase() ? p : p.charAt(0) + p.slice(1).toLowerCase()))
    .join(" ");

/**
 * Tenta o menu do sistema (app do iPhone).
 * @param {HTMLElement|null} botao
 * @param {{ titulo: string, opcoes: Array<{ id: string, rotulo: string }>, valor: string|null, comPesquisa: boolean, limpar?: string|null }} pedido
 *   `limpar`: com texto, o menu traz a opção de limpar a escolha (campo opcional com valor)
 * @returns {Promise<{ id: string } | { pesquisar: true } | { limpar: true } | { cancelou: true } | null>} `null`: o sistema não abriu
 */
export async function abrirMenuDeEscolhaNoSistema(botao, { titulo, opcoes, valor, comPesquisa, limpar = null }) {
  if (!menuDoSistemaLigado()) return null;
  const resposta = await abrirMenuDoSistema(botao, {
    titulo,
    opcoes: [
      ...(comPesquisa ? [{ id: ID_PESQUISAR, titulo: t("common.pesquisar2", "Pesquisar"), simbolo: ICONE_DA_ACAO.buscar.sf }] : []),
      ...(limpar ? [{ id: ID_LIMPAR, titulo: limpar, simbolo: ICONE_DO_CONTROLE.limparCampo.sf }] : []),
      ...opcoes.map((o) => ({ id: o.id, titulo: textoDeLinha(o.rotulo), marcado: o.id === valor })),
    ],
  });
  if (!resposta) return null;
  if ("id" in resposta) return resposta.id === ID_PESQUISAR ? { pesquisar: true } : resposta.id === ID_LIMPAR ? { limpar: true } : { id: resposta.id };
  return { cancelou: true };
}

/** Largura do `.b1l-menu` (264px, menos em tela estreita), para saber se ele cabe à esquerda do campo. */
const larguraDoMenu = () => Math.min(264, window.innerWidth - 32);

/** Onde o menu abre, pelo retângulo do campo: pela borda direita dele ou, num botão da esquerda da tela, pela esquerda. `itens`: as opções mais a de limpar. @param {DOMRect} r @param {number} itens @param {boolean} comPesquisa */
const posicaoDoMenu = (r, itens, comPesquisa) => {
  const teto = window.innerHeight * 0.55;
  const alto = Math.min(itens * 42 + 16 + (comPesquisa ? 56 : 0), teto);
  const pelaEsquerda = r.width > 0 && r.right - larguraDoMenu() < 12;
  const lado = pelaEsquerda ? { left: Math.max(12, r.left) } : { right: Math.max(12, window.innerWidth - r.right) };
  const canto = pelaEsquerda ? "left" : "right";
  return r.bottom + 8 + alto < window.innerHeight - 12
    ? { top: r.bottom + 6, ...lado, maxHeight: Math.min(teto, window.innerHeight - r.bottom - 24), transformOrigin: `top ${canto}` }
    : { bottom: window.innerHeight - r.top + 6, ...lado, maxHeight: Math.min(teto, r.top - 24), transformOrigin: `bottom ${canto}` };
};

/**
 * @param {{ aberto: boolean, ancora: () => (HTMLElement|null), rotulo: string, valor: string|null,
 *   opcoes: Array<{ id: string, rotulo: string, desativada?: boolean }>, comPesquisa?: boolean,
 *   onEscolher: (id: string) => void, onPesquisar: () => void, onFechar: () => void, textoVazio?: string, testId?: string,
 *   limpar?: string|null, onLimpar?: () => void }} props
 */
export default function B1MenuDeEscolha({ aberto, ancora, rotulo, valor, opcoes, comPesquisa = false, onEscolher, onPesquisar, onFechar, textoVazio = t("common.nadaParaEscolher", "Nada para escolher"), testId, limpar = null, onLimpar = undefined }) {
  const [pos, setPos] = React.useState(/** @type {React.CSSProperties|null} */ (null));
  // O menu abre FORA da linha (na janela onde a linha está, ou no corpo da página): assim o cartão não o corta e o
  // desenho da linha não chega nele.
  const [alvo, setAlvo] = React.useState(/** @type {Element|null} */ (null));
  React.useLayoutEffect(() => {
    if (!aberto) return setPos(null);
    const el = ancora();
    if (!el) return onFechar();
    setAlvo(el.closest('[role="dialog"], .mk-ll-dlg, .mk-sheet') ?? document.body);
    setPos(posicaoDoMenu(el.getBoundingClientRect(), opcoes.length + (limpar ? 1 : 0), comPesquisa));
    return undefined;
    // só ao abrir: a lista não muda de lugar enquanto está aberta
  }, [aberto]);
  const menuRef = React.useRef(/** @type {HTMLDivElement|null} */ (null));
  const itens = () => Array.from(menuRef.current?.querySelectorAll('[role="menuitemradio"]:not(:disabled), [role="menuitem"]') ?? []);
  // Ao fechar, o foco volta ao campo (se não foi para outro lugar).
  const voltarFoco = () => {
    const a = document.activeElement;
    if (!a || a === document.body || menuRef.current?.contains(a)) {
      const el = ancora();
      /** @type {HTMLElement|null} */ (el?.querySelector?.('[role="combobox"]') ?? el)?.focus?.({ preventScroll: true });
    }
  };
  // Ao abrir, o foco vai para a escolhida (ou a primeira opção).
  const visivel = Boolean(aberto && pos && alvo);
  React.useEffect(() => {
    if (!visivel) return;
    const l = itens();
    /** @type {HTMLElement|undefined} */ (l.find((el) => el.getAttribute("aria-checked") === "true") ?? l[0])?.focus({ preventScroll: true });
  }, [visivel]);
  React.useEffect(() => {
    if (!aberto) return undefined;
    // Na captura da janela, antes da janela de baixo: o Esc fecha só o menu.
    const tecla = (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      voltarFoco();
      onFechar();
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [aberto, onFechar]);
  /** Setas, Home e End andam entre as opções. @param {React.KeyboardEvent} e */
  const andar = (e) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const l = itens();
    if (!l.length) return;
    e.preventDefault();
    const i = l.indexOf(/** @type {Element} */ (document.activeElement));
    const k = e.key === "Home" ? 0 : e.key === "End" ? l.length - 1 : e.key === "ArrowDown" ? (i + 1) % l.length : (i - 1 + l.length) % l.length;
    /** @type {HTMLElement} */ (l[k])?.focus({ preventScroll: true });
  };
  if (!visivel) return null;
  return createPortal(
    <div className="b1l-menu-fundo" onClick={(e) => { e.stopPropagation(); voltarFoco(); onFechar(); }} data-testid={testId ? `${testId}-fundo` : undefined}>
      <div ref={menuRef} className="b1l-menu" role="menu" aria-label={rotulo} style={pos ?? undefined} onClick={(e) => e.stopPropagation()} onKeyDown={andar} data-testid={testId ? `${testId}-lista` : undefined}>
        {comPesquisa ? (
          <button type="button" className="b1l-menu__busca" onClick={() => { voltarFoco(); onPesquisar(); }} data-testid={testId ? `${testId}-busca` : undefined}>
            <Search size={17} aria-hidden />
            <span>{t("common.pesquisar2", "Pesquisar")}</span>
          </button>
        ) : null}
        {limpar ? (
          <button type="button" role="menuitem" className="b1l-menu__item b1l-menu__limpar" onClick={() => { voltarFoco(); onLimpar?.(); }} data-testid={testId ? `${testId}-limpar` : undefined}>
            <span className="b1l-menu__check" aria-hidden />
            <span className="b1l-menu__nome">{limpar}</span>
          </button>
        ) : null}
        {opcoes.map((o) => (
          <button key={o.id} type="button" role="menuitemradio" aria-checked={o.id === valor} disabled={o.desativada} className="b1l-menu__item" onClick={() => { voltarFoco(); onEscolher(o.id); }}>
            <span className="b1l-menu__check" aria-hidden>{o.id === valor ? <Check size={17} strokeWidth={2.2} /> : null}</span>
            <span className="b1l-menu__nome">{textoDeLinha(o.rotulo)}</span>
          </button>
        ))}
        {!opcoes.length && !limpar ? <div className="b1l-menu__vazio">{textoVazio}</div> : null}
      </div>
    </div>,
    alvo,
  );
}
