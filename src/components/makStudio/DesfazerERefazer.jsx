import React, { useEffect, useRef } from "react";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

const BOTOES = /** @type {const} */ (["desfazer", "refazer"]);
/** Onde o Ctrl+Z é do que se está digitando, ou da janela que está na frente. @param {EventTarget|null} alvo */
const ocupado = (alvo) => (alvo instanceof Element && Boolean(alvo.closest('input, textarea, select, [contenteditable="true"]'))) || Boolean(document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"]'));

/** Desfazer e refazer o que se mudou nesta visita: dois botões, e Ctrl+Z e Ctrl+Shift+Z no computador. @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio|import("./useMesaDaExtensao").MesaDaExtensao }} props */
export default function DesfazerERefazer({ mesa }) {
  const { andar, temPasso, guardando } = mesa;
  const ir = async (/** @type {"desfazer"|"refazer"} */ sentido) => {
    const problema = await andar(sentido);
    if (problema) notifyWarning(sentido === "desfazer" ? t("studio.naoDesfez", "Não deu para desfazer") : t("studio.naoRefez", "Não deu para refazer"), problema);
  };
  const atual = useRef({ ir, temPasso, guardando });
  atual.current = { ir, temPasso, guardando };
  useEffect(() => {
    const tecla = (/** @type {KeyboardEvent} */ e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "z" || e.repeat || e.defaultPrevented || ocupado(e.target)) return;
      const sentido = e.shiftKey ? "refazer" : "desfazer";
      e.preventDefault();
      if (atual.current.temPasso[sentido] && !atual.current.guardando) void atual.current.ir(sentido);
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);
  return (
    <div className="mk-studio__cab-acoes">
      {BOTOES.map((sentido) => {
        const { rotulo, web: Icone } = ICONE_DA_ACAO[sentido];
        return <button key={sentido} type="button" className="tb-btn tb-btn-icon" aria-label={rotulo} title={rotulo} disabled={guardando || !temPasso[sentido]} onClick={() => void ir(sentido)} data-testid={`studio-${sentido}`}><Icone className="h-4 w-4" aria-hidden /></button>;
      })}
    </div>
  );
}
