/**
 * D-PROD-480 — liga a barra de baixo do sistema no iPhone e a mantém igual à da página.
 *
 * Devolve `true` quando quem aparece é a barra do sistema: aí a barra da página fica no lugar, invisível, só como
 * âncora (lugar, tamanho e o que a cobre). Devolve `false` em todo o resto: site, Android, iPhone com build antigo
 * e qualquer falha de chamada. Nesse caso a barra da página aparece como sempre.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  abasNativasDisponiveis,
  corDaAbaAtiva,
  definirAbasNativas,
  definirTemaDasAbas,
  esmaecerDisponivel,
  estadoDaAncora,
  fecharJanelaDeCima,
  marcarAbaNativa,
  mostrarAbasNativas,
  ouvirAbaTocada,
  paginaTravada,
  pedidoDaBarra,
} from "./abasNativasIos.js";

const calado = () => {};

/**
 * @param {{
 *   ligada: boolean,
 *   itens: { id: string, titulo: string, simbolo: string, travada: boolean }[],
 *   ativa: string,
 *   tema: string,
 *   ancoraRef: { current: HTMLElement | null },
 *   aoTocar: (id: string) => void,
 * }} p
 * @returns {boolean}
 */
export function useAbasNativasIos({ ligada, itens, ativa, tema, ancoraRef, aoTocar }) {
  const disponivel = useMemo(() => abasNativasDisponiveis(), []);
  const [nativa, setNativa] = useState(false);
  const aoTocarRef = useRef(aoTocar);
  aoTocarRef.current = aoTocar;
  const ativaRef = useRef(ativa);
  ativaRef.current = ativa;
  const chave = JSON.stringify(itens);
  const chaveRef = useRef(chave);
  chaveRef.current = chave;
  /** Se a barra do sistema está à vista agora (o último pedido do passo 4). */
  const visivelRef = useRef(false);

  // 1. A lista de abas (nasce escondida: quem mostra é o passo 4, com a âncora na tela).
  useEffect(() => {
    if (!disponivel || !ligada) {
      setNativa(false);
      return undefined;
    }
    let vivo = true;
    definirAbasNativas({ itens: JSON.parse(chave), ativa: ativaRef.current, cor: corDaAbaAtiva(), visivel: false })
      .then(() => {
        if (vivo) setNativa(true);
      })
      .catch(() => {
        if (vivo) setNativa(false);
      });
    return () => {
      vivo = false;
    };
  }, [disponivel, ligada, chave]);

  // 2. A aba ativa e o tema.
  useEffect(() => {
    if (nativa) marcarAbaNativa(ativa).catch(calado);
  }, [nativa, ativa]);
  useEffect(() => {
    if (nativa) definirTemaDasAbas(tema).catch(calado);
  }, [nativa, tema]);

  // 3. O toque: a página faz o mesmo que o toque na barra dela; depois a marca volta a seguir a página.
  useEffect(() => {
    if (!nativa) return undefined;
    let vivo = true;
    /** @type {(() => void) | null} */
    let desligar = null;
    /** @type {ReturnType<typeof setTimeout>[]} */
    const esperas = [];
    ouvirAbaTocada((id) => {
      if (paginaTravada()) fecharJanelaDeCima();
      else aoTocarRef.current?.(id);
      esperas.push(setTimeout(() => marcarAbaNativa(ativaRef.current).catch(calado), 140));
    })
      .then((d) => {
        if (vivo) desligar = d;
        else d();
      })
      .catch(() => {
        if (vivo) setNativa(false);
      });
    return () => {
      vivo = false;
      esperas.forEach(clearTimeout);
      desligar?.();
    };
  }, [nativa]);

  // 4. Aparece quando a barra da página apareceria e some quando ela sai da tela. Com o fundo de uma janela por
  //    cima, escurece junto com ele (D-PROD-488; app de antes: some). A da página fica invisível o tempo todo.
  useEffect(() => {
    if (!nativa) return undefined;
    let ultimo = "";
    let quadro = 0;
    const medir = () => {
      quadro = 0;
      const pedido = pedidoDaBarra(estadoDaAncora(ancoraRef.current), esmaecerDisponivel());
      const chave = JSON.stringify(pedido);
      if (chave === ultimo) return;
      ultimo = chave;
      visivelRef.current = pedido.visivel;
      mostrarAbasNativas(pedido).catch(() => setNativa(false));
    };
    const pedir = () => {
      if (!quadro) quadro = requestAnimationFrame(medir);
    };
    const olho = new MutationObserver(pedir);
    olho.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style", "data-state", "hidden", "open"],
    });
    window.addEventListener("resize", pedir);
    window.addEventListener("orientationchange", pedir);
    const relogio = setInterval(pedir, 500);
    medir();
    return () => {
      olho.disconnect();
      window.removeEventListener("resize", pedir);
      window.removeEventListener("orientationchange", pedir);
      clearInterval(relogio);
      if (quadro) cancelAnimationFrame(quadro);
      mostrarAbasNativas(false).catch(calado);
    };
  }, [nativa, ancoraRef]);

  // 5. D-PROD-567: a cor da aba ativa segue o tema. Ela só ia com a lista de abas; ao trocar o tema (pela escolha da
  //    pessoa ou pelo aparelho, com "sistema") o `data-tema` do <html> muda e a cor é mandada de novo, com as mesmas
  //    abas, a mesma ativa e a mesma visibilidade (o sistema não refaz a barra quando a lista é a mesma).
  useEffect(() => {
    if (!nativa) return undefined;
    let quadro = 0;
    const reenviar = () => {
      quadro = 0;
      definirAbasNativas({
        itens: JSON.parse(chaveRef.current),
        ativa: ativaRef.current,
        cor: corDaAbaAtiva(),
        visivel: visivelRef.current,
      }).catch(calado);
    };
    const pedir = () => {
      if (!quadro) quadro = requestAnimationFrame(reenviar);
    };
    const olho = new MutationObserver(pedir);
    olho.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    return () => {
      olho.disconnect();
      if (quadro) cancelAnimationFrame(quadro);
    };
  }, [nativa]);

  return nativa;
}
