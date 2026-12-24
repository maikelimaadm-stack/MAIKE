import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { useCantoDoMakIa } from "@/hooks/useCantoDoMakIa";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Plus = ICONE_DA_ACAO.novo.web;

/**
 * Botão flutuante de ações no celular (Speed Dial, `.mk-dial` do modelo visual de referência): abre leque de ações
 * com véu. D-PROD-549: ao rolar a lista para baixo, o botão de Novo e a cápsula em cima dele somem; ao rolar para cima
 * (ou voltar ao topo), aparecem de novo. Com o leque aberto, nada some.
 * D-PROD-568: a altura real da pilha (cápsula + botão de Novo) vai para `--mk-altura-da-pilha` na raiz: a lista em
 * cartões usa esse número como folga no fim da rolagem. Numa lista curta (que não rola, e onde a pilha nunca some) a
 * pilha não cobre a quantidade e o valor à direita do último cartão.
 *
 * @param {{
 *   acoes: Array<{ key: string, label: string, icon: React.ReactNode, tone?: string, onSelect: () => void }>,
 *   rotulo?: string,
 *   extras?: React.ReactNode,
 *   acimaDaSelecao?: boolean,
 * }} props `extras`: botões redondos em cima do botão (lupa, troca de visualização e ⚡ da lista — D-PROD-522/529);
 *   `acimaDaSelecao`: com a barra do modo de seleção à vista, a cápsula sobe para ficar acima dela
 */
export default function CadastroMobileDial({ acoes, rotulo = t("common.acoes", "Ações"), extras = null, acimaDaSelecao = false }) {
  const [aberto, setAberto] = useState(false);
  const [recolhido, setRecolhido] = useState(false);
  const baseRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const temPilha = Boolean(acoes?.length || extras);
  // D-PROD-836: a pilha mora no canto do botão do MAK IA; ele vai para o outro lado, sobe e some junto com ela.
  useCantoDoMakIa(!temPilha ? null : recolhido && !aberto ? "recolhido" : acimaDaSelecao ? "selecao" : "lista");

  // D-PROD-568: mede a pilha e publica a altura para a folga da lista (sem medida, a folga fica a de antes).
  useLayoutEffect(() => {
    const base = baseRef.current;
    const raiz = typeof document === "undefined" ? null : document.documentElement;
    if (!base || !raiz) return undefined;
    const publicar = () => {
      const altura = Math.ceil(base.getBoundingClientRect().height);
      if (altura > 0) raiz.style.setProperty("--mk-altura-da-pilha", `${altura}px`);
      else raiz.style.removeProperty("--mk-altura-da-pilha");
    };
    publicar();
    const Observador = typeof window === "undefined" ? undefined : window.ResizeObserver;
    const observador = Observador ? new Observador(publicar) : null;
    observador?.observe(base);
    return () => {
      observador?.disconnect();
      raiz.style.removeProperty("--mk-altura-da-pilha");
    };
  }, [temPilha]);

  useEffect(() => {
    const pos = new WeakMap();
    const onScroll = (e) => {
      const alvo = e.target instanceof Element ? e.target : document.scrollingElement;
      if (!alvo) return;
      // A distância soma desde onde a rolagem mudou de sentido (âncora): rolar devagar, de pouco em pouco,
      // também conta, e uma volta pequena no meio recomeça a conta.
      const atual = alvo.scrollTop;
      const { ancora, ultimo } = pos.get(alvo) ?? { ancora: 0, ultimo: 0 };
      const virou = (atual - ultimo) * (ultimo - ancora) < 0;
      const base = virou ? ultimo : ancora;
      if (atual <= 0) {
        pos.set(alvo, { ancora: 0, ultimo: 0 });
        setRecolhido(false);
      } else if (atual - base > 6) {
        pos.set(alvo, { ancora: atual, ultimo: atual });
        setRecolhido(true);
      } else if (base - atual > 6) {
        pos.set(alvo, { ancora: atual, ultimo: atual });
        setRecolhido(false);
      } else {
        pos.set(alvo, { ancora: base, ultimo: atual });
      }
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);

  useEffect(() => {
    if (!aberto) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setAberto(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aberto]);

  if ((!acoes?.length && !extras) || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={[
        "mk-dial",
        aberto && "is-open",
        acimaDaSelecao && "is-acima-da-selecao",
        recolhido && !aberto && "is-recolhido",
      ]
        .filter(Boolean)
        .join(" ")}
      data-testid="mk-dial"
    >
      <div className="mk-dial__veu" aria-hidden="true" onClick={() => setAberto(false)} />
      <div className="mk-dial__pilha">
        {/* O menu suspenso: um cartão só com as ações em linhas (nome à esquerda, ícone à direita). Só desenho:
            as ações continuam botões, achados pelo nome por quem usa leitor de tela (e pelos testes). */}
        <div className="mk-dial__menu">
        {(acoes ?? []).map((item, idx) => (
          <button
            key={item.key}
            type="button"
            className={item.tone === "red" ? "mk-dial__item mk-dial__item--red" : "mk-dial__item"}
            style={/** @type {React.CSSProperties} */ ({ "--d": `${(acoes.length - 1 - idx) * 38}ms` })}
            tabIndex={aberto ? undefined : -1}
            onClick={() => {
              setAberto(false);
              item.onSelect();
            }}
          >
            <span className="mk-dial__rotulo">{item.label}</span>
            <span className="mk-dial__ic" aria-hidden="true">
              {item.icon}
            </span>
          </button>
        ))}
        </div>
        <div className="mk-dial__base" ref={baseRef}>
          {extras ? (
            <div className="mk-dial__extras" data-testid="mk-dial-extras">
              {extras}
            </div>
          ) : null}
          {acoes?.length ? (
            <button
              type="button"
              className="mk-dial__fab"
              aria-label={rotulo}
              aria-expanded={aberto}
              onClick={() => setAberto((v) => !v)}
            >
              <Plus aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
